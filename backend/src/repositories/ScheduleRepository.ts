import { FieldPath } from 'firebase-admin/firestore';
import { db } from '../lib/firebase';
import { AppError } from '../middleware/error-handler';
import { nowInFortaleza } from '../lib/local-date';
import { isHiddenFrom } from '../features/schedules/schedule-visibility';
import {
  mergePrepEvents,
  pruneResponses,
  PrepEventInput,
  PrepEventRecord,
  PrepEventType,
} from '../features/schedules/prep-events';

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
  participants: Array<{
    id: string;
    name: string;
    role: string;
    confirmed?: boolean;
    confirmation_updated_at?: string;
    assigned_at?: string;
    user_id?: string;
  }>;
  prep_events?: PrepEventRecord[];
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

  /** A ministry's schedules between two local dates, inclusive. */
  async getSchedulesBetween(ministryId: string, from: string, to: string, limit = 50): Promise<ScheduleRecord[]> {
    const snap = await this.schedulesCol
      .where('ministry_id', '==', ministryId)
      .where('date', '>=', from)
      .where('date', '<=', to)
      .orderBy('date', 'desc')
      .limit(limit)
      .get();
    return snap.docs.map((doc) => ({ ...(doc.data() as ScheduleRecord), id: doc.id }));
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
      participants: (data.participants || []).map(({ confirmation_updated_at: _ignored, ...p }: any) => ({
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

  /**
   * Keeps assignment and confirmation history. For someone already on the schedule the stored
   * confirmation wins: clients send back the list as it was when the edit form opened.
   */
  private mergeParticipants(
    existing: ScheduleRecord['participants'],
    incoming: ScheduleRecord['participants'],
    now: string
  ): ScheduleRecord['participants'] {
    return incoming.map(({ confirmation_updated_at: _ignored, ...p }) => {
      const prev = existing.find(
        (ep) => (ep.id && ep.id === p.id) || (ep.user_id && ep.user_id === p.user_id)
      );
      const { confirmed: sent, ...rest } = p;
      const confirmed = prev ? prev.confirmed : sent;
      const changedAt = prev ? prev.confirmation_updated_at : confirmed === undefined ? undefined : now;
      return {
        ...rest,
        ...(confirmed === undefined ? {} : { confirmed }),
        ...(changedAt === undefined ? {} : { confirmation_updated_at: changedAt }),
        assigned_at: prev?.assigned_at || now,
      };
    });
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
      updatePayload.participants = this.mergeParticipants(existingParticipants, data.participants, now);
    }

    if ((data as any).durationMinutes !== undefined && data.duration_minutes === undefined) {
      updatePayload.duration_minutes = (data as any).durationMinutes;
      delete updatePayload.durationMinutes;
    }

    // Mass assignment guard
    delete updatePayload.id;
    delete updatePayload.ministry_id;
    delete updatePayload.created_by;
    delete updatePayload.prep_events;

    if (data.participants !== undefined) {
      // Confirmations and event answers change on their own: read and write them together.
      await db.runTransaction(async (transaction) => {
        const current = ((await transaction.get(ref)).data() || {}) as ScheduleRecord;
        const participants = this.mergeParticipants(current.participants || [], data.participants!, now);
        transaction.update(ref, {
          ...updatePayload,
          participants,
          ...(current.prep_events?.length
            ? { prep_events: pruneResponses(current.prep_events, participants) }
            : {}),
        });
      });
    } else {
      await ref.update(updatePayload);
    }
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

  /**
   * Reads the schedule inside the transaction and resolves which participant entries belong to the
   * session user. Shared by every self-service answer, so ownership is decided in one place.
   */
  private async readOwnSchedule(
    transaction: FirebaseFirestore.Transaction,
    ref: FirebaseFirestore.DocumentReference,
    ministryId: string,
    userId: string,
    isAdmin: boolean
  ): Promise<{ schedule: ScheduleRecord; isOwn: (p: ScheduleRecord['participants'][number]) => boolean }> {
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

    // Checked before anything else, so a private schedule never answers differently from a missing one.
    if (schedule.ministry_id !== ministryId || isHiddenFrom(schedule, isAdmin)) {
      throw new AppError(404, 'Escala não encontrada.');
    }

    // Schedule dates are the church's calendar: after 21:00 UTC is already tomorrow.
    if (schedule.date < nowInFortaleza().date) {
      throw new AppError(400, 'Não é possível alterar a confirmação de presença de uma escala que já passou.');
    }

    // Consultar pertencimento oficial na coleção ministry_members (R4-6: membro removido não pode confirmar/recusar)
    const memberQuery = db
      .collection('ministry_members')
      .where('ministry_id', '==', ministryId)
      .where('user_id', '==', userId)
      .limit(10);
    const memberSnap = await transaction.get(memberQuery as any) as any;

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

    const isOwn = (p: ScheduleRecord['participants'][number]): boolean => {
      const pId = typeof p.id === 'string' ? p.id.trim() : '';
      const pUserId = typeof (p as any).userId === 'string' ? (p as any).userId.trim() : '';
      const pUserSnakeId = typeof (p as any).user_id === 'string' ? (p as any).user_id.trim() : '';

      return (
        (pId !== '' && (pId === userId || activeMemberIds.has(pId))) ||
        (pUserId !== '' && pUserId === userId) ||
        (pUserSnakeId !== '' && pUserSnakeId === userId)
      );
    };

    if (!(schedule.participants || []).some(isOwn)) {
      throw new AppError(403, 'Você não está listado como participante desta escala.');
    }

    return { schedule, isOwn };
  }

  async updateParticipantConfirmation(
    scheduleId: string,
    ministryId: string,
    userId: string,
    _userName: string,
    confirmed: boolean,
    isAdmin = false
  ): Promise<ScheduleRecord> {
    const ref = this.schedulesCol.doc(scheduleId);

    return await db.runTransaction(async (transaction) => {
      const { schedule, isOwn } = await this.readOwnSchedule(transaction, ref, ministryId, userId, isAdmin);
      const now = new Date().toISOString();
      const participants = schedule.participants.map((p) =>
        isOwn(p) ? { ...p, confirmed, confirmation_updated_at: now } : p
      );
      const changes = {
        participants,
        updated_at: now,
        // Leaving the schedule also withdraws the answers given to its preparation events.
        ...(schedule.prep_events?.length
          ? { prep_events: pruneResponses(schedule.prep_events, participants) }
          : {}),
      };

      transaction.update(ref, changes);
      return { ...schedule, ...changes };
    });
  }

  async replacePrepEvents(scheduleId: string, ministryId: string, events: PrepEventInput[]): Promise<ScheduleRecord> {
    const ref = this.schedulesCol.doc(scheduleId);

    return await db.runTransaction(async (transaction) => {
      const doc = await transaction.get(ref);
      const schedule = { ...(doc.data() || {}), id: doc.id } as ScheduleRecord;
      if (!doc.exists || schedule.ministry_id !== ministryId) {
        throw new AppError(404, 'Escala não encontrada.');
      }

      const now = new Date().toISOString();
      const prep_events = mergePrepEvents(schedule.prep_events || [], events, now);
      transaction.update(ref, { prep_events, updated_at: now });
      // Same duration mapping as getScheduleById: the client edits whatever this returns.
      const stored = schedule as ScheduleRecord & { durationMinutes?: number };
      const durationMinutes = stored.duration_minutes ?? stored.durationMinutes;
      return { ...schedule, durationMinutes, prep_events, updated_at: now } as ScheduleRecord;
    });
  }

  async answerPrepEvent(
    scheduleId: string,
    ministryId: string,
    userId: string,
    type: PrepEventType,
    answer: { confirmed: boolean; date: string; time: string },
    isAdmin = false
  ): Promise<ScheduleRecord> {
    const ref = this.schedulesCol.doc(scheduleId);

    return await db.runTransaction(async (transaction) => {
      const { schedule, isOwn } = await this.readOwnSchedule(transaction, ref, ministryId, userId, isAdmin);

      const event = (schedule.prep_events || []).find((e) => e.type === type);
      if (!event) {
        throw new AppError(404, 'Evento de preparação não encontrado.');
      }
      if (event.date !== answer.date || event.time !== answer.time) {
        throw new AppError(409, 'O evento mudou de data ou horário. Atualize a página e responda novamente.', {
          code: 'PREP_EVENT_CHANGED',
        });
      }
      const local = nowInFortaleza();
      if (`${event.date}T${event.time}` < `${local.date}T${local.time}`) {
        throw new AppError(400, 'Não é possível alterar a confirmação de um evento que já passou.');
      }

      const confirmedEntries = schedule.participants.filter((p) => isOwn(p) && p.confirmed === true);
      if (confirmedEntries.length === 0) {
        throw new AppError(409, 'Confirme a escala antes de responder aos eventos de preparação.', {
          code: 'SCHEDULE_NOT_CONFIRMED',
        });
      }

      const now = new Date().toISOString();
      const responses = { ...(event.responses || {}) };
      for (const p of confirmedEntries) {
        responses[p.id] = { status: answer.confirmed ? 'confirmed' : 'declined', updated_at: now };
      }
      const prep_events = schedule.prep_events!.map((e) => (e.type === type ? { ...e, responses } : e));

      transaction.update(ref, { prep_events, updated_at: now });
      return { ...schedule, prep_events, updated_at: now };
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

  /** Null when the comment is gone or belongs to another ministry or schedule. */
  async findScheduleComment(
    ministryId: string,
    scheduleId: string,
    commentId: string
  ): Promise<ScheduleCommentRecord | null> {
    const data = (await this.commentsCol.doc(commentId).get()).data() as ScheduleCommentRecord | undefined;
    return data?.ministry_id === ministryId && data.schedule_id === scheduleId ? data : null;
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

