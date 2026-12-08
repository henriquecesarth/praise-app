import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Readable } from 'node:stream';
import { AppError } from '../../middleware/error-handler';
import {
  MinistryAudioRepository, type AudioCursor, type AudioRecording, type AudioScope,
} from './ministry-audio.repository';
import { MAX_DIRECT_ATTEMPTS, recordingIdSchema, requirePublishableStems, type AnyUploadInput, type ListInput, type SongLinkInput, type ManifestStem, type RecordingMetadata, type AnyStemId as StemId, type StemManifest } from './ministry-audio.schema';
import { assertEnabledCodecs, assertPublishableMp3Set, buildManifest, buildTrackManifest, hash, isVisibleManifest, requestHashOf } from './audio-manifest';
import { isImportedTrack, mp3FactsMatch, stemExtension } from './stem-codec';
import type { StemStorage } from './storage';
import type { DirectStemStorage, ObjectReceipt, VerifiedStaging } from './direct-storage';

const DAY_MS = 24 * 60 * 60 * 1000;
const TICKET_TTL_MS = 120_000;
const CLEANUP_LEASE_MS = 300_000;
const DIRECT_UPLOAD_TTL_SECONDS = 300;
const DIRECT_CLEANUP_GRACE_MS = 900_000;
const SEARCH_BATCH_SIZE = 49;
// Raw catalog rows one list request may examine (shown or not), so hidden records can never cause an unbounded scan.
const LIST_SCAN_LIMIT = 150;
const LIST_SKIP_BATCH = 30;
const SONG_LIST_SCAN_LIMIT = 500;
const searchText = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// The extension follows the codec of the persisted manifest stem (always PCM/`wav` today: v1 keys are unchanged).
const extensionOf = (record: AudioRecording, stem: StemId) => {
  const manifestStem = record.manifest.stems.find((candidate) => candidate.id === stem);
  if (!manifestStem) throw new AppError(404, 'Faixa não encontrada.');
  return stemExtension(manifestStem);
};
const objectKey = (record: AudioRecording, stem: StemId) =>
  `${record.ministryId}/${record.id}/${stem}.${extensionOf(record, stem)}`;
const finalKey = (record: AudioRecording, stem: StemId) =>
  `objects/ministry-audio/${objectKey(record, stem)}`;
const stagingKey = (record: AudioRecording, stem: StemId, attempt: number) =>
  `staging/ministry-audio/${record.ministryId}/${record.id}/${stem}/${attempt}.${extensionOf(record, stem)}`;

/** The ids of a recording, in the order of its manifest (the canonical order for the six fixed stems). */
const stemIdsOf = (record: AudioRecording): StemId[] => record.manifest.stems.map((stem) => stem.id);
const withUploaded = (record: AudioRecording, stemId: StemId) =>
  stemIdsOf(record).filter((id) => id === stemId || record.uploadedStemIds.includes(id));
/** Only the 44-byte WAV stems of the browser separation can go through the server-proxied storage. */
const isProxiedStem = (stem: ManifestStem): stem is StemManifest => !isImportedTrack(stem) && stem.codec === 'pcm_s16le';

function summary(record: AudioRecording) {
  const { id, title, artist, version, status, updatedAt } = record;
  return { id, title, artist, version, status, updatedAt };
}

function parseSongCursor(value: string | undefined, binding: string): string | undefined {
  if (!value) return undefined;
  try {
    const [id, cursorBinding] = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (recordingIdSchema.safeParse(id).success && cursorBinding === binding) return id;
  } catch {
    // Keep malformed and mismatched cursors on the same error path.
  }
  throw new AppError(400, 'Cursor de gravações inválido.');
}

function parseCursor(value: string | undefined, binding: string): AudioCursor | undefined {
  if (!value) return undefined;
  try {
    const [publishedAt, id, cursorBinding] = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (Number.isSafeInteger(publishedAt) && recordingIdSchema.safeParse(id).success && cursorBinding === binding) {
      return { publishedAt, id };
    }
  } catch {
    // Keep malformed and mismatched cursors on the same error path.
  }
  throw new AppError(400, 'Cursor de gravações inválido.');
}

export class MinistryAudioService {
  private readonly repository = new MinistryAudioRepository();

  constructor(
    private readonly storage: StemStorage,
    private readonly now: () => number = Date.now,
    private readonly ticketSecret: Buffer = randomBytes(32),
    private readonly directStorage?: DirectStemStorage,
    /** Only to create legacy six-stem recordings in local scenarios and tests; reading them never depends on it. */
    private readonly legacyPublication = false
  ) {}

  private uploadView(record: AudioRecording) {
    const { id, status, uploadedStemIds, expiresAt } = record;
    return {
      id, status: status === 'uploading' && expiresAt <= this.now() ? 'expired' : status,
      uploadedStemIds, expiresAt, ...(record.transfer ? { transfer: record.transfer } : {}),
    };
  }

  private assertUploading(record: AudioRecording) {
    if (record.status !== 'uploading' || record.expiresAt <= this.now()) {
      throw new AppError(409, 'A sessão de upload já foi encerrada.');
    }
  }

  private assertReadyToPublish(record: AudioRecording) {
    this.assertUploading(record);
    if (!stemIdsOf(record).every((stem) => record.uploadedStemIds.includes(stem))) {
      throw new AppError(409, 'O envio de todas as faixas precisa ser confirmado antes da publicação.');
    }
  }

  private getDirect(record: AudioRecording): DirectStemStorage {
    if (record.transfer !== 'direct') throw new AppError(409, 'Esta sessão usa envio pelo servidor.');
    if (!this.directStorage) throw new AppError(503, 'Armazenamento direto indisponível.');
    return this.directStorage;
  }

  private getReceipt(record: AudioRecording, stemId: StemId): ObjectReceipt {
    const receipt = record.directAttempts?.[stemId]?.receipt;
    if (!receipt) throw new AppError(409, 'A faixa ainda precisa ser confirmada.');
    return receipt;
  }

  private async assertDirectObjects(record: AudioRecording, storage: DirectStemStorage) {
    await Promise.all(record.manifest.stems.map((stem) =>
      storage.assertObject(finalKey(record, stem.id), stem, this.getReceipt(record, stem.id))
    ));
  }

  private async published(scope: AudioScope, id: string) {
    const record = await this.repository.read(scope, id, false);
    // A recording of a codec that is not enabled is never visible, even if a record of it exists.
    if (record.status !== 'published' || !isVisibleManifest(record.manifest)) throw new AppError(404, 'Gravação não encontrada.');
    return record;
  }

  async reserve(scope: AudioScope, input: AnyUploadInput) {
    const { idempotencyKey, title, artist, version } = input;
    await this.repository.authorize(scope, true); // authorization first; read-only, no writes
    if ('model' in input && !this.legacyPublication) {
      throw new AppError(409, 'A publicação no formato antigo de 6 faixas foi encerrada. Envie uma multitrack com faixas nomeadas.');
    }
    const id = hash([scope.ministryId, scope.userId, idempotencyKey]);
    const manifest = 'model' in input
      ? buildManifest(id, version, input.model, requirePublishableStems(input.stems))
      : buildTrackManifest(id, version, requirePublishableStems(input.stems));
    const direct = this.directStorage !== undefined;
    if (!direct && !manifest.stems.every(isProxiedStem)) {
      throw new AppError(409, 'Este formato exige armazenamento de envio direto.');
    }
    const now = this.now();
    const link = 'songId' in input && input.songId !== undefined
      ? { songId: input.songId, ...(input.versionId === undefined ? {} : { versionId: input.versionId }) }
      : undefined;
    const record = await this.repository.reserve(scope, {
      id, ministryId: scope.ministryId, createdBy: scope.userId, createdAt: now, updatedAt: now,
      title, artist, version, requestHash: requestHashOf({ title, artist, version }, manifest, link), status: 'uploading',
      ...link,
      manifest, uploadedStemIds: [], expiresAt: now + DAY_MS,
      ...(direct ? { transfer: 'direct' as const } : {}),
    }, this.now, direct ? DIRECT_CLEANUP_GRACE_MS : 0);
    return this.uploadView(record);
  }

  async uploadStatus(scope: AudioScope, id: string) {
    return this.uploadView(await this.repository.read(scope, id, true));
  }

  async upload(scope: AudioScope, id: string, stemId: StemId, bytes: Readable, length: string | undefined) {
    const record = await this.repository.read(scope, id, true);
    this.assertUploading(record);
    if (record.transfer === 'direct') throw new AppError(409, 'Esta sessão usa URL de envio direto.');
    const expected = this.getStem(record, stemId);
    if (length !== undefined && Number(length) !== expected.sizeBytes) {
      throw new AppError(422, 'O tamanho da faixa difere do manifesto.');
    }
    if (!isProxiedStem(expected)) throw new AppError(409, 'Este formato exige URL de envio direto.');
    await this.storage.put(objectKey(record, stemId), bytes, expected);
    return this.uploadView(await this.repository.update(scope, id, (current) => {
      if (current.status === 'published') return;
      this.assertUploading(current);
      if (current.uploadedStemIds.includes(stemId)) return;
      return {
        uploadedStemIds: withUploaded(current, stemId),
        updatedAt: this.now(),
      };
    }));
  }

  async issueUploadUrl(scope: AudioScope, id: string, stemId: StemId) {
    const record = await this.repository.update(scope, id, (current) => {
      this.getDirect(current);
      this.assertUploading(current);
      this.getStem(current, stemId); // an id the manifest does not list must not leave an attempt behind
      const attempt = current.directAttempts?.[stemId];
      if (attempt?.receipt) throw new AppError(409, 'A faixa já foi confirmada.');
      if (attempt && !attempt.invalid) return;
      const number = (attempt?.number ?? 0) + 1;
      if (number > MAX_DIRECT_ATTEMPTS) {
        throw new AppError(409, 'Limite de tentativas da faixa atingido. Inicie uma nova reserva.');
      }
      return { directAttempts: { ...current.directAttempts, [stemId]: { number } } };
    });
    const attempt = record.directAttempts![stemId]!.number;
    const now = this.now();
    const seconds = Math.min(DIRECT_UPLOAD_TTL_SECONDS, Math.floor((record.expiresAt - now) / 1000));
    if (seconds < 1) throw new AppError(409, 'A sessão de upload já foi encerrada.');
    const grant = await this.getDirect(record).signUpload(stagingKey(record, stemId, attempt), this.getStem(record, stemId), seconds);
    return { attempt, ...grant, expiresAt: now + seconds * 1000 };
  }

  async completeUpload(scope: AudioScope, id: string, stemId: StemId, attempt: number) {
    const record = await this.repository.read(scope, id, true);
    const storage = this.getDirect(record);
    const currentAttempt = record.directAttempts?.[stemId];
    if (currentAttempt?.number === attempt && currentAttempt.receipt) return this.uploadView(record);
    this.assertUploading(record);
    if (currentAttempt?.number !== attempt || currentAttempt.invalid) {
      throw new AppError(409, 'Solicite a URL vigente desta faixa.');
    }
    let receipt: ObjectReceipt;
    try {
      receipt = await storage.seal(stagingKey(record, stemId, attempt), finalKey(record, stemId), this.getStem(record, stemId), {
        // Only a verification this service persisted for this very attempt is offered back, never client input.
        verified: currentAttempt.verified,
        onVerified: (verified) => this.rememberVerification(scope, id, stemId, attempt, verified),
      });
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 422) {
        await this.repository.update(scope, id, (current) => {
          this.assertUploading(current);
          const storedAttempt = current.directAttempts?.[stemId];
          if (storedAttempt?.number !== attempt || storedAttempt.receipt) return;
          return { directAttempts: { ...current.directAttempts, [stemId]: { number: attempt, invalid: true } } };
        });
      }
      throw error;
    }
    // An MP3 receipt is only trusted with the facts the adapter derived from the bytes of this very stem.
    if (!mp3FactsMatch(this.getStem(record, stemId), receipt.mp3)) {
      throw new AppError(409, 'A verificação da faixa MP3 não pôde ser confirmada.');
    }
    const completed = await this.repository.update(scope, id, (current) => {
      const storedAttempt = current.directAttempts?.[stemId];
      if (storedAttempt?.number === attempt && storedAttempt.receipt) return;
      this.assertUploading(current);
      if (storedAttempt?.number !== attempt || storedAttempt.invalid) {
        throw new AppError(409, 'Solicite a URL vigente desta faixa.');
      }
      return {
        directAttempts: { ...current.directAttempts, [stemId]: { number: attempt, receipt } },
        uploadedStemIds: withUploaded(current, stemId),
        updatedAt: this.now(),
      };
    });
    return this.uploadView(completed);
  }

  // Keeps a finished verification so that a timeout or failure during promotion does not discard it. Best effort:
  // a stale or concurrent state is ignored, and a failure here never changes the outcome of the seal.
  private async rememberVerification(scope: AudioScope, id: string, stemId: StemId, attempt: number, verified: VerifiedStaging) {
    try {
      await this.repository.update(scope, id, (current) => {
        this.assertUploading(current);
        const stored = current.directAttempts?.[stemId];
        if (stored?.number !== attempt || stored.receipt || stored.invalid) return;
        if (stored.verified?.etag === verified.etag && stored.verified.lastModified === verified.lastModified) return;
        return { directAttempts: { ...current.directAttempts, [stemId]: { number: attempt, verified } } };
      });
    } catch {
      // The next completion simply verifies again.
    }
  }

  async finalize(scope: AudioScope, id: string) {
    const record = await this.repository.read(scope, id, true);
    if (record.status === 'published') return summary(record);
    this.assertReadyToPublish(record);
    assertEnabledCodecs(record.manifest);
    if (record.transfer === 'direct') {
      assertPublishableMp3Set(record);
      await this.assertDirectObjects(record, this.getDirect(record));
    } else {
      for (const stem of record.manifest.stems) {
        if (!isProxiedStem(stem)) throw new AppError(409, 'Este formato exige envio direto.');
        await this.storage.verify(objectKey(record, stem.id), stem);
      }
    }
    const published = await this.repository.update(scope, id, (current) => {
      if (current.status === 'published') return;
      this.assertReadyToPublish(current);
      assertEnabledCodecs(current.manifest);
      assertPublishableMp3Set(current); // re-checked inside the transaction: a concurrent change cannot slip past
      const now = this.now();
      return {
        status: 'published', publishedAt: now, updatedAt: now, uploadedStemIds: stemIdsOf(current),
        uploadDeadline: undefined, cleanupAfter: current.transfer === 'direct' ? current.cleanupAfter : undefined,
      };
    });
    return summary(published);
  }

  async list(scope: AudioScope, input: ListInput) {
    if (input.songId !== undefined) return this.listBySong(scope, { songId: input.songId, versionId: input.versionId }, input);
    const limit = input.limit ?? 15;
    const query = searchText(input.q);
    const binding = hash([scope.ministryId, query]);
    const cursor = parseCursor(input.cursor, binding);
    let batch = query ? SEARCH_BATCH_SIZE : limit;
    const encode = (position: AudioCursor) =>
      Buffer.from(JSON.stringify([position.publishedAt, position.id, binding])).toString('base64url');
    const items: ReturnType<typeof summary>[] = [];
    let nextCursor: string | null = null;
    let after = cursor;
    let lastShown: AudioCursor | undefined;
    let scanned = 0;
    let exhausted = false;
    // Rows hidden by a closed codec gate still advance the position: the cursor always follows what was examined.
    scan: while (scanned < LIST_SCAN_LIMIT) {
      const take = Math.min(batch, LIST_SCAN_LIMIT - scanned);
      const { rows, read } = await this.repository.list(scope, after, take + 1);
      const page = rows.slice(0, take);
      // Skipping hidden rows: read wider slices from now on so that few transactions cover the scan budget.
      batch = Math.max(batch, LIST_SKIP_BATCH);
      for (const row of page) {
        scanned += 1;
        after = row.cursor;
        const { record } = row;
        const shown = record && isVisibleManifest(record.manifest) &&
          [record.title, record.artist, record.version].some((value) => searchText(value).includes(query));
        if (!record || !shown) continue;
        if (items.length === limit) {
          nextCursor = encode(lastShown!); // a further visible match exists beyond this page
          break scan;
        }
        items.push(summary(record));
        lastShown = row.cursor;
      }
      if (read <= take) { exhausted = true; break; } // nothing left in the catalog
      if (page.length === 0) break; // defensive: no progress is possible
    }
    if (!nextCursor && !exhausted) {
      // The scan budget ran out before the end of the catalog: continue from the last position examined (or, with a
      // full page, from the last item shown). Never a cursor that would not advance.
      const resume = items.length === limit ? lastShown : after;
      if (resume && (items.length === limit || resume !== cursor)) nextCursor = encode(resume);
    }
    return { items, nextCursor };
  }

  private async visibleBySong(scope: AudioScope, songId: string, versionId: string | null, from: string | undefined, limit: number) {
    const items: ReturnType<typeof summary>[] = [];
    let after = from;
    for (let scanned = 0; scanned < LIST_SCAN_LIMIT;) {
      const rows = await this.repository.listBySong(scope, songId, versionId, after, limit + 1);
      for (const record of rows) {
        scanned += 1;
        if (isVisibleManifest(record.manifest)) {
          if (items.length === limit) return { items, next: items.at(-1)!.id };
          items.push(summary(record));
        }
        after = record.id;
      }
      if (rows.length <= limit) return { items, next: null };
    }
    return { items, next: after! };
  }

  /**
   * Published recordings linked to exactly what was asked: one version, or, without a version, the whole song. A screen
   * showing a version asks for both and lists them apart; recordings of other versions are never returned.
   */
  private async listBySong(scope: AudioScope, link: SongLinkInput, input: Pick<ListInput, 'limit' | 'cursor'>) {
    const { songId, versionId } = await this.repository.readSongLink(scope, link);
    const binding = hash([scope.ministryId, songId, versionId]);
    const page = await this.visibleBySong(scope, songId, versionId, parseSongCursor(input.cursor, binding), input.limit ?? 15);
    const nextCursor = page.next === null ? null : Buffer.from(JSON.stringify([page.next, binding])).toString('base64url');
    return { items: page.items, nextCursor };
  }

  /**
   * Songs that have at least one multitrack a member can open. `versionId` is the version to open (null: no particular
   * one) and `count` is what the song screen then shows: that version's recordings plus those of the whole song.
   */
  async listSongs(scope: AudioScope) {
    const { songs, truncated } = await this.repository.listLinked(scope, SONG_LIST_SCAN_LIMIT);
    const items = songs.flatMap(({ songId, title, artist, recordings }) => {
      const shown = recordings.filter((record) => isVisibleManifest(record.manifest));
      if (!shown.length) return [];
      const whole = shown.filter((record) => record.versionId == null).length;
      const versionId = whole ? null : shown[0]!.versionId!;
      const count = whole || shown.filter((record) => record.versionId === versionId).length;
      return [{ songId, versionId, title, artist, count }];
    }).sort((a, b) => a.title.localeCompare(b.title, 'pt-BR', { numeric: true }) || a.songId.localeCompare(b.songId));
    return { items, truncated };
  }

  async songLink(scope: AudioScope, id: string) {
    const record = await this.repository.read(scope, id, true);
    if (record.status !== 'published') throw new AppError(404, 'Gravação não encontrada.');
    return { songId: record.songId ?? null, versionId: record.versionId ?? null };
  }

  async setSongLink(scope: AudioScope, id: string, link: SongLinkInput | null) {
    return this.repository.setSongLink(scope, id, link);
  }

  async edit(scope: AudioScope, id: string, metadata: RecordingMetadata) {
    const record = await this.repository.update(scope, id, (current) => {
      if (current.status !== 'published') throw new AppError(404, 'Gravação não encontrada.');
      return { ...metadata, updatedAt: this.now() };
    });
    return summary(record);
  }

  async archive(scope: AudioScope, id: string) {
    const record = await this.repository.update(scope, id, (current) => {
      if (current.status === 'archived') return;
      if (current.status !== 'published') throw new AppError(404, 'Gravação não encontrada.');
      const now = this.now();
      return { status: 'archived', archivedAt: now, updatedAt: now, publishedAt: undefined };
    });
    return summary(record);
  }

  private signature(scope: AudioScope, id: string, stemId: StemId, expiresAt: number) {
    return createHmac('sha256', this.ticketSecret)
      .update(JSON.stringify([scope.ministryId, scope.userId, id, stemId, expiresAt])).digest();
  }

  private assertTicket(scope: AudioScope, id: string, stemId: StemId, ticket: string) {
    const [expiry, encoded] = ticket.split('.');
    const expiresAt = Number(expiry);
    const signature = Buffer.from(encoded ?? '', 'base64url');
    const expected = this.signature(scope, id, stemId, expiresAt);
    if (!/^\d{1,16}\.[A-Za-z0-9_-]{43}$/.test(ticket) ||
      !Number.isSafeInteger(expiresAt) || expiresAt <= this.now() ||
      signature.length !== expected.length || !timingSafeEqual(signature, expected)) {
      throw new AppError(403, 'URL de reprodução expirada ou inválida.');
    }
  }

  private getStem(record: AudioRecording, id: StemId) {
    const stem = record.manifest.stems.find((candidate) => candidate.id === id);
    if (!stem) throw new AppError(404, 'Faixa não encontrada.');
    return stem;
  }

  async playback(scope: AudioScope, id: string) {
    const record = await this.published(scope, id);
    const { manifest } = record;
    if (record.transfer === 'direct') {
      const storage = this.getDirect(record);
      await this.assertDirectObjects(record, storage);
      await this.published(scope, id);
      const expiresAt = this.now() + TICKET_TTL_MS;
      const tracks = await Promise.all(manifest.stems.map(async (stem) => ({
        id: stem.id,
        ...await storage.signDownload(finalKey(record, stem.id), this.getReceipt(record, stem.id), TICKET_TTL_MS / 1000),
      })));
      return { manifest, expiresAt, tracks, transfer: record.transfer };
    }
    const expiresAt = this.now() + TICKET_TTL_MS;
    return {
      manifest, expiresAt,
      tracks: manifest.stems.map((stem) => ({
        id: stem.id,
        url: `/${id}/stems/${stem.id}?ticket=${expiresAt}.${this.signature(scope, id, stem.id, expiresAt).toString('base64url')}`,
      })),
    };
  }

  async open(scope: AudioScope, id: string, stemId: StemId, ticket: string) {
    this.assertTicket(scope, id, stemId, ticket);
    const record = await this.published(scope, id);
    if (record.transfer === 'direct') throw new AppError(404, 'Faixa não encontrada.');
    const stem = this.getStem(record, stemId);
    if (!isProxiedStem(stem)) throw new AppError(404, 'Faixa não encontrada.');
    const stream = await this.storage.open(objectKey(record, stemId), stem);
    try {
      await this.published(scope, id);
      this.assertTicket(scope, id, stemId, ticket);
      return { stream, sizeBytes: stem.sizeBytes };
    } catch (error) {
      stream.destroy();
      throw error;
    }
  }

  async cleanup(scope: AudioScope) {
    let cleaned = 0;
    for (const id of await this.repository.listDue(scope, this.now())) {
      let claimed = false;
      const record = await this.repository.update(scope, id, (current) => {
        const now = this.now();
        const unpublished = current.status === 'uploading' || current.status === 'expired';
        claimed = (unpublished || current.transfer === 'direct') && current.expiresAt <= now &&
          current.cleanupAfter !== undefined && current.cleanupAfter <= now;
        if (!claimed) return;
        const lease = { cleanupAfter: now + CLEANUP_LEASE_MS };
        return unpublished
          ? { ...lease, status: 'expired', uploadDeadline: undefined, updatedAt: now }
          : lease;
      });
      if (!claimed) continue;
      // A failed removal leaves the lease eligible for retry after the timeout.
      if (record.transfer === 'direct') {
        const storage = this.getDirect(record);
        const keys = stemIdsOf(record).flatMap((stem) => {
          const attempts = record.directAttempts?.[stem]?.number ?? 0;
          const candidates = Array.from({ length: attempts }, (_, index) => stagingKey(record, stem, index + 1));
          if (record.status === 'expired' && attempts > 0) candidates.push(finalKey(record, stem));
          return candidates;
        });
        const removed = await Promise.allSettled(keys.map((key) => storage.remove(key)));
        const failure = removed.find((result) => result.status === 'rejected');
        if (failure?.status === 'rejected') throw failure.reason;
      } else {
        for (const stem of stemIdsOf(record)) await this.storage.remove(objectKey(record, stem));
      }
      await this.repository.update(scope, id, (current) => {
        if (current.cleanupAfter !== record.cleanupAfter) return;
        const cleanupPasses = (current.cleanupPasses ?? 0) + 1;
        // Revisit once after the upload time limit to collect objects from an in-flight write.
        return { cleanupPasses, cleanupAfter: cleanupPasses === 1 ? this.now() + DAY_MS : undefined };
      });
      cleaned += 1;
      // Bound the number of S3 operations per invocation.
      if (record.transfer === 'direct') break;
    }
    return { cleaned };
  }
}
