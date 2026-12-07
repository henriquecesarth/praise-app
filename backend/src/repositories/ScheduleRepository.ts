import { FieldPath } from 'firebase-admin/firestore';
import { db } from '../lib/firebase';
import { AppError } from '../middleware/error-handler';

export interface CommentCursorData {
  id: string;
  c: string; // created_at
  s: string; // schedule_id
}

export function encodeCommentCursor(data: CommentCursorData): string {
  return Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
}

export function decodeCommentCursor(token: string, expectedScheduleId: string): CommentCursorData {
  try {
    const raw = Buffer.from(token, 'base64url').toString('utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.id || !parsed.c || !parsed.s) {
      throw new Error('Formato de cursor inválido');
    }
    if (parsed.s !== expectedScheduleId) {
      throw new AppError(403, 'Acesso negado: cursor pertence a outra escala.', {
        code: 'CROSS_SCHEDULE_CURSOR_REJECTED',
      });
    }
    return parsed as CommentCursorData;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(400, 'Token de cursor inválido.');
  }
}

export interface ScheduleRecord {
  id: string;
  ministry_id: string;
  created_by: string;
  title: string;
  date: string;
  time: string;
  duration_minutes?: number;
  durationMinutes?: number;
  notes?: string;
  isVisible: boolean;
  colorPalette?: string;
  clothingPieces?: any[];
  requireConfirmation?: boolean;
  participants: Array<{ id: string; name: string; role: string; confirmed?: boolean; assigned_at?: string; user_id?: string }>;
  songs: any[];
  timeline: Array<{ id: string; title: string; time?: string; type: string }>;
  created_at: string;
  updated_at: string;
}

export interface ScheduleCommentRecord {
  id: string;
  schedule_id: string;
  ministry_id: string;
  user_id: string;
  user_name: string;
  content: string;
  created_at: string;
}

export class ScheduleRepository {
  private readonly schedulesCol = db.collection('schedules');
  private readonly commentsCol = db.collection('schedule_comments');

  async getSchedulesByMinistry(ministryId: string): Promise<ScheduleRecord[]> {
    const snap = await this.schedulesCol.where('ministry_id', '==', ministryId).get();
    const list = snap.docs.map((doc) => {
      const d = doc.data() || {};
      return {
        id: doc.id,
        ...d,
        duration_minutes: d.duration_minutes,
        durationMinutes: d.duration_minutes !== undefined ? d.duration_minutes : d.durationMinutes,
      } as ScheduleRecord;
    });
    list.sort((a, b) => ((b.date || '') > (a.date || '') ? 1 : -1));
    return list;
  }

  async getScheduleById(scheduleId: string, ministryId: string): Promise<ScheduleRecord> {
    const doc = await this.schedulesCol.doc(scheduleId).get();
    if (!doc.exists) {
      throw new AppError(404, 'Escala não encontrada.');
    }
    const raw = doc.data() || {};
    const data = {
      id: doc.id,
      ...raw,
      duration_minutes: raw.duration_minutes,
      durationMinutes: raw.duration_minutes !== undefined ? raw.duration_minutes : raw.durationMinutes,
    } as ScheduleRecord;
    if (data.ministry_id !== ministryId) {
      throw new AppError(404, 'Escala não encontrada.');
    }
    return data;
  }

  private async validateParticipantsActive(ministryId: string, participants: Array<{ id: string }>): Promise<void> {
    const rawIds = participants.map((p) => p.id?.trim()).filter(Boolean);
    if (rawIds.length === 0) return;

    const snap = await db.collection('ministry_members')
      .where('ministry_id', '==', ministryId)
      .get();

    for (const doc of snap.docs) {
      const d = doc.data();
      if (d.status === 'removed') {
        const isMatched = rawIds.includes(doc.id) || (d.user_id && rawIds.includes(d.user_id));
        if (isMatched) {
          throw new AppError(400, 'Não é permitido escalar integrantes inativos ou removidos do ministério.', {
            code: 'REMOVED_MEMBER_ASSIGNMENT_DENIED',
          });
        }
      }
    }
  }

  async createSchedule(ministryId: string, userId: string, data: Partial<ScheduleRecord>): Promise<ScheduleRecord> {
    const now = new Date().toISOString();
    const ref = this.schedulesCol.doc();

    if (data.participants && data.participants.length > 0) {
      await this.validateParticipantsActive(ministryId, data.participants);
    }

    const resolvedDuration =
      data.duration_minutes !== undefined
        ? data.duration_minutes
        : (data as any).durationMinutes !== undefined
          ? (data as any).durationMinutes
          : 120;

    const scheduleData: ScheduleRecord = {
      id: ref.id,
      ministry_id: ministryId,
      created_by: userId,
      title: data.title || 'Novo Culto',
      date: data.date || now.split('T')[0],
      time: data.time || '19:00',
      duration_minutes: resolvedDuration,
      durationMinutes: resolvedDuration,
      notes: data.notes || '',
      isVisible: data.isVisible !== undefined ? data.isVisible : true,
      colorPalette: data.colorPalette || '#7C3AED',
      clothingPieces: data.clothingPieces || [],
      requireConfirmation: data.requireConfirmation || false,
      participants: (data.participants || []).map((p: any) => ({
        ...p,
        assigned_at: p.assigned_at || now,
      })),
      songs: data.songs || [],
      timeline: data.timeline || [],
      created_at: now,
      updated_at: now,
    };

    await ref.set(scheduleData);
    return scheduleData;
  }

  async updateSchedule(scheduleId: string, ministryId: string, data: Partial<ScheduleRecord>): Promise<ScheduleRecord> {
    const existing = await this.getScheduleById(scheduleId, ministryId);

    const ref = this.schedulesCol.doc(scheduleId);
    const now = new Date().toISOString();
    const updatePayload: any = {
      ...data,
      updated_at: now,
    };

    if (data.participants !== undefined) {
      const existingParticipants = existing.participants || [];
      const newParticipants = data.participants.filter(
        (p: any) => !existingParticipants.some((ep: any) => ep.id === p.id)
      );
      if (newParticipants.length > 0) {
        await this.validateParticipantsActive(ministryId, newParticipants);
      }
      updatePayload.participants = data.participants.map((p: any) => {
        const prev = existingParticipants.find(
          (ep: any) => (ep.id && ep.id === p.id) || (ep.user_id && ep.user_id === p.user_id)
        );
        return {
          ...p,
          assigned_at: prev?.assigned_at || now,
        };
      });
    }

    if ((data as any).durationMinutes !== undefined && data.duration_minutes === undefined) {
      updatePayload.duration_minutes = (data as any).durationMinutes;
      delete updatePayload.durationMinutes;
    }

    // Mass assignment guard
    delete updatePayload.id;
    delete updatePayload.ministry_id;
    delete updatePayload.created_by;

    await ref.update(updatePayload);
    const updatedDoc = await ref.get();
    const raw = updatedDoc.data() || {};
    return {
      id: updatedDoc.id,
      ...raw,
      duration_minutes: raw.duration_minutes,
      durationMinutes: raw.duration_minutes !== undefined ? raw.duration_minutes : raw.durationMinutes,
    } as ScheduleRecord;
  }

  async deleteSchedule(scheduleId: string, ministryId: string): Promise<void> {
    await this.getScheduleById(scheduleId, ministryId);

    // Excluir comentários associados à escala
    const commentsSnap = await this.commentsCol.where('schedule_id', '==', scheduleId).get();
    const commentDeletes = commentsSnap.docs.map((d) => d.ref.delete());
    await Promise.all(commentDeletes);

    await this.schedulesCol.doc(scheduleId).delete();
  }

  async updateParticipantConfirmation(
    scheduleId: string,
    ministryId: string,
    userId: string,
    _userName: string,
    confirmed: boolean
  ): Promise<ScheduleRecord> {
    const ref = this.schedulesCol.doc(scheduleId);
    const todayStr = new Date().toISOString().split('T')[0];

    return await db.runTransaction(async (transaction) => {
      const scheduleDoc = await transaction.get(ref);
      if (!scheduleDoc.exists) {
        throw new AppError(404, 'Escala não encontrada.');
      }

      const raw = scheduleDoc.data() || {};
      const schedule = {
        id: scheduleDoc.id,
        ...raw,
        duration_minutes: raw.duration_minutes,
        durationMinutes: raw.duration_minutes !== undefined ? raw.duration_minutes : raw.durationMinutes,
      } as ScheduleRecord;

      if (schedule.ministry_id !== ministryId) {
        throw new AppError(404, 'Escala não encontrada.');
      }

      if (schedule.date < todayStr) {
        throw new AppError(400, 'Não é possível alterar a confirmação de presença de uma escala que já passou.');
      }

      // Consultar pertencimento oficial na coleção ministry_members (R4-6: membro removido não pode confirmar/recusar)
      const memberQuery = db
        .collection('ministry_members')
        .where('ministry_id', '==', ministryId)
        .where('user_id', '==', userId)
        .limit(10);
      const memberSnap = await transaction.get(memberQuery as any);

      const activeMemberIds = new Set<string>();
      for (const mDoc of memberSnap.docs || []) {
        const mData = mDoc.data() as { status?: string } | undefined;
        if (mData?.status !== 'removed') {
          activeMemberIds.add(mDoc.id);
        }
      }
      if (!memberSnap.empty && activeMemberIds.size === 0) {
        throw new AppError(403, 'Apenas integrantes ativos do ministério podem confirmar ou recusar presença na escala.');
      }

      let updatedCount = 0;
      const updatedParticipants = (schedule.participants || []).map((p) => {
        const pId = typeof p.id === 'string' ? p.id.trim() : '';
        const pUserId = typeof (p as any).userId === 'string' ? (p as any).userId.trim() : '';
        const pUserSnakeId = typeof (p as any).user_id === 'string' ? (p as any).user_id.trim() : '';

        const matchCanonicalId =
          (pId !== '' && (pId === userId || activeMemberIds.has(pId))) ||
          (pUserId !== '' && pUserId === userId) ||
          (pUserSnakeId !== '' && pUserSnakeId === userId);

        if (matchCanonicalId) {
          updatedCount++;
          return {
            ...p,
            confirmed,
          };
        }
        return p;
      });

      if (updatedCount === 0) {
        throw new AppError(403, 'Você não está listado como participante desta escala.');
      }

      const now = new Date().toISOString();

      transaction.update(ref, {
        participants: updatedParticipants,
        updated_at: now,
      });

      return {
        ...schedule,
        participants: updatedParticipants,
        updated_at: now,
      };
    });
  }

  /** Same identity rule as the presence confirmation: user id or active member id. */
  async isScheduleParticipant(schedule: ScheduleRecord, ministryId: string, userId: string): Promise<boolean> {
    const memberSnap = await db
      .collection('ministry_members')
      .where('ministry_id', '==', ministryId)
      .where('user_id', '==', userId)
      .limit(10)
      .get();
    const ownIds = new Set<string>([userId]);
    for (const doc of memberSnap.docs || []) {
      if (doc.data()?.status !== 'removed') ownIds.add(doc.id);
    }

    return (schedule.participants || []).some((p) => {
      const { id, userId: camelId, user_id: snakeId } = p as { id?: unknown; userId?: unknown; user_id?: unknown };
      return (typeof id === 'string' && ownIds.has(id.trim())) || camelId === userId || snakeId === userId;
    });
  }

  async getScheduleComments(
    scheduleId: string,
    ministryId: string,
    limitCount = 50,
    olderCursor?: string
  ): Promise<ScheduleCommentRecord[]> {
    await this.getScheduleById(scheduleId, ministryId);

    let query: any = this.commentsCol
      .where('schedule_id', '==', scheduleId)
      .orderBy('created_at', 'desc')
      .orderBy(FieldPath.documentId(), 'desc');

    if (olderCursor) {
      const cursorData = decodeCommentCursor(olderCursor, scheduleId);
      query = query.startAfter(cursorData.c, cursorData.id);
    }

    try {
      const snap = await query.limit(limitCount).get();
      const list = snap.docs.map((doc: any) => ({ id: doc.id, ...doc.data() } as ScheduleCommentRecord));
      list.reverse();
      return list;
    } catch (err: any) {
      if (process.env.NODE_ENV === 'production') {
        console.error('Erro na query de comentários do Firestore:', err);
        throw new AppError(500, 'Erro ao consultar comentários da escala. Verifique os índices do banco de dados.', {
          code: 'INDEX_REQUIRED_OR_QUERY_ERROR',
        });
      }

      console.warn('Fallback de desenvolvimento para comentários:', err?.message);
      const snap = await this.commentsCol.where('schedule_id', '==', scheduleId).get();
      const list = snap.docs.map((doc: any) => ({ id: doc.id, ...doc.data() } as ScheduleCommentRecord));
      list.sort((a, b) => (a.created_at > b.created_at ? 1 : -1));
      return list.slice(-limitCount);
    }
  }

  async addScheduleComment(
    ministryId: string,
    scheduleId: string,
    userId: string,
    userName: string,
    content: string
  ): Promise<ScheduleCommentRecord> {
    await this.getScheduleById(scheduleId, ministryId);

    const now = new Date().toISOString();
    const ref = this.commentsCol.doc();
    const commentData: ScheduleCommentRecord = {
      id: ref.id,
      schedule_id: scheduleId,
      ministry_id: ministryId,
      user_id: userId,
      user_name: userName,
      content,
      created_at: now,
    };

    await ref.set(commentData);
    return commentData;
  }
}

