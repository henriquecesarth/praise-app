import { Router, Request, Response, NextFunction } from 'express';
import { config } from '../../config/unifiedConfig';
import { AppError } from '../../middleware/error-handler';
import { verifyBearerSecret } from '../whatsapp/internal-whatsapp.controller';
import { NotificationDelivery } from './notification-delivery.service';
import { planStudyReminders, sweepStaleDevices } from './notification-planner';
import { retryPhotoCleanups } from '../account_deletion/photo-cleanup';

const router = Router();

/** Called by the scheduler: GET so that Cloud Scheduler and Vercel Cron can both use it. */
router.get('/notifications/tick', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!verifyBearerSecret(req.headers.authorization, process.env.CRON_SECRET || config.cronSecret)) {
      throw new AppError(401, 'UNAUTHORIZED: Credencial de cron inválida ou ausente.', { code: 'UNAUTHORIZED' });
    }
    res.setHeader('Cache-Control', 'no-store');
    const delivery = new NotificationDelivery();
    // A planner failure must not stop what is already queued.
    const planned = await Promise.allSettled([planStudyReminders(delivery), sweepStaleDevices()]);
    for (const result of planned) {
      if (result.status === 'rejected') console.warn('Falha no planejamento de notificações:', result.reason);
    }
    // Alongside the delivery, so a slow storage takes no time from the tick's limit.
    const [delivered] = await Promise.all([
      delivery.runDue(),
      retryPhotoCleanups().catch((err) => console.warn('Falha ao repetir a remoção de fotos:', err)),
    ]);
    res.json({ ok: true, ...delivered });
  } catch (err) {
    next(err);
  }
});

export default router;
