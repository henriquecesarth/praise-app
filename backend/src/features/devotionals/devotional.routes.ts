import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { requireMinistryRole } from '../../middleware/rbac';
import { enforceOperationalAccess } from '../../middleware/quota-enforcement';
import { validate } from '../../middleware/validate';
import { DevotionalController } from './devotional.controller';
import { createDevotionalSchema, updateDevotionalSchema, listDevotionalsQuerySchema } from './devotional.types';

const router = Router({ mergeParams: true });
const controller = new DevotionalController();

router.use(authenticate);

router.get('/', requireMinistryRole('member'), validate(listDevotionalsQuerySchema, 'query'), controller.list);
router.get('/:devotionalId', requireMinistryRole('member'), controller.getById);
router.post('/', requireMinistryRole('admin'), enforceOperationalAccess, validate(createDevotionalSchema), controller.create);
router.put('/:devotionalId', requireMinistryRole('admin'), enforceOperationalAccess, validate(updateDevotionalSchema), controller.update);
router.delete('/:devotionalId', requireMinistryRole('admin'), enforceOperationalAccess, controller.remove);

export default router;
