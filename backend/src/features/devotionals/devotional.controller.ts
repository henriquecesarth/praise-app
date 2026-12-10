import { Response, NextFunction } from 'express';
import { BaseController } from '../../controllers/BaseController';
import { AuthenticatedRequest } from '../../middleware/auth';
import { DevotionalRepository } from '../../repositories/DevotionalRepository';
import { NotificationService } from '../notifications/notification.service';
import { listDevotionalsQuerySchema } from './devotional.types';

const ministryIdOf = (req: AuthenticatedRequest) => (req.params.ministryId || req.params.groupId) as string;

// Plain CRUD with no business rule of its own, so there is no service layer in between.
export class DevotionalController extends BaseController {
  constructor(
    private readonly repository: DevotionalRepository = new DevotionalRepository(),
    private readonly notifications: Pick<NotificationService, 'notifyStudyPublished'> = new NotificationService()
  ) {
    super();
  }

  private run =
    (action: (req: AuthenticatedRequest, res: Response) => Promise<void>) =>
    async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
      try {
        await action(req, res);
      } catch (err) {
        this.handleError(err, res, next);
      }
    };

  list = this.run(async (req, res) => {
    const { limit, cursor } = req.query as unknown as ReturnType<typeof listDevotionalsQuerySchema.parse>;
    this.handleSuccess(res, await this.repository.list(ministryIdOf(req), limit, cursor));
  });

  getById = this.run(async (req, res) => {
    this.handleSuccess(res, await this.repository.getById(req.params.devotionalId as string, ministryIdOf(req)));
  });

  create = this.run(async (req, res) => {
    const study = await this.repository.create(ministryIdOf(req), req.user!.id, req.body);
    try {
      await this.notifications.notifyStudyPublished(study);
    } catch (err) {
      console.warn('Falha não-bloqueante ao avisar o novo estudo:', err);
    }
    this.handleCreated(res, study);
  });

  update = this.run(async (req, res) => {
    this.handleSuccess(
      res,
      await this.repository.update(req.params.devotionalId as string, ministryIdOf(req), req.body)
    );
  });

  remove = this.run(async (req, res) => {
    await this.repository.delete(req.params.devotionalId as string, ministryIdOf(req));
    this.handleNoContent(res);
  });
}
