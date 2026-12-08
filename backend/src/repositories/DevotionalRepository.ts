import { db } from '../lib/firebase';
import { AppError } from '../middleware/error-handler';
import { mondayOf, nowInFortaleza } from '../lib/local-date';
import type { DevotionalInput } from '../features/devotionals/devotional.types';

export interface DevotionalRecord {
  id: string;
  ministry_id: string;
  title: string;
  body: string;
  bible_ref: string;
  link_url: string;
  week_start: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export class DevotionalRepository {
  private readonly col = db.collection('devotionals');

  /** Newest week first; inside a week, the latest publication first. */
  async list(ministryId: string, limit: number, cursor?: string): Promise<{ items: DevotionalRecord[]; nextCursor: string | null }> {
    let query = this.col
      .where('ministry_id', '==', ministryId)
      .orderBy('week_start', 'desc')
      .orderBy('created_at', 'desc');

    if (cursor) {
      const after = await this.col.doc(cursor).get();
      if (!after.exists || after.data()?.ministry_id !== ministryId) {
        throw new AppError(400, 'Token de cursor inválido.');
      }
      query = query.startAfter(after);
    }

    const snap = await query.limit(limit + 1).get();
    const items = snap.docs.slice(0, limit).map((d) => ({ ...(d.data() as DevotionalRecord), id: d.id }));
    return { items, nextCursor: snap.docs.length > limit ? items[items.length - 1].id : null };
  }

  async getById(id: string, ministryId: string): Promise<DevotionalRecord> {
    const doc = await this.col.doc(id).get();
    const data = doc.data() as DevotionalRecord | undefined;
    if (!doc.exists || !data || data.ministry_id !== ministryId) {
      throw new AppError(404, 'Estudo não encontrado.');
    }
    return { ...data, id: doc.id };
  }

  async create(ministryId: string, userId: string, input: DevotionalInput): Promise<DevotionalRecord> {
    const ref = this.col.doc();
    const now = new Date().toISOString();
    const record: DevotionalRecord = {
      id: ref.id,
      ministry_id: ministryId,
      title: input.title,
      body: input.body,
      bible_ref: input.bible_ref ?? '',
      link_url: input.link_url ?? '',
      week_start: mondayOf(input.week_start ?? nowInFortaleza().date),
      created_by: userId,
      created_at: now,
      updated_at: now,
    };
    await ref.set(record);
    return record;
  }

  async update(id: string, ministryId: string, input: Partial<DevotionalInput>): Promise<DevotionalRecord> {
    const existing = await this.getById(id, ministryId);
    const changes = {
      ...input,
      ...(input.week_start ? { week_start: mondayOf(input.week_start) } : {}),
      updated_at: new Date().toISOString(),
    };
    await this.col.doc(id).update(changes);
    return { ...existing, ...changes };
  }

  async delete(id: string, ministryId: string): Promise<void> {
    await this.getById(id, ministryId);
    await this.col.doc(id).delete();
  }
}
