import { Router, Response, NextFunction } from 'express';
import { authenticate, AuthenticatedRequest } from '../../middleware/auth';
import { requireMinistryRole } from '../../middleware/rbac';
import { validate } from '../../middleware/validate';
import { getPersonReport, getReport } from './report.service';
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

// The person key comes from the team report; it is only looked up inside this ministry (anti-IDOR).
router.get(
  '/people/:personId',
  requireMinistryRole('admin'),
  validate(reportQuerySchema, 'query'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const ministryId = (req.params.ministryId || req.params.groupId) as string;
      const { from, to } = req.query as { from: string; to: string };
      res.json(await getPersonReport(ministryId, req.params.personId as string, from, to));
    } catch (err) {
      next(err);
    }
  }
);

export default router;
