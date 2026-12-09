import { FieldPath, FieldValue, type Transaction } from 'firebase-admin/firestore';
import { isAudioLibraryEnabled } from './audio-library-access';
import { db } from '../../lib/firebase';
import { AppError } from '../../middleware/error-handler';
import { MinistryRepository } from '../../repositories/MinistryRepository';
import type { AnyStemId as StemId, AudioManifest, RecordingMetadata, SongLinkInput } from './ministry-audio.schema';
import { normalizeRequestedVersionId } from '../smart_chords/smart_chord_version';
import type { ObjectReceipt, VerifiedStaging } from './direct-storage';

export interface AudioScope {
  ministryId: string;
  userId: string;
}

export interface AudioRecording extends RecordingMetadata {
  id: string;
  ministryId: string;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  status: 'uploading' | 'published' | 'archived' | 'expired';
  manifest: AudioManifest;
  requestHash: string;
  uploadedStemIds: StemId[];
  transfer?: 'direct';
  directAttempts?: Partial<Record<StemId, { number: number; invalid?: true; receipt?: ObjectReceipt; verified?: VerifiedStaging }>>;
  expiresAt: number;
  uploadDeadline?: number;
  /** Song of the same ministry this recording belongs to; absent when it is only in the library. */
  songId?: string;
  /** Present whenever songId is: null links the whole song, so that it can be queried by equality. */
  versionId?: string | null;
  publishedAt?: number;
  archivedAt?: number;
  cleanupAfter?: number;
  cleanupPasses?: number;
}

export interface AudioCursor {
  publishedAt: number;
  id: string;
}

export interface AudioListSlice {
  rows: AudioListRow[];
  /** Documents actually read, including any that could not be positioned (so "end of catalog" is judged on this count). */
  read: number;
}

export interface AudioListRow {
  cursor: AudioCursor;
  /** Present only for an eligible published record; hidden-by-gate decisions belong to the service. */
  record?: AudioRecording;
}

export class MinistryAudioRepository {
  private readonly ministries = new MinistryRepository();

  private recordings(ministryId: string) {
    return db.collection('ministries').doc(ministryId).collection('audio_recordings');
  }

  async authorize(scope: AudioScope, admin: boolean, transaction?: Transaction): Promise<void> {
    const ministry = await this.ministries.getMinistryById(scope.ministryId, scope.userId, transaction);
    // Fail-closed: the platform must have enabled the library for this ministry, whatever its plan.
    if (!isAudioLibraryEnabled(ministry)) {
      throw new AppError(403, 'A biblioteca de áudio não está habilitada para este ministério.', { code: 'AUDIO_LIBRARY_NOT_ENABLED' });
    }
    if (admin && ministry.role !== 'admin') {
      throw new AppError(403, 'Ação restrita a administradores do ministério.');
    }
  }

  /**
   * Resolves a link against a song of the scope's ministry, inside the caller's transaction. A song of another ministry
   * is indistinguishable from a missing one. Returns the canonical version id, or null for the whole song.
   */
  private async resolveSongLink(scope: AudioScope, link: SongLinkInput, transaction: Transaction) {
    const snapshot = await transaction.get(db.collection('songs').doc(link.songId));
    const song = snapshot.data();
    if (!song || song.ministry_id !== scope.ministryId) throw new AppError(404, 'Música não encontrada.');
    if (link.versionId === undefined) return { songId: snapshot.id, versionId: null };
    const versionId = normalizeRequestedVersionId(
      { id: snapshot.id, original_key: song.original_key, versions: song.versions }, link.versionId,
    );
    if (!versionId) throw new AppError(404, 'Versão da música não encontrada.');
    return { songId: snapshot.id, versionId };
  }

  /** Member-level check of a song and version before listing its recordings. */
  async readSongLink(scope: AudioScope, link: SongLinkInput) {
    return db.runTransaction(async (transaction) => {
      await this.authorize(scope, false, transaction);
      return this.resolveSongLink(scope, link, transaction);
    }, { readOnly: true });
  }

  /**
   * Published recordings linked to a song, with those songs. Member-level and bounded by `limit` recordings. A link to a
   * version the song no longer has, or to a song outside the ministry, is left out: the song screen would not show it.
   */
  async listLinked(scope: AudioScope, limit: number) {
    return db.runTransaction(async (transaction) => {
      await this.authorize(scope, false, transaction);
      const snapshot = await transaction.get(this.recordings(scope.ministryId).where('status', '==', 'published').limit(limit));
      // An inconsistent row is left out, as in the library listing, instead of failing the whole answer.
      const records = snapshot.docs
        .filter((doc) => doc.data().ministryId === scope.ministryId && doc.data().id === doc.id)
        .map((doc) => doc.data() as AudioRecording)
        .filter((record) => record.songId !== undefined);
      const ids = [...new Set(records.map((record) => record.songId!))];
      const songs = ids.length ? await transaction.getAll(...ids.map((id) => db.collection('songs').doc(id))) : [];
      const linked = songs.flatMap((song) => {
        const data = song.data();
        if (!data || data.ministry_id !== scope.ministryId) return [];
        const artist = typeof data.artist === 'string' ? data.artist : data.artist?.name;
        const versions = { id: song.id, original_key: data.original_key, versions: data.versions };
        // In the song's own version order, so the first one is the version the song screen opens first.
        const order: string[] = Array.isArray(data.versions) ? data.versions.map((version: { id?: string }) => version?.id ?? '') : [];
        const recordings = records.filter((record) => record.songId === song.id &&
          (record.versionId == null || normalizeRequestedVersionId(versions, record.versionId) === record.versionId))
          .sort((a, b) => order.indexOf(a.versionId ?? '') - order.indexOf(b.versionId ?? ''));
        return [{ songId: song.id, title: String(data.title ?? ''), artist: String(artist ?? ''), recordings }];
      });
      return { songs: linked, truncated: snapshot.size === limit };
    }, { readOnly: true });
  }

  /** Admin change of a published recording's link; the song is validated in the same transaction. */
  async setSongLink(scope: AudioScope, id: string, link: SongLinkInput | null) {
    const ref = this.recordings(scope.ministryId).doc(id);
    return db.runTransaction(async (transaction) => {
      await this.authorize(scope, true, transaction);
      const record = this.toRecording((await transaction.get(ref)).data(), scope, id);
      if (record.status !== 'published') throw new AppError(404, 'Gravação não encontrada.');
      if (!link) {
        if (record.songId !== undefined) transaction.update(ref, { songId: FieldValue.delete(), versionId: FieldValue.delete() });
        return { songId: null, versionId: null };
      }
      const resolved = await this.resolveSongLink(scope, link, transaction);
      if (record.songId !== resolved.songId || record.versionId !== resolved.versionId) transaction.update(ref, resolved);
      return resolved;
    });
  }

  /**
   * Published recordings linked to exactly this song and version (null: the whole song), ordered by id. Equality filters
   * only, so archived records are never read; the composite index is declared in firestore.indexes.json.
   */
  async listBySong(scope: AudioScope, songId: string, versionId: string | null, after: string | undefined, limit: number): Promise<AudioRecording[]> {
    return db.runTransaction(async (transaction) => {
      await this.authorize(scope, false, transaction);
      let query = this.recordings(scope.ministryId)
        .where('songId', '==', songId).where('versionId', '==', versionId).where('status', '==', 'published')
        .orderBy(FieldPath.documentId());
      if (after) query = query.startAfter(after);
      const snapshot = await transaction.get(query.limit(limit));
      return snapshot.docs.map((doc) => this.toRecording(doc.data(), scope, doc.id));
    }, { readOnly: true });
  }

  private toRecording(data: FirebaseFirestore.DocumentData | undefined, scope: AudioScope, id: string) {
    if (!data || data.ministryId !== scope.ministryId || data.id !== id) {
      throw new AppError(404, 'Gravação não encontrada.');
    }
    return data as AudioRecording;
  }

  async read(scope: AudioScope, id: string, admin: boolean): Promise<AudioRecording> {
    return db.runTransaction(async (transaction) => {
      await this.authorize(scope, admin, transaction);
      const snapshot = await transaction.get(this.recordings(scope.ministryId).doc(id));
      return this.toRecording(snapshot.data(), scope, id);
    }, { readOnly: true });
  }

  async reserve(scope: AudioScope, proposed: AudioRecording, now: () => number, cleanupGraceMs = 0): Promise<AudioRecording> {
    const collection = this.recordings(scope.ministryId);
    const ref = collection.doc(proposed.id);
    return db.runTransaction(async (transaction) => {
      await this.authorize(scope, true, transaction);
      const snapshot = await transaction.get(ref);
      if (snapshot.exists) {
        const existing = this.toRecording(snapshot.data(), scope, ref.id);
        if (existing.requestHash !== proposed.requestHash) {
          throw new AppError(409, 'Esta chave de idempotência já foi usada com outros dados.');
        }
        return existing;
      }
      // Validated before any write; a retry of an existing reservation returns above and never revalidates.
      const link = proposed.songId === undefined ? {} : await this.resolveSongLink(
        scope, { songId: proposed.songId, versionId: proposed.versionId ?? undefined }, transaction,
      );
      const createdAt = now();
      const active = await transaction.get(collection.where('uploadDeadline', '>', createdAt).limit(8));
      if (active.size >= 8) {
        throw new AppError(429, 'O ministério tem oito uploads em andamento.');
      }
      const expiresAt = createdAt + (proposed.expiresAt - proposed.createdAt);
      const created = {
        ...proposed, ...link, createdAt, updatedAt: createdAt, expiresAt,
        uploadDeadline: expiresAt, cleanupAfter: expiresAt + cleanupGraceMs,
      };
      transaction.create(ref, created);
      return created;
    });
  }

  async update(
    scope: AudioScope,
    id: string,
    change: (record: AudioRecording) => Partial<AudioRecording> | undefined
  ): Promise<AudioRecording> {
    const ref = this.recordings(scope.ministryId).doc(id);
    return db.runTransaction(async (transaction) => {
      await this.authorize(scope, true, transaction);
      const record = this.toRecording((await transaction.get(ref)).data(), scope, id);
      const update = change(record);
      if (!update) return record;
      const fields = Object.fromEntries(
        Object.entries(update).map(([key, value]) => [key, value === undefined ? FieldValue.delete() : value])
      );
      transaction.update(ref, fields);
      return { ...record, ...update };
    });
  }

  /**
   * One ordered slice of the catalog (newest first). Every document read is reported with its own cursor position, whether
   * or not it is an eligible published record, so that callers can advance past rows they will not show.
   */
  async list(scope: AudioScope, cursor: AudioCursor | undefined, limit: number): Promise<AudioListSlice> {
    return db.runTransaction(async (transaction) => {
      await this.authorize(scope, false, transaction);
      let query = this.recordings(scope.ministryId).orderBy('publishedAt', 'desc').orderBy(FieldPath.documentId(), 'desc');
      if (cursor) query = query.startAfter(cursor.publishedAt, cursor.id);
      const snapshot = await transaction.get(query.limit(limit));
      const rows = snapshot.docs.flatMap((doc): AudioListRow[] => {
        const record = doc.data() as AudioRecording;
        // A position needs an integer publishedAt; the service only ever writes one, so anything else is skipped.
        if (!Number.isSafeInteger(record.publishedAt)) return [];
        const eligible = record.status === 'published' && record.ministryId === scope.ministryId && record.id === doc.id;
        return [{ cursor: { publishedAt: record.publishedAt as number, id: doc.id }, record: eligible ? record : undefined }];
      });
      return { rows, read: snapshot.size };
    }, { readOnly: true });
  }

  async listDue(scope: AudioScope, at: number): Promise<string[]> {
    await this.authorize(scope, true);
    const due = await this.recordings(scope.ministryId).where('cleanupAfter', '<=', at).orderBy('cleanupAfter').limit(10).get();
    return due.docs.map((doc) => doc.id);
  }
}
