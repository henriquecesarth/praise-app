import crypto from 'crypto';
import { config } from '../../../../config/unifiedConfig';
import { PlanId, BillingInterval } from '../../../../config/plans.config';
import { BillingProviderName } from '../../billing.types';
import {
  BillingProvider,
  ParsedWebhookEvent,
  NormalizedWebhookEventType,
  ProviderPaymentRecord,
  ProviderErrorOutcome,
  CreateDetachedCheckoutParams,
  CreateDetachedCheckoutResult,
  ProviderSubscriptionReadOutcomeType,
  ProviderSubscriptionState,
  ProviderSubscriptionInactivateOutcomeType,
  ProviderSubscriptionInactivateResult,
  ProviderSubscriptionReactivateOutcomeType,
  ProviderSubscriptionReactivateResult,
  ProviderPaymentListOutcomeType,
  ProviderPaymentListResult,
} from '../billing-provider.interface';
import { AppError } from '../../../../middleware/error-handler';
import { getCurrentBillingDate } from '../../../../utils/billing-date';
import { providerBrlDecimalToCents, centsToProviderBrlDecimal } from '../../billing-money.utils';
import { isAsaasApiUrlAllowed } from './asaas-url-guard';

export const HTTP_CREATE_CHECKOUT_TIMEOUT_MS = 25_000;
export const HTTP_DEFAULT_TIMEOUT_MS = 25_000;

type ReadJsonSafe = <T = any>(syntaxFallback?: T) => Promise<T>;

async function withTimedFetch<T>(
  url: string,
  init: RequestInit,
  onResponse: (response: Response, readJsonSafe: ReadJsonSafe) => Promise<T>,
  timeoutMs: number = HTTP_DEFAULT_TIMEOUT_MS
): Promise<T> {
  const controller = new AbortController();
  let upstreamCleanup: (() => void) | undefined;

  if (init.signal) {
    if (init.signal.aborted) {
      controller.abort(init.signal.reason);
    } else {
      const onUpstreamAbort = () => controller.abort(init.signal?.reason);
      init.signal.addEventListener('abort', onUpstreamAbort, { once: true });
      upstreamCleanup = () => init.signal?.removeEventListener('abort', onUpstreamAbort);
    }
  }

  const timer = setTimeout(() => {
    const timeoutError = new Error(`Asaas HTTP request timed out after ${timeoutMs}ms`);
    timeoutError.name = 'TimeoutError';
    controller.abort(timeoutError);
  }, timeoutMs);

  try {
    const response = await globalThis.fetch(url, {
      ...init,
      signal: controller.signal,
    });
    const readJsonSafe: ReadJsonSafe = async <J = any>(syntaxFallback?: J): Promise<J> => {
      try {
        return (await response.json()) as J;
      } catch (err: any) {
        if (err instanceof SyntaxError && syntaxFallback !== undefined) {
          return syntaxFallback;
        }
        throw err;
      }
    };
    return await onResponse(response, readJsonSafe);
  } finally {
    clearTimeout(timer);
    upstreamCleanup?.();
  }
}

export function buildOfficialCheckoutUrl(checkoutId: string, isSandbox: boolean): string {
  const host = isSandbox ? 'https://sandbox.asaas.com' : 'https://asaas.com';
  return `${host}/checkoutSession/show?id=${checkoutId}`;
}

export function validateAndResolveCheckoutUrl(
  data: { id?: string; link?: string },
  isSandbox: boolean
): string {
  if (!data?.id || typeof data.id !== 'string' || !data.id.trim()) {
    throw new AppError(500, 'Gateway Asaas não retornou ID de checkout na criação.', {
      code: 'PROVIDER_RESPONSE_MISSING_ID',
    });
  }

  const cleanId = data.id.trim();

  if (data.link && typeof data.link === 'string' && data.link.trim()) {
    try {
      const parsedUrl = new URL(data.link.trim());
      const expectedHosts = isSandbox
        ? ['sandbox.asaas.com']
        : ['asaas.com', 'www.asaas.com'];

      if (expectedHosts.includes(parsedUrl.hostname.toLowerCase())) {
        return data.link.trim();
      }

      throw new AppError(
        500,
        `Host inesperado no link de checkout retornado pelo Asaas ('${parsedUrl.hostname}'). Esperado: ${expectedHosts.join(' ou ')}.`,
        {
          code: 'INVALID_CHECKOUT_LINK_HOST',
          checkoutId: cleanId,
          unexpectedHost: parsedUrl.hostname,
        }
      );
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, `Link de checkout malformado retornado pelo Asaas ('${data.link}').`, {
        code: 'MALFORMED_CHECKOUT_LINK',
        checkoutId: cleanId,
      });
    }
  }

  return buildOfficialCheckoutUrl(cleanId, isSandbox);
}

export class AsaasBillingProvider implements BillingProvider {
  readonly name: BillingProviderName = 'asaas';

  private readonly apiUrl: string;
  private readonly apiKey?: string;
  private readonly webhookToken?: string;
  private readonly urlRefused: boolean;

  constructor(options?: { apiUrl?: string; apiKey?: string; webhookToken?: string }) {
    this.apiUrl = (options && 'apiUrl' in options ? (options.apiUrl || '') : config.asaas.apiUrl).replace(/\/+$/, '');
    const apiKey = options && 'apiKey' in options ? options.apiKey : config.asaas.apiKey;
    // Without the key every provider call stops before the network; incoming webhooks keep working.
    const blocked = Boolean(this.apiUrl) && !isAsaasApiUrlAllowed(this.apiUrl, process.env.VERCEL_ENV);
    this.urlRefused = blocked;
    if (blocked && apiKey) {
      console.error('ASAAS_API_URL recusada: fora da produção só o Sandbox do Asaas ou um endereço local são aceitos.');
    }
    this.apiKey = blocked ? undefined : apiKey;
    this.webhookToken = options && 'webhookToken' in options ? options.webhookToken : config.asaas.webhookToken;
  }

  /** A refused address is our own decision, made before any request: nothing reached Asaas. */
  private notConfigured(): AppError {
    return new AppError(
      500,
      'Gateway Asaas não configurado.',
      this.urlRefused ? { code: 'ASAAS_URL_REFUSED' } : undefined
    );
  }

  /**
   * For the strict reads and writes. A refused address is something to try again after the
   * configuration is fixed, not a rejected credential that needs someone to look at the account.
   */
  private notConfiguredResult() {
    return {
      outcome: this.urlRefused ? ('TRANSIENT_ERROR' as const) : ('AUTH_ERROR' as const),
      httpStatus: 500,
      errorMessage: 'Gateway Asaas não configurado.',
    };
  }

  /**
   * Classifica se uma falha na chamada de criação de recurso é definitiva
   * (certeza de que nenhum recurso financeiro foi gerado no provedor) ou incerta (timeout, 5xx, perda de conexão).
   */
  classifyErrorOutcome(error: any): ProviderErrorOutcome {
    if (!error) {
      return 'DEFINITE_NO_RESOURCE_CREATED';
    }

    if (error instanceof AppError) {
      if ((error.details as { code?: string } | undefined)?.code === 'ASAAS_URL_REFUSED') {
        return 'DEFINITE_NO_RESOURCE_CREATED';
      }

      // Whitelist estrita e contratual oficial do endpoint POST /v3/checkouts do Asaas:
      // Apenas 400 (Bad Request - validação de payload/parâmetros) e 401 (Unauthorized - falha de autenticação/API Key)
      // possuem comprovação contratual de rejeição prévia à criação de recurso.
      //
      // Exigência de Error Origin: a resposta deve ser comprovadamente originária do gateway (isProviderResponse ou responseBody estruturado).
      //
      // Códigos como 403, 404, 422 (não documentado oficialmente no create checkout), 409, 429, outros 4xx e 5xx:
      // FAIL CLOSED como OUTCOME_UNCERTAIN (quarentena conservadora, zero blind retry).
      const deterministicStatusCodes = [400, 401];
      const statusCode = (error as any).statusCode || (error as any).status;
      const isStructuredProviderResponse = (error as any).isProviderResponse === true || !!(error as any).responseBody;

      if (isStructuredProviderResponse && deterministicStatusCodes.includes(statusCode)) {
        return 'DEFINITE_NO_RESOURCE_CREATED';
      }
      return 'OUTCOME_UNCERTAIN';
    }

    const message = (error.message || '').toLowerCase();
    const code = (error.code || '').toLowerCase();

    // Erros de rede, timeout, socket hangup ou abort são intrinsecamente incertos
    if (
      error.name === 'TimeoutError' ||
      code === 'etimedout' ||
      code === 'econnreset' ||
      code === 'econnaborted' ||
      code === 'enetunreach' ||
      message.includes('timeout') ||
      message.includes('timed out') ||
      message.includes('socket hang up') ||
      message.includes('abort')
    ) {
      return 'OUTCOME_UNCERTAIN';
    }

    return 'OUTCOME_UNCERTAIN';
  }

  /**
   * Cria ou localiza um cliente no Asaas
   */
  async createCustomer(params: {
    ministryId: string;
    ministryName: string;
    email?: string;
    taxId?: string;
    phone?: string;
  }): Promise<{ providerCustomerId: string }> {
    if (!this.apiKey) {
      throw this.notConfigured();
    }

    try {
      return await withTimedFetch(
        `${this.apiUrl}/customers`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            access_token: this.apiKey,
          },
          body: JSON.stringify({
            name: params.ministryName || `Ministério ${params.ministryId}`,
            email: params.email,
            cpfCnpj: params.taxId,
            phone: params.phone,
            mobilePhone: params.phone,
            externalReference: params.ministryId,
            notificationDisabled: false,
          }),
        },
        async (response, readJsonSafe) => {
          if (!response.ok) {
            const errBody = (await readJsonSafe({})) as any;
            const message = errBody?.errors?.[0]?.description || `Erro ao criar cliente no Asaas (HTTP ${response.status})`;
            throw new AppError(400, message);
          }

          const data = (await readJsonSafe()) as { id: string };
          return { providerCustomerId: data.id };
        }
      );
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, `Falha de comunicação com gateway Asaas: ${err.message}`);
    }
  }

  /**
   * Atualiza os dados de um cliente existente no Asaas
   */
  async updateCustomer(
    providerCustomerId: string,
    params: { name?: string; email?: string; phone?: string; taxId?: string }
  ): Promise<void> {
    if (!this.apiKey) {
      throw this.notConfigured();
    }
    try {
      await withTimedFetch(
        `${this.apiUrl}/customers/${providerCustomerId}`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            access_token: this.apiKey,
          },
          body: JSON.stringify({
            ...(params.name ? { name: params.name } : {}),
            ...(params.email ? { email: params.email } : {}),
            ...(params.phone ? { phone: params.phone, mobilePhone: params.phone } : {}),
            ...(params.taxId ? { cpfCnpj: params.taxId } : {}),
          }),
        },
        async (response, readJsonSafe) => {
          if (!response.ok) {
            const errBody = (await readJsonSafe({})) as any;
            const message = errBody?.errors?.[0]?.description || `Erro ao atualizar cliente no Asaas (HTTP ${response.status})`;
            throw new AppError(502, message, { code: 'ASAAS_CUSTOMER_UPDATE_FAILED' });
          }
        }
      );
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError(502, `Falha de comunicação ao atualizar cliente no Asaas: ${err.message}`, {
        code: 'ASAAS_CUSTOMER_UPDATE_FAILED',
      });
    }
  }

  /**
   * Localiza um cliente existente no Asaas pelo externalReference (ministryId)
   */
  async findCustomerByExternalReference(externalReference: string): Promise<{ providerCustomerId: string } | null> {
    if (!this.apiKey) {
      throw this.notConfigured();
    }

    try {
      const queryParams = new URLSearchParams({
        externalReference,
        limit: '5',
      });

      return await withTimedFetch(
        `${this.apiUrl}/customers?${queryParams.toString()}`,
        {
          headers: {
            access_token: this.apiKey,
          },
        },
        async (response, readJsonSafe) => {
          if (!response.ok) {
            if (response.status === 404) return null;
            throw new AppError(500, `Falha ao buscar cliente por externalReference no Asaas (HTTP ${response.status})`);
          }

          const data = (await readJsonSafe()) as any;
          const items = Array.isArray(data.data) ? data.data : [];
          const validCustomer = items.find((c: any) => c.externalReference === externalReference && !c.deleted);

          if (validCustomer && validCustomer.id) {
            return { providerCustomerId: validCustomer.id };
          }

          return null;
        }
      );
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, `Falha de comunicação ao buscar cliente por externalReference no Asaas: ${err.message}`);
    }
  }

  /**
   * Localiza uma assinatura existente no Asaas pelo externalReference (checkoutIntentId)
   */
  async findSubscriptionByExternalReference(externalReference: string): Promise<{
    providerSubscriptionId: string;
    providerCustomerId?: string;
    status: string;
    valueCents: number;
    cycle?: string;
    nextDueDate?: string;
  } | null> {
    if (!this.apiKey) {
      throw this.notConfigured();
    }

    try {
      const queryParams = new URLSearchParams({
        externalReference,
        limit: '5',
      });

      return await withTimedFetch(
        `${this.apiUrl}/subscriptions?${queryParams.toString()}`,
        {
          headers: {
            access_token: this.apiKey,
          },
        },
        async (response, readJsonSafe) => {
          if (!response.ok) {
            if (response.status === 404) return null;
            throw new AppError(500, `Falha ao buscar assinatura por externalReference no Asaas (HTTP ${response.status})`);
          }

          const data = (await readJsonSafe()) as any;
          const items = Array.isArray(data.data) ? data.data : [];
          const validSub = items.find((s: any) => s.externalReference === externalReference && s.status !== 'DELETED');

          if (validSub && validSub.id) {
            const valueCents = providerBrlDecimalToCents(validSub.value);
            return {
              providerSubscriptionId: validSub.id,
              providerCustomerId: validSub.customer,
              status: validSub.status,
              valueCents,
              cycle: validSub.cycle,
              nextDueDate: validSub.nextDueDate,
            };
          }

          return null;
        }
      );
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, `Falha de comunicação ao buscar assinatura por externalReference no Asaas: ${err.message}`);
    }
  }

  /**
   * Lista todas as cobranças geradas por uma sessão de checkout específica no Asaas.
   * Endpoint oficial Asaas: GET /v3/payments?checkoutSession={checkoutSessionId}
   */
  async listPaymentsByCheckoutSession(checkoutSessionId: string): Promise<Array<ProviderPaymentRecord>> {
    if (!this.apiKey) {
      throw this.notConfigured();
    }

    const limit = 50;
    let offset = 0;
    let hasMore = true;
    const allPayments: ProviderPaymentRecord[] = [];

    try {
      while (hasMore) {
        const queryParams = new URLSearchParams({
          checkoutSession: checkoutSessionId,
          offset: String(offset),
          limit: String(limit),
        });

        const page = await withTimedFetch(
          `${this.apiUrl}/payments?${queryParams.toString()}`,
          {
            headers: {
              access_token: this.apiKey,
            },
          },
          async (response, readJsonSafe) => {
            if (!response.ok) {
              if (response.status === 404) return { earlyReturn: [] as ProviderPaymentRecord[] };
              const errBody = (await readJsonSafe({})) as any;
              const message =
                errBody?.errors?.[0]?.description ||
                `Falha ao listar cobranças por checkoutSession no Asaas (HTTP ${response.status})`;
              const appErr = new AppError(response.status, message);
              (appErr as any).statusCode = response.status;
              (appErr as any).status = response.status;
              (appErr as any).isProviderResponse = true;
              (appErr as any).responseBody = errBody;
              throw appErr;
            }

            const data = (await readJsonSafe()) as {
              hasMore?: boolean;
              data?: any[];
              totalCount?: number;
            };
            return { data };
          }
        );
        if (page.earlyReturn) return page.earlyReturn;
        const data = page.data!;

        const items = Array.isArray(data.data) ? data.data : [];
        for (const item of items) {
          if (!item || typeof item !== 'object' || !item.id || !item.status) {
            throw new AppError(502, 'Resposta malformada do provedor Asaas: item de cobrança sem id ou status.');
          }
          const amountCents = providerBrlDecimalToCents(item.value);

          allPayments.push({
            id: item.id,
            subscriptionId: item.subscription,
            customerId: item.customer,
            status: item.status,
            dueDate: item.dueDate,
            ...(item.originalDueDate ? { originalDueDate: item.originalDueDate } : {}),
            amountCents,
            billingType: item.billingType,
            externalReference: item.externalReference,
          });
        }

        hasMore = Boolean(data.hasMore && items.length > 0);
        offset += limit;
      }

      return allPayments;
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, `Falha de comunicação ao listar cobranças por checkoutSession no Asaas: ${err.message}`);
    }
  }

  /**
   * Cria uma sessão hospedada no Asaas Checkout (POST /v3/checkouts) para assinatura recorrente
   */
  async createCheckout(params: {
    ministryId: string;
    checkoutIntentId?: string;
    providerCustomerId?: string;
    planId: PlanId;
    planName: string;
    interval: BillingInterval;
    addonBlocks: number;
    amountCents: number;
    successUrl?: string;
    cancelUrl?: string;
    expiredUrl?: string;
    customerData?: {
      name?: string;
      email?: string;
      cpfCnpj?: string;
      phone?: string;
    };
    nextDueDate?: string;
  }): Promise<{ checkoutUrl: string; checkoutId: string; expiresAt: string | null }> {
    const value = centsToProviderBrlDecimal(params.amountCents);
    const cycle = params.interval === 'annual' ? 'YEARLY' : 'MONTHLY';
    const checkoutDescription = `LouvAIO - Plano ${params.planName} (${params.interval === 'annual' ? 'Anual com 10% OFF' : 'Mensal'})`;
    const nextDueDate = params.nextDueDate || getCurrentBillingDate();

    const externalReference = params.checkoutIntentId || `intent_${params.ministryId}_${Date.now()}`;

    if (!this.apiKey) {
      throw this.notConfigured();
    }

    if (!params.successUrl || params.successUrl.includes('localhost') || params.successUrl.includes('127.0.0.1')) {
      throw new AppError(500, 'URL de callback do Asaas inválida ou aponta para localhost.');
    }

    try {
      const payload: any = {
        billingTypes: ['CREDIT_CARD'],
        chargeTypes: ['RECURRENT'],
        minutesToExpire: 60,
        externalReference,
        callback: {
          successUrl: params.successUrl,
          cancelUrl: params.cancelUrl || params.successUrl,
          expiredUrl: params.expiredUrl || params.cancelUrl || params.successUrl,
        },
        items: [
          {
            name: `Plano ${params.planName}`,
            description: checkoutDescription,
            quantity: 1,
            value,
          },
        ],
        subscription: {
          cycle,
          nextDueDate,
        },
      };

      if (params.providerCustomerId && params.providerCustomerId.trim()) {
        payload.customer = params.providerCustomerId.trim();
      } else if (params.customerData?.name) {
        payload.customerData = {
          name: params.customerData.name,
          email: params.customerData.email,
          cpfCnpj: params.customerData.cpfCnpj,
          phone: params.customerData.phone,
        };
      }

      return await withTimedFetch(
        `${this.apiUrl}/checkouts`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            access_token: this.apiKey,
          },
          body: JSON.stringify(payload),
        },
        async (response, readJsonSafe) => {
          if (!response.ok) {
            const errBody = (await readJsonSafe({})) as any;
            const message = errBody?.errors?.[0]?.description || `Erro ao gerar checkout no Asaas (HTTP ${response.status})`;
            throw new AppError(400, message);
          }

          const data = (await readJsonSafe()) as { id: string; link?: string; url?: string };
          const checkoutUrl = data.link || data.url || `https://sandbox.asaas.com/checkoutSession/show/${data.id}`;

          return {
            checkoutUrl,
            checkoutId: data.id,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
          };
        },
        HTTP_CREATE_CHECKOUT_TIMEOUT_MS
      );
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, `Falha de comunicação com gateway Asaas: ${err.message}`);
    }
  }

  /**
   * Cria uma sessão hospedada no Asaas Checkout (POST /v3/checkouts) para cobrança avulsa (DETACHED),
   * utilizada exclusivamente para ajuste de ativação antecipada (Early Activation).
   * Não cria recorrência, não inclui bloco subscription, e não interfere na assinatura futura.
   */
  async createDetachedCheckout(
    params: CreateDetachedCheckoutParams
  ): Promise<CreateDetachedCheckoutResult> {
    const value = centsToProviderBrlDecimal(params.amountCents);
    const externalReference = params.checkoutIntentId;

    if (!this.apiKey) {
      throw this.notConfigured();
    }

    if (typeof params.minutesToExpire !== 'number' || params.minutesToExpire < 10 || params.minutesToExpire > 1440) {
      throw new AppError(
        400,
        `minutesToExpire deve estar entre 10 e 1440 minutos conforme contrato oficial do Asaas (POST /v3/checkouts). Recebido: ${params.minutesToExpire}`,
        { code: 'INVALID_CHECKOUT_TTL' }
      );
    }

    if (!params.successUrl || typeof params.successUrl !== 'string' || !params.successUrl.trim()) {
      throw new AppError(400, 'Callback inválido: successUrl é obrigatória.');
    }

    const successUrl = params.successUrl.trim();
    const cancelUrl = (params.cancelUrl && params.cancelUrl.trim()) || successUrl;
    const expiredUrl = (params.expiredUrl && params.expiredUrl.trim()) || cancelUrl;

    if (!cancelUrl || !expiredUrl) {
      throw new AppError(400, 'Callback inválido: cancelUrl e expiredUrl são obrigatórias.');
    }

    if (successUrl.includes('localhost') || successUrl.includes('127.0.0.1')) {
      throw new AppError(500, 'URL de callback do Asaas inválida ou aponta para localhost.');
    }

    try {
      const payload: any = {
        billingTypes: ['CREDIT_CARD'],
        chargeTypes: ['DETACHED'],
        minutesToExpire: params.minutesToExpire,
        externalReference,
        callback: {
          successUrl,
          cancelUrl,
          expiredUrl,
        },
        items: [
          {
            name: 'Ativação Antecipada de Plano',
            description: params.description,
            quantity: 1,
            value,
          },
        ],
      };

      if (params.providerCustomerId && params.providerCustomerId.trim()) {
        payload.customer = params.providerCustomerId.trim();
      } else if (params.customerData?.name) {
        payload.customerData = {
          name: params.customerData.name,
          email: params.customerData.email,
          cpfCnpj: params.customerData.cpfCnpj,
          phone: params.customerData.phone,
        };
      }

      const isSandbox = this.apiUrl.includes('sandbox');
      return await withTimedFetch(
        `${this.apiUrl}/checkouts`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            access_token: this.apiKey,
          },
          body: JSON.stringify(payload),
        },
        async (response, readJsonSafe) => {
          if (!response.ok) {
            const errBody = (await readJsonSafe({})) as any;
            const message =
              errBody?.errors?.[0]?.description ||
              `Falha ao criar checkout avulso no Asaas (HTTP ${response.status})`;
            const error = new AppError(400, message);
            (error as any).status = response.status;
            (error as any).statusCode = response.status;
            (error as any).responseBody = errBody;
            (error as any).isProviderResponse = true;
            throw error;
          }

          const data = (await readJsonSafe({})) as {
            id?: string;
            link?: string;
            expiresAt?: string;
          };

          const checkoutUrl = validateAndResolveCheckoutUrl(data, isSandbox);

          return {
            checkoutUrl,
            checkoutId: data.id!,
            expiresAt: data.expiresAt || null,
          };
        },
        HTTP_CREATE_CHECKOUT_TIMEOUT_MS
      );
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, `Falha de comunicação com gateway Asaas: ${err.message}`);
    }
  }

  /**
   * Cancela uma sessão hospedada no Asaas Checkout (POST /v3/checkouts/{checkoutId}/cancel).
   * Retorna { success: true, status: 'CANCELED' } em caso de sucesso comprovado do gateway.
   * Não presume cancelamento seguro em erros (404, 401, 403, 5xx, timeout).
   */
  async cancelCheckout(checkoutId: string): Promise<{ success: boolean; status?: string }> {
    if (!this.apiKey) {
      throw this.notConfigured();
    }

    const cleanId = (checkoutId || '').trim();
    if (!cleanId) {
      throw new AppError(400, 'checkoutId é obrigatório para cancelamento.');
    }

    try {
      return await withTimedFetch(
        `${this.apiUrl}/checkouts/${cleanId}/cancel`,
        {
          method: 'POST',
          headers: {
            access_token: this.apiKey,
            'Content-Type': 'application/json',
          },
        },
        async (response, readJsonSafe) => {
          if (!response.ok) {
            const errBody = (await readJsonSafe({})) as any;
            const message =
              errBody?.errors?.[0]?.description ||
              `Falha ao cancelar checkout no Asaas (HTTP ${response.status})`;
            const appErr = new AppError(response.status >= 500 ? 500 : response.status, message);
            (appErr as any).statusCode = response.status;
            (appErr as any).status = response.status;
            (appErr as any).isProviderResponse = true;
            (appErr as any).responseBody = errBody;
            throw appErr;
          }

          // O gateway Asaas garante HTTP 200 para sucesso de cancelamento.
          // O adapter normaliza deterministicamente qualquer resposta HTTP 200 para
          // { success: true, status: 'CANCELED' }, sem depender de formato específico do payload de retorno.
          await readJsonSafe({});
          return { success: true, status: 'CANCELED' };
        },
        HTTP_CREATE_CHECKOUT_TIMEOUT_MS
      );
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, `Falha de comunicação ao cancelar checkout no Asaas: ${err.message}`);
    }
  }

  /**
   * Inativa assinatura no Asaas (PUT /v3/subscriptions/{id} com status: INACTIVE).
   * Impede a geração de novas cobranças recorrentes futuras, preservando cobranças
   * existentes pendentes/vencidas e o histórico financeiro da conta.
   */
  async inactivateSubscription(providerSubscriptionId: string): Promise<{ success: boolean }> {
    if (!this.apiKey) {
      throw this.notConfigured();
    }

    try {
      return await withTimedFetch(
        `${this.apiUrl}/subscriptions/${providerSubscriptionId}`,
        {
          method: 'PUT',
          headers: {
            access_token: this.apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ status: 'INACTIVE' }),
        },
        async (response, readJsonSafe) => {
          if (!response.ok && response.status !== 404) {
            const errBody = (await readJsonSafe({})) as any;
            const message = errBody?.errors?.[0]?.description || 'Erro ao inativar assinatura no Asaas';
            throw new AppError(400, message);
          }

          return { success: true };
        }
      );
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, `Falha de comunicação ao inativar assinatura Asaas: ${err.message}`);
    }
  }

  /**
   * Inativa assinatura no Asaas de forma estrita para V1 (PUT /v3/subscriptions/{id} com status: INACTIVE).
   * Distingue explicitamente HTTP 200 (SUCCESS), 404 (NOT_FOUND), 401/403 (AUTH_ERROR), 400 (CLIENT_ERROR) e timeout/5xx (TRANSIENT_ERROR).
   * NÃO silencia 404 (diferente do legacy inactivateSubscription).
   */
  async inactivateSubscriptionStrict(
    providerSubscriptionId: string
  ): Promise<ProviderSubscriptionInactivateResult> {
    if (!this.apiKey) {
      return this.notConfiguredResult();
    }

    try {
      return await withTimedFetch(
        `${this.apiUrl}/subscriptions/${providerSubscriptionId}`,
        {
          method: 'PUT',
          headers: {
            access_token: this.apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ status: 'INACTIVE' }),
        },
        async (response, readJsonSafe) => {
          if (response.ok) {
            return {
              outcome: 'SUCCESS' as const,
              httpStatus: response.status,
            };
          }

          if (response.status === 404) {
            return {
              outcome: 'NOT_FOUND' as const,
              httpStatus: 404,
              errorMessage: `Assinatura ${providerSubscriptionId} não encontrada para inativação no Asaas (404).`,
            };
          }

          if (response.status === 401 || response.status === 403) {
            return {
              outcome: 'AUTH_ERROR' as const,
              httpStatus: response.status,
              errorMessage: `Falha de autenticação/autorização ao inativar assinatura no Asaas (HTTP ${response.status}).`,
            };
          }

          if (response.status >= 500) {
            return {
              outcome: 'TRANSIENT_ERROR' as const,
              httpStatus: response.status,
              errorMessage: `Erro temporário no servidor do gateway Asaas (HTTP ${response.status}).`,
            };
          }

          const errBody = (await readJsonSafe({})) as any;
          const message = errBody?.errors?.[0]?.description || `Erro ao inativar assinatura no Asaas (HTTP ${response.status})`;

          return {
            outcome: 'CLIENT_ERROR' as const,
            httpStatus: response.status,
            errorMessage: message,
          };
        }
      );
    } catch (err: any) {
      return {
        outcome: 'TRANSIENT_ERROR',
        errorMessage: `Falha de comunicação/timeout ao inativar assinatura Asaas: ${err.message}`,
      };
    }
  }

  /**
   * Remove definitivamente uma assinatura no Asaas (DELETE /v3/subscriptions/{id}).
   * ATENÇÃO: Segundo a documentação do Asaas, DELETE remove a assinatura e também
   * exclui cobranças pendentes/overdue não pagas. Usar apenas quando remoção explícita for requerida.
   */
  async removeSubscription(providerSubscriptionId: string): Promise<{ success: boolean }> {
    if (!this.apiKey) {
      throw this.notConfigured();
    }

    try {
      return await withTimedFetch(
        `${this.apiUrl}/subscriptions/${providerSubscriptionId}`,
        {
          method: 'DELETE',
          headers: {
            access_token: this.apiKey,
          },
        },
        async (response, readJsonSafe) => {
          if (!response.ok && response.status !== 404) {
            const errBody = (await readJsonSafe({})) as any;
            const message = errBody?.errors?.[0]?.description || 'Erro ao remover assinatura no Asaas';
            throw new AppError(400, message);
          }

          return { success: true };
        }
      );
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, `Falha de comunicação ao remover assinatura Asaas: ${err.message}`);
    }
  }

  /**
   * Cancela/Interrompe a renovação da assinatura no Asaas.
   * Utiliza inativação via PUT status INACTIVE para cessar cobranças futuras sem destruir
   * cobranças existentes ou perdoar faturas pendentes.
   */
  async cancelSubscription(
    providerSubscriptionId: string,
    cancelAtPeriodEnd: boolean = true
  ): Promise<{ success: boolean; canceledAtPeriodEnd: boolean }> {
    await this.inactivateSubscription(providerSubscriptionId);
    return { success: true, canceledAtPeriodEnd: cancelAtPeriodEnd };
  }

  /**
   * Reativa uma assinatura inativada no Asaas (PUT /v3/subscriptions/{id} com status: ACTIVE e nextDueDate).
   */
  async reactivateSubscription(providerSubscriptionId: string, nextDueDate?: string): Promise<{ success: boolean }> {
    if (!this.apiKey) {
      throw this.notConfigured();
    }

    try {
      const bodyPayload: Record<string, any> = { status: 'ACTIVE' };
      if (nextDueDate) {
        bodyPayload.nextDueDate = nextDueDate;
      }

      return await withTimedFetch(
        `${this.apiUrl}/subscriptions/${providerSubscriptionId}`,
        {
          method: 'PUT',
          headers: {
            access_token: this.apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(bodyPayload),
        },
        async (response, readJsonSafe) => {
          if (!response.ok) {
            const errBody = (await readJsonSafe({})) as any;
            const message = errBody?.errors?.[0]?.description || 'Erro ao reativar assinatura no Asaas';
            throw new AppError(400, message);
          }

          return { success: true };
        }
      );
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, `Falha de comunicação ao reativar assinatura Asaas: ${err.message}`);
    }
  }

  /**
   * Reativa assinatura no Asaas de forma estrita para V1 (PUT /v3/subscriptions/{id} com status: ACTIVE e nextDueDate).
   * Distingue explicitamente HTTP 200 (SUCCESS), 404 (NOT_FOUND), 401/403 (AUTH_ERROR), 400 (CLIENT_ERROR),
   * timeout/5xx (TRANSIENT_ERROR) e payload malformado (MALFORMED_RESPONSE).
   * Não cria novas assinaturas nem cobranças. Não usa DELETE.
   */
  async reactivateSubscriptionStrict(
    providerSubscriptionId: string,
    nextDueDate?: string
  ): Promise<ProviderSubscriptionReactivateResult> {
    if (!this.apiKey) {
      return this.notConfiguredResult();
    }

    try {
      const bodyPayload: Record<string, any> = { status: 'ACTIVE' };
      if (nextDueDate) {
        bodyPayload.nextDueDate = nextDueDate;
      }

      return await withTimedFetch(
        `${this.apiUrl}/subscriptions/${providerSubscriptionId}`,
        {
          method: 'PUT',
          headers: {
            access_token: this.apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(bodyPayload),
        },
        async (response, readJsonSafe) => {
          if (response.ok) {
            const data = (await readJsonSafe(null)) as any;
            if (!data || typeof data !== 'object') {
              return {
                outcome: 'MALFORMED_RESPONSE' as const,
                httpStatus: response.status,
                errorMessage: 'Gateway Asaas retornou payload malformado ou vazio ao reativar assinatura.',
              };
            }
            return {
              outcome: 'SUCCESS' as const,
              httpStatus: response.status,
              status: data.status,
              nextDueDate: data.nextDueDate || null,
            };
          }

          if (response.status === 404) {
            return {
              outcome: 'NOT_FOUND' as const,
              httpStatus: 404,
              errorMessage: `Assinatura ${providerSubscriptionId} não encontrada para reativação no Asaas (404).`,
            };
          }

          if (response.status === 401 || response.status === 403) {
            return {
              outcome: 'AUTH_ERROR' as const,
              httpStatus: response.status,
              errorMessage: `Falha de autenticação/autorização ao reativar assinatura no Asaas (HTTP ${response.status}).`,
            };
          }

          if (response.status >= 500) {
            return {
              outcome: 'TRANSIENT_ERROR' as const,
              httpStatus: response.status,
              errorMessage: `Erro temporário no servidor do gateway Asaas ao reativar assinatura (HTTP ${response.status}).`,
            };
          }

          const errBody = (await readJsonSafe({})) as any;
          const message = errBody?.errors?.[0]?.description || `Erro ao reativar assinatura no Asaas (HTTP ${response.status})`;

          return {
            outcome: 'CLIENT_ERROR' as const,
            httpStatus: response.status,
            errorMessage: message,
          };
        }
      );
    } catch (err: any) {
      return {
        outcome: 'TRANSIENT_ERROR',
        errorMessage: `Falha de comunicação/timeout ao reativar assinatura Asaas: ${err.message}`,
      };
    }
  }

  /**
   * Lista todas as cobranças vinculadas a uma assinatura no Asaas tratando paginação.
   * Por padrão busca cobranças PENDING, mas aceita filtro opcional de status.
   */
  async listSubscriptionPayments(
    providerSubscriptionId: string,
    options?: { status?: string }
  ): Promise<Array<ProviderPaymentRecord>> {
    if (!this.apiKey) {
      throw this.notConfigured();
    }

    const statusFilter = options?.status !== undefined ? options.status : 'ALL';
    const limit = 50;
    let offset = 0;
    let hasMore = true;
    const allPayments: ProviderPaymentRecord[] = [];

    try {
      while (hasMore) {
        const queryParams = new URLSearchParams({
          offset: String(offset),
          limit: String(limit),
        });
        if (statusFilter && statusFilter !== 'ALL') {
          queryParams.set('status', statusFilter);
        }

        const page = await withTimedFetch(
          `${this.apiUrl}/subscriptions/${providerSubscriptionId}/payments?${queryParams.toString()}`,
          {
            headers: {
              access_token: this.apiKey,
            },
          },
          async (response, readJsonSafe) => {
            if (!response.ok) {
              if (response.status === 404) return { earlyReturn: [] as ProviderPaymentRecord[] };
              const errBody = (await readJsonSafe({})) as any;
              const message = errBody?.errors?.[0]?.description || `Falha ao listar cobranças da assinatura Asaas (HTTP ${response.status})`;
              throw new AppError(400, message);
            }

            const data = (await readJsonSafe()) as {
              hasMore?: boolean;
              data?: any[];
              totalCount?: number;
            };
            return { data };
          }
        );
        if (page.earlyReturn) return page.earlyReturn;
        const data = page.data!;

        const items = Array.isArray(data.data) ? data.data : [];
        for (const item of items) {
          const amountCents = providerBrlDecimalToCents(item.value);

          allPayments.push({
            id: item.id,
            subscriptionId: item.subscription || providerSubscriptionId,
            customerId: item.customer,
            status: item.status,
            dueDate: item.dueDate,
            ...(item.originalDueDate ? { originalDueDate: item.originalDueDate } : {}),
            amountCents,
            billingType: item.billingType,
            externalReference: item.externalReference,
            ...(item.invoiceUrl ? { invoiceUrl: item.invoiceUrl } : {}),
            ...(item.paymentDate ? { paymentDate: item.paymentDate } : {}),
            ...(item.clientPaymentDate ? { clientPaymentDate: item.clientPaymentDate } : {}),
          });
        }

        hasMore = Boolean(data.hasMore && items.length > 0);
        offset += limit;
      }

      return allPayments;
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, `Falha de comunicação ao listar cobranças Asaas: ${err.message}`);
    }
  }

  /**
   * Lista de forma exaustiva e estrita todas as cobranças da assinatura no Asaas (Phase 3D.2).
   * Distingue explicitamente:
   * - SUCCESS: todas as páginas consumidas, pagamentos deduplicados e ordenados.
   * - NOT_FOUND: HTTP 404 (divergência de recurso - nunca tratado como array vazio).
   * - AUTH_ERROR: HTTP 401/403.
   * - TRANSIENT_ERROR: timeout, network error, HTTP 5xx.
   * - MALFORMED_RESPONSE: payload malformado, conflito de status entre páginas ou limite de paginação excedido.
   */
  async listAllSubscriptionPaymentsStrict(
    providerSubscriptionId: string
  ): Promise<ProviderPaymentListResult> {
    if (!this.apiKey) {
      return this.notConfiguredResult();
    }

    const limit = 50;
    const MAX_PAGES = 100;
    let offset = 0;
    let pageCount = 0;
    let hasMore = true;
    let emptyPagesInRow = 0;
    const seenMap = new Map<string, ProviderPaymentRecord>();

    try {
      while (hasMore) {
        if (pageCount >= MAX_PAGES) {
          console.error(`[ASAAS STRICT LIST] Limite de ${MAX_PAGES} páginas atingido para subscription ${providerSubscriptionId}`);
          return {
            outcome: 'MALFORMED_RESPONSE',
            httpStatus: 500,
            errorMessage: `Limite de paginação excedido (${MAX_PAGES} páginas).`,
          };
        }

        const queryParams = new URLSearchParams({
          offset: String(offset),
          limit: String(limit),
        });

        const page = await withTimedFetch(
          `${this.apiUrl}/subscriptions/${providerSubscriptionId}/payments?${queryParams.toString()}`,
          {
            headers: {
              access_token: this.apiKey,
            },
          },
          async (response, readJsonSafe) => {
            if (response.status === 404) {
              return {
                exit: {
                  outcome: 'NOT_FOUND' as const,
                  httpStatus: 404,
                  errorMessage: `Assinatura ${providerSubscriptionId} não encontrada ao listar cobranças (404).`,
                },
              };
            }

            if (response.status === 401 || response.status === 403) {
              return {
                exit: {
                  outcome: 'AUTH_ERROR' as const,
                  httpStatus: response.status,
                  errorMessage: `Falha de autenticação/autorização ao listar cobranças no Asaas (HTTP ${response.status}).`,
                },
              };
            }

            if (response.status >= 500) {
              return {
                exit: {
                  outcome: 'TRANSIENT_ERROR' as const,
                  httpStatus: response.status,
                  errorMessage: `Erro temporário no servidor do gateway Asaas (HTTP ${response.status}).`,
                },
              };
            }

            if (!response.ok) {
              return {
                exit: {
                  outcome: 'TRANSIENT_ERROR' as const,
                  httpStatus: response.status,
                  errorMessage: `Resposta de erro do gateway Asaas ao listar cobranças (HTTP ${response.status}).`,
                },
              };
            }

            const data = (await readJsonSafe(null)) as any;
            return { data };
          }
        );
        if (page.exit) return page.exit;
        const data = page.data;
        if (!data || typeof data !== 'object' || !Array.isArray(data.data)) {
          return {
            outcome: 'MALFORMED_RESPONSE',
            httpStatus: 200,
            errorMessage: 'Gateway Asaas retornou payload malformado para listagem de cobranças.',
          };
        }

        const items = data.data;
        if (items.length === 0) {
          emptyPagesInRow++;
          if (emptyPagesInRow > 2 && data.hasMore) {
            return {
              outcome: 'MALFORMED_RESPONSE',
              httpStatus: 200,
              errorMessage: 'Anomalia na paginação do Asaas: páginas vazias consecutivas com hasMore=true.',
            };
          }
        } else {
          emptyPagesInRow = 0;
        }

        for (const item of items) {
          if (!item || typeof item !== 'object' || !item.id || typeof item.id !== 'string') {
            return {
              outcome: 'MALFORMED_RESPONSE',
              httpStatus: 200,
              errorMessage: 'Cobrança do Asaas com payload malformado (ID ausente ou inválido).',
            };
          }

          const rawStatus = typeof item.status === 'string' ? item.status.trim() : '';
          if (!rawStatus) {
            return {
              outcome: 'MALFORMED_RESPONSE',
              httpStatus: 200,
              errorMessage: `Cobrança ${item.id} do Asaas sem status válido.`,
            };
          }

          const amountCents = providerBrlDecimalToCents(item.value);
          const paymentRecord: ProviderPaymentRecord = {
            id: item.id.trim(),
            subscriptionId: item.subscription || providerSubscriptionId,
            customerId: item.customer,
            status: rawStatus,
            dueDate: item.dueDate,
            ...(item.originalDueDate ? { originalDueDate: item.originalDueDate } : {}),
            amountCents,
            billingType: item.billingType,
            externalReference: item.externalReference,
            ...(item.invoiceUrl ? { invoiceUrl: item.invoiceUrl } : {}),
            ...(item.paymentDate ? { paymentDate: item.paymentDate } : {}),
            ...(item.clientPaymentDate ? { clientPaymentDate: item.clientPaymentDate } : {}),
          };

          if (seenMap.has(paymentRecord.id)) {
            const prev = seenMap.get(paymentRecord.id)!;
            if (prev.status !== paymentRecord.status) {
              console.error(`[ASAAS STRICT LIST] Conflito de estado detectado na paginação para cobrança ${paymentRecord.id}: ${prev.status} vs ${paymentRecord.status}`);
              return {
                outcome: 'MALFORMED_RESPONSE',
                httpStatus: 200,
                errorMessage: `Conflito de estado detectado para a cobrança ${paymentRecord.id}: ${prev.status} vs ${paymentRecord.status}`,
              };
            }
          } else {
            seenMap.set(paymentRecord.id, paymentRecord);
          }
        }

        hasMore = Boolean(data.hasMore && items.length > 0);
        offset += limit;
        pageCount++;
      }

      return {
        outcome: 'SUCCESS',
        payments: Array.from(seenMap.values()),
        httpStatus: 200,
      };
    } catch (err: any) {
      return {
        outcome: 'TRANSIENT_ERROR',
        errorMessage: `Falha de comunicação/timeout ao listar cobranças da assinatura Asaas: ${err.message}`,
      };
    }
  }

  /**
   * Remove individualmente uma cobrança PENDING no Asaas (DELETE /v3/payments/{id}).
   * Não utilizar para cobranças CONFIRMED/RECEIVED/OVERDUE.
   */
  async removePayment(providerPaymentId: string): Promise<{ success: boolean }> {
    if (!this.apiKey) {
      throw this.notConfigured();
    }

    try {
      return await withTimedFetch(
        `${this.apiUrl}/payments/${providerPaymentId}`,
        {
          method: 'DELETE',
          headers: {
            access_token: this.apiKey,
          },
        },
        async (response, readJsonSafe) => {
          if (!response.ok && response.status !== 404) {
            const errBody = (await readJsonSafe({})) as any;
            const message = errBody?.errors?.[0]?.description || `Erro ao remover cobrança no Asaas (HTTP ${response.status})`;
            throw new AppError(response.status >= 500 ? 500 : 400, message);
          }

          return { success: true };
        }
      );
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, `Falha de comunicação ao remover cobrança Asaas: ${err.message}`);
    }
  }

  /**
   * Consulta uma cobrança individual no Asaas para verificação de status e race condition.
   */
  async getPayment(providerPaymentId: string): Promise<ProviderPaymentRecord | null> {
    if (!this.apiKey) {
      throw this.notConfigured();
    }

    try {
      return await withTimedFetch(
        `${this.apiUrl}/payments/${providerPaymentId}`,
        {
          headers: {
            access_token: this.apiKey,
          },
        },
        async (response, readJsonSafe) => {
          if (!response.ok) {
            if (response.status === 404) return null;
            throw new AppError(500, `Falha ao consultar cobrança Asaas (HTTP ${response.status})`);
          }

          const item = (await readJsonSafe()) as any;
          const amountCents = providerBrlDecimalToCents(item.value);

          return {
            id: item.id,
            subscriptionId: item.subscription,
            customerId: item.customer,
            status: item.status,
            dueDate: item.dueDate,
            ...(item.originalDueDate ? { originalDueDate: item.originalDueDate } : {}),
            amountCents,
            billingType: item.billingType,
            externalReference: item.externalReference,
            ...(item.invoiceUrl ? { invoiceUrl: item.invoiceUrl } : {}),
            ...(item.paymentDate ? { paymentDate: item.paymentDate } : {}),
            ...(item.clientPaymentDate ? { clientPaymentDate: item.clientPaymentDate } : {}),
          };
        }
      );
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, `Falha de comunicação ao consultar cobrança Asaas: ${err.message}`);
    }
  }

  /**
   * Consulta os dados da assinatura diretamente no Asaas para reconciliação
   */
  async getSubscription(providerSubscriptionId: string): Promise<{
    status: string;
    value?: number;
    cycle?: string;
    nextDueDate?: string;
  } | null> {
    if (!this.apiKey) {
      throw this.notConfigured();
    }

    try {
      return await withTimedFetch(
        `${this.apiUrl}/subscriptions/${providerSubscriptionId}`,
        {
          headers: {
            access_token: this.apiKey,
          },
        },
        async (response, readJsonSafe) => {
          if (!response.ok) {
            if (response.status === 404) return null;
            throw new AppError(500, `Falha ao consultar assinatura Asaas (HTTP ${response.status})`);
          }

          const data = (await readJsonSafe()) as any;
          return {
            status: data.status,
            value: data.value,
            cycle: data.cycle,
            nextDueDate: data.nextDueDate,
          };
        }
      );
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, `Falha de comunicação com gateway Asaas: ${err.message}`);
    }
  }

  /**
   * Consulta os dados da assinatura diretamente no Asaas com resultado estruturado estrito (Phase 3D.2).
   * Distingue explicitamente FOUND, NOT_FOUND (404), AUTH_ERROR (401/403), TRANSIENT_ERROR (timeout/5xx) e MALFORMED_RESPONSE.
   * Não converte 404 para sucesso nem para null opaco.
   */
  async getSubscriptionState(providerSubscriptionId: string): Promise<ProviderSubscriptionState> {
    if (!this.apiKey) {
      return this.notConfiguredResult();
    }

    try {
      return await withTimedFetch(
        `${this.apiUrl}/subscriptions/${providerSubscriptionId}`,
        {
          headers: {
            access_token: this.apiKey,
          },
        },
        async (response, readJsonSafe) => {
          if (response.status === 404) {
            return {
              outcome: 'NOT_FOUND' as const,
              httpStatus: 404,
              errorMessage: `Assinatura ${providerSubscriptionId} não encontrada no Asaas (404).`,
            };
          }

          if (response.status === 401 || response.status === 403) {
            return {
              outcome: 'AUTH_ERROR' as const,
              httpStatus: response.status,
              errorMessage: `Falha de autenticação/autorização no gateway Asaas (HTTP ${response.status}).`,
            };
          }

          if (response.status >= 500) {
            return {
              outcome: 'TRANSIENT_ERROR' as const,
              httpStatus: response.status,
              errorMessage: `Erro temporário no servidor do gateway Asaas (HTTP ${response.status}).`,
            };
          }

          if (!response.ok) {
            return {
              outcome: 'TRANSIENT_ERROR' as const,
              httpStatus: response.status,
              errorMessage: `Resposta de erro do gateway Asaas (HTTP ${response.status}).`,
            };
          }

          const data = (await readJsonSafe(null)) as any;
          if (!data || typeof data !== 'object' || typeof data.status !== 'string' || !data.status.trim()) {
            return {
              outcome: 'MALFORMED_RESPONSE' as const,
              httpStatus: 200,
              errorMessage: 'Gateway Asaas retornou payload malformado para consulta de assinatura.',
            };
          }

          const rawValue = data.value !== undefined ? data.value : undefined;
          const valueCents = rawValue !== undefined ? providerBrlDecimalToCents(rawValue) : undefined;

          return {
            outcome: 'FOUND' as const,
            status: data.status,
            rawSubscription: {
              status: data.status,
              value: data.value,
              valueCents,
              cycle: data.cycle,
              nextDueDate: data.nextDueDate,
              customer: data.customer,
            },
            httpStatus: 200,
          };
        }
      );
    } catch (err: any) {
      return {
        outcome: 'TRANSIENT_ERROR',
        errorMessage: `Falha de comunicação/timeout ao consultar assinatura Asaas: ${err.message}`,
      };
    }
  }

  /**
   * Valida o token de segurança no cabeçalho do webhook do Asaas usando comparação segura em tempo constante.
   * Regra estritamente fail-closed em todos os ambientes (development, production e test).
   */
  validateWebhookRequest(headers: Record<string, any>, _rawBody?: any): boolean {
    if (!this.webhookToken) {
      return false;
    }

    const headerKeys = Object.keys(headers || {});
    const tokenHeaderKey = headerKeys.find(
      (k) => k.toLowerCase() === 'asaas-access-token' || k.toLowerCase() === 'asaas_access_token'
    );
    const receivedToken = tokenHeaderKey ? headers[tokenHeaderKey] : (headers['asaas-access-token'] ?? headers['asaas_access_token']);

    if (!receivedToken || typeof receivedToken !== 'string') {
      console.warn('[ASAAS WEBHOOK AUTH] Cabeçalho de token de webhook ausente ou inválido.', {
        headerKeys: headerKeys.filter((k) => !k.toLowerCase().includes('secret')),
      });
      return false;
    }

    const cleanReceived = receivedToken.trim();
    const cleanExpected = this.webhookToken.trim();

    if (cleanReceived.length !== cleanExpected.length) {
      console.warn('[ASAAS WEBHOOK AUTH] Divergência no comprimento do token.', {
        receivedLength: cleanReceived.length,
        expectedLength: cleanExpected.length,
      });
      return false;
    }

    const receivedBuf = Buffer.from(cleanReceived);
    const expectedBuf = Buffer.from(cleanExpected);

    return crypto.timingSafeEqual(receivedBuf, expectedBuf);
  }


  /**
   * Transforma o evento bruto do Asaas em um ParsedWebhookEvent tipado.
   * Exige estritamente a presença de `body.id` e `body.event` como strings não-vazias.
   */
  parseWebhookEvent(body: any): ParsedWebhookEvent | null {
    if (!body || typeof body !== 'object') {
      return null;
    }

    const providerEventId = typeof body.id === 'string' ? body.id.trim() : '';
    const rawEvent = typeof body.event === 'string' ? body.event.trim() : '';

    if (!providerEventId || !rawEvent) {
      return null;
    }

    const payment = body.payment && typeof body.payment === 'object' ? body.payment : {};
    const subscription = body.subscription && typeof body.subscription === 'object' ? body.subscription : {};
    const checkout = body.checkout && typeof body.checkout === 'object' ? body.checkout : {};

    const providerCheckoutId =
      (typeof checkout.id === 'string' && checkout.id.trim() ? checkout.id.trim() : undefined) ||
      (typeof subscription.checkoutSession === 'string' && subscription.checkoutSession.trim() ? subscription.checkoutSession.trim() : undefined) ||
      (typeof payment.checkoutSession === 'string' && payment.checkoutSession.trim() ? payment.checkoutSession.trim() : undefined) ||
      (typeof body.checkoutSession === 'string' && body.checkoutSession.trim() ? body.checkoutSession.trim() : undefined) ||
      (typeof body.checkoutId === 'string' && body.checkoutId.trim() ? body.checkoutId.trim() : undefined);

    const providerPaymentId = typeof payment.id === 'string' && payment.id.trim() ? payment.id.trim() : undefined;

    const providerSubscriptionId =
      (typeof payment.subscription === 'string' && payment.subscription.trim() ? payment.subscription.trim() : undefined) ||
      (typeof subscription.id === 'string' && subscription.id.trim() ? subscription.id.trim() : undefined) ||
      (typeof body.subscriptionId === 'string' && body.subscriptionId.trim() ? body.subscriptionId.trim() : undefined);

    const providerCustomerId =
      (typeof payment.customer === 'string' && payment.customer.trim() ? payment.customer.trim() : undefined) ||
      (typeof subscription.customer === 'string' && subscription.customer.trim() ? subscription.customer.trim() : undefined) ||
      (typeof checkout.customer === 'string' && checkout.customer.trim() ? checkout.customer.trim() : undefined) ||
      (typeof body.customerId === 'string' && body.customerId.trim() ? body.customerId.trim() : undefined);

    const externalReference =
      (typeof checkout.externalReference === 'string' && checkout.externalReference.trim() ? checkout.externalReference.trim() : undefined) ||
      (typeof subscription.externalReference === 'string' && subscription.externalReference.trim() ? subscription.externalReference.trim() : undefined) ||
      (typeof payment.externalReference === 'string' && payment.externalReference.trim() ? payment.externalReference.trim() : undefined) ||
      (typeof body.externalReference === 'string' && body.externalReference.trim() ? body.externalReference.trim() : undefined);

    let eventType: NormalizedWebhookEventType = 'unknown';

    switch (rawEvent) {
      case 'CHECKOUT_CREATED':
        eventType = 'checkout_created';
        break;
      case 'CHECKOUT_PAID':
        eventType = 'checkout_paid';
        break;
      case 'CHECKOUT_CANCELED':
        eventType = 'checkout_canceled';
        break;
      case 'CHECKOUT_EXPIRED':
        eventType = 'checkout_expired';
        break;
      case 'SUBSCRIPTION_CREATED':
        eventType = 'subscription_created';
        break;
      case 'SUBSCRIPTION_UPDATED':
        eventType = 'subscription_updated';
        break;
      case 'SUBSCRIPTION_INACTIVATED':
        eventType = 'subscription_inactivated';
        break;
      case 'SUBSCRIPTION_DELETED':
        eventType = 'subscription_canceled';
        break;
      case 'PAYMENT_CONFIRMED':
      case 'PAYMENT_RECEIVED':
        eventType = 'payment_confirmed';
        break;
      case 'PAYMENT_OVERDUE':
        eventType = 'payment_overdue';
        break;
      case 'PAYMENT_DELETED':
      case 'PAYMENT_REFUNDED':
        eventType = 'payment_deleted';
        break;
      default:
        eventType = 'unknown';
    }

    const rawValue = payment.value !== undefined ? payment.value : subscription.value !== undefined ? subscription.value : undefined;
    const amountCents = rawValue !== undefined ? providerBrlDecimalToCents(rawValue) : undefined;

    let subscriptionCycle: BillingInterval | undefined;
    if (subscription.cycle === 'YEARLY') {
      subscriptionCycle = 'annual';
    } else if (subscription.cycle === 'MONTHLY') {
      subscriptionCycle = 'monthly';
    }

    const subRawValue = subscription.value !== undefined ? subscription.value : undefined;
    const subscriptionValueCents = subRawValue !== undefined ? providerBrlDecimalToCents(subRawValue) : undefined;
    const subscriptionNextDueDate = typeof subscription.nextDueDate === 'string' && subscription.nextDueDate.trim() ? subscription.nextDueDate.trim() : undefined;

    const confirmedDate =
      (typeof payment.confirmedDate === 'string' && payment.confirmedDate.trim() ? payment.confirmedDate.trim() : undefined) ||
      (typeof payment.paymentDate === 'string' && payment.paymentDate.trim() ? payment.paymentDate.trim() : undefined) ||
      (typeof payment.clientPaymentDate === 'string' && payment.clientPaymentDate.trim() ? payment.clientPaymentDate.trim() : undefined);

    const paymentDate =
      (typeof payment.paymentDate === 'string' && payment.paymentDate.trim() ? payment.paymentDate.trim() : undefined) ||
      (typeof payment.confirmedDate === 'string' && payment.confirmedDate.trim() ? payment.confirmedDate.trim() : undefined) ||
      (typeof payment.clientPaymentDate === 'string' && payment.clientPaymentDate.trim() ? payment.clientPaymentDate.trim() : undefined);

    return {
      providerEventId,
      eventType,
      rawEventType: rawEvent,
      providerCheckoutId,
      providerSubscriptionId,
      providerCustomerId,
      providerPaymentId,
      externalReference,
      amountCents,
      currency: 'BRL',
      paymentMethod: payment.billingType || subscription.billingType,
      dueDate: payment.dueDate || subscription.nextDueDate,
      ...(payment.originalDueDate ? { originalDueDate: payment.originalDueDate } : {}),
      paymentDate,
      confirmedDate,
      invoiceUrl: payment.invoiceUrl,
      status: payment.status || subscription.status || checkout.status,
      subscriptionCycle,
      subscriptionValueCents,
      subscriptionNextDueDate,
    };
  }
}
