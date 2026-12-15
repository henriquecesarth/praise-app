const SANDBOX_HOSTS = new Set(['sandbox.asaas.com', 'api-sandbox.asaas.com']);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

/**
 * GAP-013: only the published production environment (VERCEL_ENV=production) may talk to an address
 * other than the Asaas Sandbox or a local fake. It is an allow list, so an unknown host is refused too.
 */
export function isAsaasApiUrlAllowed(apiUrl: string, vercelEnv: string | undefined): boolean {
  if (vercelEnv === 'production') return true;
  try {
    const { protocol, hostname } = new URL(apiUrl);
    if (LOCAL_HOSTS.has(hostname)) return protocol === 'http:' || protocol === 'https:';
    return protocol === 'https:' && SANDBOX_HOSTS.has(hostname);
  } catch {
    return false;
  }
}
