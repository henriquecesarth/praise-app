import { Router } from 'express';
import * as controller from './schedule.controller';
import { authenticate } from '../../middleware/auth';
import { requireMinistryRole } from '../../middleware/rbac';
import { enforceOperationalAccess } from '../../middleware/quota-enforcement';
import { validate } from '../../middleware/validate';
import { createScheduleSchema, updateScheduleSchema, createScheduleCommentSchema, confirmPresenceSchema, prepEventsSchema, prepEventResponseSchema } from './schedule.types';

const router = Router({ mergeParams: true });

router.use(authenticate);

router.get('/', requireMinistryRole('member'), controller.listSchedules);
router.get('/:scheduleId', requireMinistryRole('member'), controller.getScheduleById);
router.post('/', requireMinistryRole('admin'), enforceOperationalAccess, validate(createScheduleSchema), controller.createSchedule);
router.put('/:scheduleId', requireMinistryRole('admin'), enforceOperationalAccess, validate(updateScheduleSchema), controller.updateSchedule);
router.delete('/:scheduleId', requireMinistryRole('admin'), enforceOperationalAccess, controller.deleteSchedule);

router.patch(
  '/:scheduleId/confirmation',
  requireMinistryRole('member'),
  validate(confirmPresenceSchema),
  controller.updateConfirmation
);

router.put(
  '/:scheduleId/prep-events',
  requireMinistryRole('admin'),
  enforceOperationalAccess,
  validate(prepEventsSchema),
  controller.replacePrepEvents
);
router.patch(
  '/:scheduleId/prep-events/:eventType/response',
  requireMinistryRole('member'),
  validate(prepEventResponseSchema),
  controller.answerPrepEvent
);

router.get('/:scheduleId/comments',requireMinistryRole('member'), controller.getScheduleComments);
router.post(
  '/:scheduleId/comments',
  requireMinistryRole('member'),
  enforceOperationalAccess,
  validate(createScheduleCommentSchema),
  controller.addScheduleComment
);

export default router;

