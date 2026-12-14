import { Router } from 'express';
import * as controller from './auth.controller';
import { validate } from '../../middleware/validate';
import { signupSchema, loginSchema, forgotPasswordSchema, updatePreferencesSchema, updateProfileSchema } from './auth.types';
import { authenticate } from '../../middleware/auth';

import accountDeletionRoutes from '../account_deletion/account-deletion.routes';
import pushDeviceRoutes from '../push_notifications/push-device.routes';
import notificationRoutes from '../notifications/notification.routes';

const router = Router();

router.post('/signup', validate(signupSchema), controller.signUp);
router.post('/login', validate(loginSchema), controller.login);
router.post('/forgot-password', validate(forgotPasswordSchema), controller.forgotPassword);
router.get('/me', authenticate, controller.getMe);
router.patch('/me', authenticate, validate(updateProfileSchema), controller.updateProfile);
router.patch('/me/preferences', authenticate, validate(updatePreferencesSchema), controller.updatePreferences);
router.use('/account-deletion', accountDeletionRoutes);
router.use('/push-devices', pushDeviceRoutes);
router.use('/notifications', authenticate, notificationRoutes);

export default router;
