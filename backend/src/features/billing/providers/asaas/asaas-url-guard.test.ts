import { describe, it, expect, vi, afterEach } from 'vitest';
import { isAsaasApiUrlAllowed } from './asaas-url-guard';
import { AsaasBillingProvider } from './asaas.provider';

describe('Asaas URL guard (GAP-013)', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each([
    'https://sandbox.asaas.com/api/v3',
    'https://api-sandbox.asaas.com/v3',
    'http://127.0.0.1:9000/v3',
    'http://localhost:9000',
  ])('accepts %s outside production', (url) => {
    expect(isAsaasApiUrlAllowed(url, 'preview')).toBe(true);
    expect(isAsaasApiUrlAllowed(url, undefined)).toBe(true);
  });

  it.each([
    'https://api.asaas.com/v3',
    'https://API.ASAAS.COM/v3',
    'https://www.asaas.com/api/v3',
    'https://api.asaas.com./v3',
    'https://sandbox.asaas.com@api.asaas.com/v3',
    'https://sandbox.asaas.com.example.com/v3',
    'http://sandbox.asaas.com/api/v3',
    'not a url',
    '',
  ])('refuses %s outside production', (url) => {
    for (const env of ['preview', 'development', undefined]) expect(isAsaasApiUrlAllowed(url, env)).toBe(false);
  });

  it('leaves production as configured', () => {
    expect(isAsaasApiUrlAllowed('https://api.asaas.com/v3', 'production')).toBe(true);
  });

  it('reports the refusal as ours: nothing created, try again, webhooks still accepted', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    global.fetch = vi.fn() as any;
    const provider = new AsaasBillingProvider({ apiKey: 'fake_key', webhookToken: 'hook', apiUrl: 'https://api.asaas.com/v3' });

    const error = await provider.createCustomer({ ministryId: 'm1', ministryName: 'Demo' }).catch((e) => e);
    expect(provider.classifyErrorOutcome(error)).toBe('DEFINITE_NO_RESOURCE_CREATED');
    await expect(provider.getSubscriptionState('sub_1')).resolves.toMatchObject({ outcome: 'TRANSIENT_ERROR' });
    await expect(provider.inactivateSubscriptionStrict('sub_1')).resolves.toMatchObject({ outcome: 'TRANSIENT_ERROR' });
    expect(provider.validateWebhookRequest({ 'asaas-access-token': 'hook' })).toBe(true);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('keeps a missing key as before: a credential problem, outcome not proven', async () => {
    const provider = new AsaasBillingProvider({ apiKey: undefined, apiUrl: 'https://sandbox.asaas.com/api/v3' });

    const error = await provider.createCustomer({ ministryId: 'm1', ministryName: 'Demo' }).catch((e) => e);
    expect(provider.classifyErrorOutcome(error)).toBe('OUTCOME_UNCERTAIN');
    await expect(provider.getSubscriptionState('sub_1')).resolves.toMatchObject({ outcome: 'AUTH_ERROR' });
  });

  it('never reaches the network with a production address in Preview', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    global.fetch = vi.fn() as any;
    const provider = new AsaasBillingProvider({ apiKey: 'fake_key', apiUrl: 'https://api.asaas.com/v3' });

    await expect(provider.createCustomer({ ministryId: 'm1', ministryName: 'Demo' })).rejects.toMatchObject({ statusCode: 500 });
    await expect(provider.createDetachedCheckout({
      ministryId: 'm1', checkoutIntentId: 'i1', amountCents: 100, description: 'd', minutesToExpire: 30,
      successUrl: 'https://app.louvaio.com.br/success',
    })).rejects.toMatchObject({ statusCode: 500 });
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
