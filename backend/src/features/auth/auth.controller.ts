import { Request, Response, NextFunction } from 'express';
import { BaseController } from '../../controllers/BaseController';
import { AuthService } from './auth.service';
import { AuthenticatedRequest } from '../../middleware/auth';
import { AppError } from '../../middleware/error-handler';

export class AuthController extends BaseController {
  constructor(private readonly authService: AuthService = new AuthService()) {
    super();
  }

  signUp = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.authService.signUp(req.body);
      this.handleCreated(res, result);
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  forgotPassword = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      this.handleSuccess(res, await this.authService.forgotPassword(req.body.email));
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.authService.login(req.body);
      this.handleSuccess(res, result);
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  getMe = async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user?.id) {
        throw new AppError(401, 'Sessão inválida ou expirada. Faça login novamente.');
      }
      const user = await this.authService.getMe(req.user.id);
      this.handleSuccess(res, user);
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  updateProfile = async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user?.id) {
        throw new AppError(401, 'Sessão inválida ou expirada. Faça login novamente.');
      }
      this.handleSuccess(res, await this.authService.updateProfile(req.user.id, req.body));
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  updatePreferences = async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user?.id) {
        throw new AppError(401, 'Sessão inválida ou expirada. Faça login novamente.');
      }
      const preferences = await this.authService.updatePreferences(req.user.id, req.body);
      this.handleSuccess(res, { preferences });
    } catch (err) {
      this.handleError(err, res, next);
    }
  };
}

const instance = new AuthController();
export const signUp = instance.signUp;
export const login = instance.login;
export const forgotPassword = instance.forgotPassword;
export const getMe = instance.getMe;
export const updateProfile = instance.updateProfile;
export const updatePreferences =instance.updatePreferences;
