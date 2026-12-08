import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { config } from '../../config/unifiedConfig';
import { AuthService } from './auth.service';

describe('Forgot password', () => {
  const original = config.firebaseWebApiKey;

  beforeEach(() => {
    config.firebaseWebApiKey = 'test-key';
  });

  afterEach(() => {
    config.firebaseWebApiKey = original;
    vi.unstubAllGlobals();
  });

  const provider = (status: number, message?: string) => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: status === 200,
      status,
      json: async () => ({ error: { message } }),
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  it('asks Firebase for a reset e-mail', async () => {
    const fetchMock = provider(200);
    await new AuthService().forgotPassword('ana@example.com');
    expect(fetchMock.mock.calls[0][0]).toContain('accounts:sendOobCode');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      requestType: 'PASSWORD_RESET',
      email: 'ana@example.com',
    });
  });

  it('answers the same whether or not the account exists', async () => {
    provider(200);
    const known = await new AuthService().forgotPassword('ana@example.com');
    provider(400, 'EMAIL_NOT_FOUND');
    expect(await new AuthService().forgotPassword('ninguem@example.com')).toEqual(known);
  });

  it('reports a provider outage without forwarding its message', async () => {
    provider(400, 'API_KEY_INVALID');
    await expect(new AuthService().forgotPassword('ana@example.com')).rejects.toMatchObject({ statusCode: 503 });
  });
});
