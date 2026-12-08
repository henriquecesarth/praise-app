import { describe, it, expect, vi, afterEach } from 'vitest';
import { MinistryRepository } from '../../repositories/MinistryRepository';
import { DevotionalRepository } from '../../repositories/DevotionalRepository';
import { mondayOf, nowInFortaleza } from '../../lib/local-date';
import devotionalRouter from './devotional.routes';
import { createDevotionalSchema } from './devotional.types';

const repoWith = (data: Record<string, unknown> | null) => {
  const repo = new DevotionalRepository();
  const written: any[] = [];
  const ref = {
    id: 'd1',
    get: async () => ({ exists: data !== null, id: 'd1', data: () => data }),
    set: async (value: unknown) => written.push(value),
    update: async (value: unknown) => written.push(value),
    delete: async () => written.push('deleted'),
  };
  (repo as any).col = { doc: () => ref };
  return { repo, written };
};

describe('Devotionals', () => {
  afterEach(() => vi.restoreAllMocks());

  it('keeps the week as a plain date in Fortaleza, never UTC', () => {
    // 01:30 UTC of Monday is still Sunday night in Fortaleza.
    const local = nowInFortaleza(new Date('2026-12-14T01:30:00Z'));
    expect(local).toEqual({ date: '2026-12-13', time: '22:30' });
    expect(mondayOf(local.date)).toBe('2026-12-07');
    expect(mondayOf('2026-12-07')).toBe('2026-12-07');
    expect(mondayOf('2027-01-01')).toBe('2026-12-28');
  });

  it('records the author from the session and normalizes the week to its Monday', async () => {
    const { repo, written } = repoWith(null);
    const input = createDevotionalSchema.parse({ title: 'Salmo 100', body: 'Texto', week_start: '2026-12-10', created_by: 'x' });
    await repo.create('min-1', 'leader', input);
    expect(written[0]).toMatchObject({ ministry_id: 'min-1', created_by: 'leader', week_start: '2026-12-07' });
  });

  it('refuses links that are not http or https', () => {
    const base = { title: 'T', body: 'B' };
    expect(createDevotionalSchema.safeParse({ ...base, link_url: 'javascript:alert(1)' }).success).toBe(false);
    expect(createDevotionalSchema.safeParse({ ...base, link_url: 'https://example.com/a' }).success).toBe(true);
    expect(createDevotionalSchema.safeParse({ ...base, link_url: '' }).success).toBe(true);
  });

  it('hides a study of another ministry from reading, editing and removal', async () => {
    const { repo, written } = repoWith({ ministry_id: 'min-2' });
    await expect(repo.getById('d1', 'min-1')).rejects.toMatchObject({ statusCode: 404 });
    await expect(repo.update('d1', 'min-1', { title: 'x' })).rejects.toMatchObject({ statusCode: 404 });
    await expect(repo.delete('d1', 'min-1')).rejects.toMatchObject({ statusCode: 404 });
    expect(written).toEqual([]);
  });

  it('answers 403 when a member tries to publish, edit or delete', async () => {
    vi.spyOn(MinistryRepository.prototype, 'getMinistryById').mockResolvedValue({ role: 'member' } as any);
    const guard = async (path: string, method: string) => {
      const layer: any = devotionalRouter.stack.find((l: any) => l.route?.path === path && l.route.methods[method]);
      const next = vi.fn();
      await layer.route.stack[0].handle({ user: { id: 'u1' }, params: { ministryId: 'min-1' } }, {}, next);
      return next.mock.calls[0][0];
    };
    expect(await guard('/', 'post')).toMatchObject({ statusCode: 403 });
    expect(await guard('/:devotionalId', 'put')).toMatchObject({ statusCode: 403 });
    expect(await guard('/:devotionalId', 'delete')).toMatchObject({ statusCode: 403 });
    expect(await guard('/', 'get')).toBeUndefined();
  });
});
