import { ScheduleRepository, ScheduleRecord, ScheduleCommentRecord } from '../../repositories/ScheduleRepository';
import { NotificationService } from '../notifications/notification.service';
import { AppError } from '../../middleware/error-handler';
import { PrepEventInput, PrepEventType } from './prep-events';
import { isHiddenFrom } from './schedule-visibility';

export class ScheduleService {
  constructor(
    private readonly scheduleRepository: ScheduleRepository = new ScheduleRepository(),
    private readonly notificationService: NotificationService = new NotificationService()
  ) {}

  private validateParticipantUniqueness(participants?: Array<{ id: string }>): void {
    if (!participants || participants.length <= 1) return;
    const seen = new Set<string>();
    for (const p of participants) {
      const id = p.id?.trim();
      if (!id) continue;
      if (seen.has(id)) {
        throw new AppError(400, 'Não é permitido adicionar o mesmo participante mais de uma vez na escala.', {
          code: 'DUPLICATE_PARTICIPANT',
        });
      }
      seen.add(id);
    }
  }

  async listSchedules(ministryId: string, isAdmin: boolean): Promise<ScheduleRecord[]> {
    const schedules = await this.scheduleRepository.getSchedulesByMinistry(ministryId);
    return schedules.filter((schedule) => !isHiddenFrom(schedule, isAdmin));
  }

  async getScheduleById(scheduleId: string, ministryId: string, isAdmin: boolean): Promise<ScheduleRecord> {
    const schedule = await this.scheduleRepository.getScheduleById(scheduleId, ministryId);
    // Same answer as a missing record: a member must not learn that a private schedule exists.
    if (isHiddenFrom(schedule, isAdmin)) {
      throw new AppError(404, 'Escala não encontrada.');
    }
    return schedule;
  }

  async createSchedule(ministryId: string, userId: string, data: Partial<ScheduleRecord>): Promise<ScheduleRecord> {
    this.validateParticipantUniqueness(data.participants);
    const created = await this.scheduleRepository.createSchedule(ministryId, userId, data);

    if (created.participants && created.participants.length > 0) {
      try {
        const participantUserIds = await this.notificationService.resolveParticipantUserIds(
          ministryId,
          created.participants
        );
        await this.notificationService.notifyScheduleAssigned(
          ministryId,
          created,
          participantUserIds,
          userId
        );
      } catch (err) {
        console.warn('Falha não-bloqueante ao processar notificações de criação da escala:', err);
      }
    }

    return created;
  }

  async updateSchedule(
    scheduleId: string,
    ministryId: string,
    data: Partial<ScheduleRecord>,
    actorId?: string
  ): Promise<ScheduleRecord> {
    if (data.participants !== undefined) {
      this.validateParticipantUniqueness(data.participants);
    }
    let previous: ScheduleRecord | null = null;
    try {
      previous = await this.scheduleRepository.getScheduleById(scheduleId, ministryId);
    } catch {
      // If get fails, let updateSchedule handle repository error
    }

    const updated = await this.scheduleRepository.updateSchedule(scheduleId, ministryId, data);

    if (previous) {
      try {
        await this.notificationService.notifyScheduleUpdated(
          ministryId,
          previous,
          updated,
          actorId
        );
      } catch (err) {
        console.warn('Falha não-bloqueante ao processar notificações de atualização da escala:', err);
      }
    }

    return updated;
  }

  async deleteSchedule(scheduleId: string, ministryId: string, actorId?: string): Promise<void> {
    let removed: ScheduleRecord | null = null;
    try {
      removed = await this.scheduleRepository.getScheduleById(scheduleId, ministryId);
    } catch {
      // If get fails, let deleteSchedule handle repository error
    }

    await this.scheduleRepository.deleteSchedule(scheduleId, ministryId);

    if (removed) {
      try {
        await this.notificationService.notifyScheduleCancelled(ministryId, removed, actorId);
      } catch (err) {
        console.warn('Falha não-bloqueante ao avisar o cancelamento da escala:', err);
      }
    }
  }

  async updateConfirmation(
    scheduleId: string,
    ministryId: string,
    userId: string,
    userName: string,
    confirmed: boolean,
    isAdmin: boolean
  ): Promise<ScheduleRecord> {
    return this.scheduleRepository.updateParticipantConfirmation(scheduleId, ministryId, userId, userName, confirmed, isAdmin);
  }

  async replacePrepEvents(
    scheduleId: string,
    ministryId: string,
    events: PrepEventInput[],
    actorId?: string
  ): Promise<ScheduleRecord> {
    const updated = await this.scheduleRepository.replacePrepEvents(scheduleId, ministryId, events);

    // The merge stamps only what is new or different with this write's time.
    const changed = (updated.prep_events ?? []).filter((event) => event.updated_at === updated.updated_at);
    if (changed.length > 0) {
      try {
        await this.notificationService.notifyPrepEvents(ministryId, updated, changed, actorId);
      } catch (err) {
        console.warn('Falha não-bloqueante ao avisar a preparação da escala:', err);
      }
    }
    return updated;
  }

  async answerPrepEvent(
    scheduleId: string,
    ministryId: string,
    userId: string,
    type: PrepEventType,
    answer: { confirmed: boolean; date: string; time: string },
    isAdmin: boolean
  ): Promise<ScheduleRecord> {
    return this.scheduleRepository.answerPrepEvent(scheduleId, ministryId, userId, type, answer, isAdmin);
  }

  /** Comments belong to whoever is on the schedule, plus ministry admins. */
  private async assertCommentAccess(
    scheduleId: string,
    ministryId: string,
    viewer: { userId: string; isAdmin: boolean }
  ): Promise<void> {
    const schedule = await this.getScheduleById(scheduleId, ministryId, viewer.isAdmin);
    if (viewer.isAdmin) return;
    if (await this.scheduleRepository.isScheduleParticipant(schedule, ministryId, viewer.userId)) return;
    throw new AppError(403, 'Os comentários são restritos a quem está na escala e aos administradores.', {
      code: 'SCHEDULE_COMMENTS_FORBIDDEN',
    });
  }

  async getScheduleComments(
    scheduleId: string,
    ministryId: string,
    viewer: { userId: string; isAdmin: boolean },
    limitCount = 50,
    olderCursor?: string
  ): Promise<ScheduleCommentRecord[]> {
    await this.assertCommentAccess(scheduleId, ministryId, viewer);
    return this.scheduleRepository.getScheduleComments(scheduleId, ministryId, limitCount, olderCursor);
  }

  async addScheduleComment(
    ministryId: string,
    scheduleId: string,
    userId: string,
    userName: string,
    content: string,
    isAdmin: boolean
  ): Promise<ScheduleCommentRecord> {
    await this.assertCommentAccess(scheduleId, ministryId, { userId, isAdmin });
    const comment = await this.scheduleRepository.addScheduleComment(ministryId, scheduleId, userId, userName, content);

    try {
      const schedule = await this.scheduleRepository.getScheduleById(scheduleId, ministryId);
      await this.notificationService.notifyScheduleComment(
        ministryId,
        schedule,
        comment,
        userId,
        userName
      );
    } catch (err) {
      console.warn('Falha não-bloqueante ao processar notificações de comentário na escala:', err);
    }

    return comment;
  }
}

