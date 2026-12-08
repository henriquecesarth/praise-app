import { Router, Response, NextFunction } from 'express';
import { authenticate, AuthenticatedRequest } from '../../middleware/auth';
import { requireMinistryRole } from '../../middleware/rbac';
import { validate } from '../../middleware/validate';
import { getReport } from './report.service';
import { reportQuerySchema } from './report.types';

const router = Router({ mergeParams: true });

router.use(authenticate);

router.get(
  '/',
  requireMinistryRole('admin'),
  validate(reportQuerySchema, 'query'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const ministryId = (req.params.ministryId || req.params.groupId) as string;
      const { from, to } = req.query as { from: string; to: string };
      res.json(await getReport(ministryId, from, to));
    } catch (err) {
      next(err);
    }
  }
);

export default router;
