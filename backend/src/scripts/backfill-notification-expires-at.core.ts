/**
 * Backfill de `expires_at` em `user_notifications` antigos (criação + 90 dias).
 *
 * O TTL do Firestore só apaga documentos que tenham `expires_at`; as notificações criadas antes da retenção
 * não têm o campo e nunca expirariam. Esta lógica é pura (sem Firebase): o acesso ao banco entra por `BackfillStore`.
 */

/** Mesmo prazo de `RETENTION_MS` em `NotificationRepository` (um teste confere os dois). */
export const NOTIFICATION_RETENTION_MS = 90 * 24 * 60 * 60_000;
export const DEFAULT_PAGE_SIZE = 400;
const MAX_LISTED_INVALID_IDS = 50;

export interface NotificationSnapshot {
  id: string;
  /** Valor gravado em `created_at` (o repositório grava texto ISO). */
  created_at: unknown;
  has_expires_at: boolean;
}

export interface ExpiryUpdate {
  id: string;
  expiresAt: Date;
}

export interface BackfillStore {
  /** Página ordenada pelo id do documento, depois de `afterId` (null = do começo). */
  listPage(afterId: string | null, limit: number): Promise<NotificationSnapshot[]>;
  /** Grava só onde o documento não mudou desde a leitura; devolve quantos foram gravados e quantos mudaram no meio. */
  applyUpdates(updates: ExpiryUpdate[]): Promise<{ written: number; conflicts: number }>;
}

export type Classification =
  | { kind: 'has_expiry' }
  | { kind: 'invalid_created_at' }
  | { kind: 'set'; expiresAt: Date; createdAt: Date; expiredNow: boolean };

/** Só instantes com `Z` ou deslocamento explícito: sem eles o motor JS usaria o fuso da máquina e deslocaria o prazo. */
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/** O motor JS aceita "02-31" e rola para março; um dia inexistente é dado corrompido, não uma data a corrigir. */
function isRealCalendarDay(text: string): boolean {
  const year = Number(text.slice(0, 4));
  const month = Number(text.slice(5, 7));
  const day = Number(text.slice(8, 10));
  const check = new Date(Date.UTC(year, month - 1, day));
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day;
}

export function classifyNotification(doc: NotificationSnapshot, now: Date): Classification {
  if (doc.has_expires_at) return { kind: 'has_expiry' };
  if (typeof doc.created_at !== 'string' || !ISO_DATE_TIME.test(doc.created_at)) return { kind: 'invalid_created_at' };
  const created = new Date(doc.created_at);
  if (Number.isNaN(created.getTime()) || !isRealCalendarDay(doc.created_at)) return { kind: 'invalid_created_at' };
  const expiresAt = new Date(created.getTime() + NOTIFICATION_RETENTION_MS);
  return { kind: 'set', expiresAt, createdAt: created, expiredNow: expiresAt.getTime() <= now.getTime() };
}

export interface BackfillReport {
  mode: 'dry-run' | 'apply';
  read: number;
  alreadyHaveExpiry: number;
  toSet: number;
  /** Dos que receberão `expires_at`, quantos já passaram do prazo: o TTL os apaga logo depois. */
  expiredNow: number;
  invalidCreatedAt: number;
  invalidIds: string[];
  oldestCreatedAt: string | null;
  newestCreatedAt: string | null;
  written: number;
  conflicts: number;
  pages: number;
}

export interface BackfillOptions {
  apply: boolean;
  now: Date;
  pageSize?: number;
  /**
   * Só vale com `apply`. Quantos documentos já vencidos (que o TTL apagará logo depois, sem volta) a execução aceita.
   * Padrão 0: se houver algum, a gravação é recusada antes de escrever e o responsável decide com o número em mãos.
   */
  maxExpired?: number;
}

export async function runBackfill(store: BackfillStore, options: BackfillOptions): Promise<BackfillReport> {
  const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE;
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 500) throw new Error('pageSize deve ficar entre 1 e 500.');
  if (options.apply) {
    const maxExpired = options.maxExpired ?? 0;
    if (!Number.isInteger(maxExpired) || maxExpired < 0) throw new Error('maxExpired deve ser um inteiro a partir de 0.');
    // Passada só de leitura antes de gravar: o apagamento pelo TTL não tem volta.
    const preview = await runBackfill(store, { apply: false, now: options.now, pageSize });
    if (preview.expiredNow > maxExpired) {
      throw new Error(
        `Abortado: ${preview.expiredNow} documento(s) já vencido(s) seriam apagados pelo TTL logo depois (limite ${maxExpired}). ` +
        'Confira o dry-run e repita com --max-expired=<n> se for intencional.'
      );
    }
  }
  const report: BackfillReport = {
    mode: options.apply ? 'apply' : 'dry-run',
    read: 0, alreadyHaveExpiry: 0, toSet: 0, expiredNow: 0, invalidCreatedAt: 0, invalidIds: [],
    oldestCreatedAt: null, newestCreatedAt: null, written: 0, conflicts: 0, pages: 0,
  };

  let afterId: string | null = null;
  for (;;) {
    const page = await store.listPage(afterId, pageSize);
    if (page.length === 0) break;
    const lastId = page[page.length - 1].id;
    if (afterId !== null && lastId <= afterId) throw new Error('A paginação não avançou; abortado para não repetir leituras.');
    report.pages += 1;

    const updates: ExpiryUpdate[] = [];
    for (const doc of page) {
      report.read += 1;
      const result = classifyNotification(doc, options.now);
      if (result.kind === 'has_expiry') {
        report.alreadyHaveExpiry += 1;
      } else if (result.kind === 'invalid_created_at') {
        report.invalidCreatedAt += 1;
        if (report.invalidIds.length < MAX_LISTED_INVALID_IDS) report.invalidIds.push(doc.id);
      } else {
        report.toSet += 1;
        if (result.expiredNow) report.expiredNow += 1;
        const iso = result.createdAt.toISOString();
        if (report.oldestCreatedAt === null || iso < report.oldestCreatedAt) report.oldestCreatedAt = iso;
        if (report.newestCreatedAt === null || iso > report.newestCreatedAt) report.newestCreatedAt = iso;
        updates.push({ id: doc.id, expiresAt: result.expiresAt });
      }
    }

    if (options.apply && updates.length > 0) {
      const outcome = await store.applyUpdates(updates);
      report.written += outcome.written;
      report.conflicts += outcome.conflicts;
    }
    if (page.length < pageSize) break;
    afterId = lastId;
  }
  return report;
}

export interface BackfillArgs {
  apply: boolean;
  allowProduction: boolean;
  maxExpired: number;
}

const USAGE = 'Uso: npx tsx scripts/backfill-notification-expires-at.ts [--apply] [--max-expired=<n>] [--allow-production]';

/** Sem `--apply` nada é gravado. Qualquer outro argumento é recusado. */
export function parseBackfillArgs(argv: string[]): BackfillArgs {
  let maxExpired = 0;
  for (const arg of argv) {
    if (arg === '--apply' || arg === '--allow-production') continue;
    const match = /^--max-expired=(\d{1,9})$/.exec(arg);
    if (!match) throw new Error(USAGE);
    maxExpired = Number(match[1]);
  }
  return { apply: argv.includes('--apply'), allowProduction: argv.includes('--allow-production'), maxExpired };
}

export function formatBackfillReport(report: BackfillReport): string {
  const lines = [
    `Modo: ${report.mode === 'apply' ? 'GRAVAÇÃO' : 'dry-run (nada foi gravado)'}`,
    `Documentos lidos: ${report.read} em ${report.pages} página(s)`,
    `Já têm expires_at: ${report.alreadyHaveExpiry}`,
    `Receberiam expires_at: ${report.toSet}`,
    `  dos quais já vencidos (o TTL os apaga logo depois): ${report.expiredNow}`,
    `  created_at mais antigo / mais novo: ${report.oldestCreatedAt ?? '-'} / ${report.newestCreatedAt ?? '-'}`,
    `created_at ausente ou inválido (pulados): ${report.invalidCreatedAt}`,
  ];
  if (report.invalidIds.length > 0) lines.push(`  ids: ${report.invalidIds.join(', ')}`);
  if (report.mode === 'apply') lines.push(`Gravados: ${report.written} | alterados no meio (pulados): ${report.conflicts}`);
  return lines.join('\n');
}
