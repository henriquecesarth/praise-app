import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../../middleware/auth';
import { AvatarService } from './avatar.service';

const service = new AvatarService();

function send(res: Response, { etag, body }: { etag: string; body: Buffer | null }) {
  // Never stored by shared caches, and revalidated on every use so lost access takes effect at once.
  res.set({ 'Cache-Control': 'private, no-cache', ETag: etag, 'X-Content-Type-Options': 'nosniff' });
  if (!body) {
    res.status(304).end();
    return;
  }
  res.type('image/jpeg').send(body);
}

export async function getOwn(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    send(res, await service.read(req.user!.id, req.get('if-none-match')));
  } catch (err) {
    next(err);
  }
}

export async function getMember(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { ministryId, memberId } = req.params as { ministryId: string; memberId: string };
    send(res, await service.readMember(ministryId, memberId, req.get('if-none-match')));
  } catch (err) {
    next(err);
  }
}

export async function putOwn(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    res.json(await service.save(req.user!.id, req.body));
  } catch (err) {
    next(err);
  }
}

export async function deleteOwn(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    await service.remove(req.user!.id);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}
