import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  NOTIFICATION_RETENTION_MS,
  classifyNotification,
  formatBackfillReport,
  parseBackfillArgs,
  runBackfill,
  type BackfillStore,
  type ExpiryUpdate,
  type NotificationSnapshot,
} from './backfill-notification-expires-at.core';

const NOW = new Date('2026-12-16T12:00:00.000Z');
const DAY = 24 * 60 * 60_000;

function doc(id: string, created_at: unknown, has_expires_at = false): NotificationSnapshot {
  return { id, created_at, has_expires_at };
}

/** Banco em memória: ordena por id, entrega páginas e grava no mesmo objeto. */
function memoryStore(docs: NotificationSnapshot[], changedBeforeWrite: string[] = []) {
  const items = [...docs].sort((a, b) => (a.id < b.id ? -1 : 1));
  const written: ExpiryUpdate[] = [];
  const store: BackfillStore = {
    async listPage(afterId, limit) {
      return items.filter((item) => afterId === null || item.id > afterId).slice(0, limit);
    },
    async applyUpdates(updates) {
      let conflicts = 0;
      for (const update of updates) {
        if (changedBeforeWrite.includes(update.id)) { conflicts += 1; continue; }
        written.push(update);
        const target = items.find((item) => item.id === update.id)!;
        target.has_expires_at = true;
      }
      return { written: updates.length - conflicts, conflicts };
    },
  };
  return { store, written, items };
}

describe('backfill de expires_at: classificação', () => {
  it('criação + 90 dias, como o repositório de notificações', () => {
    const result = classifyNotification(doc('a', '2026-11-01T10:00:00.000Z'), NOW);
    expect(result).toMatchObject({ kind: 'set', expiredNow: false });
    if (result.kind !== 'set') throw new Error('esperava set');
    expect(result.expiresAt.toISOString()).toBe('2027-01-30T10:00:00.000Z');
    expect(NOTIFICATION_RETENTION_MS).toBe(90 * DAY);
  });

  it('o prazo é o mesmo de RETENTION_MS em NotificationRepository', () => {
    const source = readFileSync(join(__dirname, '../repositories/NotificationRepository.ts'), 'utf8');
    expect(source).toMatch(/const RETENTION_MS = 90 \* 24 \* 60 \* 60_000;/);
  });

  it('marca como vencido o que já passou de 90 dias', () => {
    const old = new Date(NOW.getTime() - 91 * DAY).toISOString();
    expect(classifyNotification(doc('a', old), NOW)).toMatchObject({ kind: 'set', expiredNow: true });
    const exact = new Date(NOW.getTime() - 90 * DAY).toISOString();
    expect(classifyNotification(doc('a', exact), NOW)).toMatchObject({ kind: 'set', expiredNow: true });
  });

  it('nunca mexe em quem já tem expires_at', () => {
    expect(classifyNotification(doc('a', '2026-01-01T00:00:00.000Z', true), NOW)).toEqual({ kind: 'has_expiry' });
    expect(classifyNotification(doc('a', 'lixo', true), NOW)).toEqual({ kind: 'has_expiry' });
  });

  it('pula created_at ausente, de outro tipo ou ilegível', () => {
    for (const value of [
      undefined, null, 123, {}, '', 'ontem', '2026-13-45T99:99:00Z', '2026-11-01', '2026-02-31T10:00:00Z',
      // sem Z nem deslocamento, o prazo dependeria do fuso da máquina
      '2026-11-01T10:00:00', '2026-11-01T10:00',
    ]) {
      expect(classifyNotification(doc('a', value), NOW)).toEqual({ kind: 'invalid_created_at' });
    }
  });
});

describe('backfill de expires_at: execução', () => {
  const sample = () => [
    doc('n1', new Date(NOW.getTime() - 200 * DAY).toISOString()),
    doc('n2', new Date(NOW.getTime() - 10 * DAY).toISOString()),
    doc('n3', '2026-12-01T00:00:00.000Z', true),
    doc('n4', null),
    doc('n5', new Date(NOW.getTime() - 1 * DAY).toISOString()),
  ];

  it('dry-run conta tudo e não grava nada', async () => {
    const { store, written } = memoryStore(sample());
    const report = await runBackfill(store, { apply: false, now: NOW, pageSize: 2 });
    expect(written).toEqual([]);
    expect(report).toMatchObject({
      mode: 'dry-run', read: 5, alreadyHaveExpiry: 1, toSet: 3, expiredNow: 1, invalidCreatedAt: 1,
      invalidIds: ['n4'], written: 0, conflicts: 0, pages: 3,
    });
    expect(report.oldestCreatedAt).toBe(new Date(NOW.getTime() - 200 * DAY).toISOString());
    expect(report.newestCreatedAt).toBe(new Date(NOW.getTime() - 1 * DAY).toISOString());
  });

  it('apply grava só onde falta e é idempotente', async () => {
    const { store, written } = memoryStore(sample());
    const first = await runBackfill(store, { apply: true, now: NOW, pageSize: 2, maxExpired: 1 });
    expect(first).toMatchObject({ mode: 'apply', toSet: 3, written: 3, conflicts: 0 });
    expect(written.map((u) => u.id)).toEqual(['n1', 'n2', 'n5']);

    const second = await runBackfill(store, { apply: true, now: NOW, pageSize: 2 });
    expect(second).toMatchObject({ toSet: 0, written: 0, alreadyHaveExpiry: 4, invalidCreatedAt: 1 });
    expect(written).toHaveLength(3);
  });

  it('recusa gravar, sem escrever nada, se houver vencidos além do limite aceito', async () => {
    const { store, written } = memoryStore(sample());
    await expect(runBackfill(store, { apply: true, now: NOW })).rejects.toThrow(/1 documento\(s\) já vencido\(s\).*limite 0/);
    await expect(runBackfill(store, { apply: true, now: NOW, maxExpired: 0 })).rejects.toThrow(/Abortado/);
    expect(written).toEqual([]);
    const accepted = await runBackfill(store, { apply: true, now: NOW, maxExpired: 1 });
    expect(accepted.written).toBe(3);
  });

  it('sem vencidos, apply grava sem precisar de limite', async () => {
    const recent = [doc('r1', new Date(NOW.getTime() - 5 * DAY).toISOString())];
    const { store, written } = memoryStore(recent);
    expect(await runBackfill(store, { apply: true, now: NOW })).toMatchObject({ written: 1, expiredNow: 0 });
    expect(written).toHaveLength(1);
  });

  it('o limite de vencidos não atrapalha o dry-run e precisa ser inteiro não negativo', async () => {
    const { store } = memoryStore(sample());
    expect((await runBackfill(store, { apply: false, now: NOW })).expiredNow).toBe(1);
    await expect(runBackfill(store, { apply: true, now: NOW, maxExpired: -1 })).rejects.toThrow(/maxExpired/);
    await expect(runBackfill(store, { apply: true, now: NOW, maxExpired: 1.5 })).rejects.toThrow(/maxExpired/);
  });

  it('um documento que mudou entre a leitura e a escrita é pulado, não sobrescrito', async () => {
    const { store, written } = memoryStore(sample(), ['n2']);
    const report = await runBackfill(store, { apply: true, now: NOW, maxExpired: 1 });
    expect(report).toMatchObject({ written: 2, conflicts: 1 });
    expect(written.map((u) => u.id)).toEqual(['n1', 'n5']);
  });

  it('página cheia exata não repete nem pula documentos', async () => {
    const docs = Array.from({ length: 4 }, (_, i) => doc(`p${i}`, new Date(NOW.getTime() - (i + 1) * DAY).toISOString()));
    const report = await runBackfill(memoryStore(docs).store, { apply: false, now: NOW, pageSize: 2 });
    expect(report).toMatchObject({ read: 4, toSet: 4, pages: 2 });
  });

  it('lista no máximo 50 ids inválidos, sem mais nada do documento', async () => {
    const docs = Array.from({ length: 70 }, (_, i) => doc(`x${String(i).padStart(3, '0')}`, undefined));
    const report = await runBackfill(memoryStore(docs).store, { apply: false, now: NOW });
    expect(report.invalidCreatedAt).toBe(70);
    expect(report.invalidIds).toHaveLength(50);
  });

  it('coleção vazia', async () => {
    const report = await runBackfill(memoryStore([]).store, { apply: true, now: NOW });
    expect(report).toMatchObject({ read: 0, toSet: 0, pages: 0, oldestCreatedAt: null });
  });

  it('aborta se a paginação não avançar', async () => {
    const stuck: BackfillStore = {
      async listPage() { return [doc('a', '2026-12-01T00:00:00.000Z', true), doc('b', '2026-12-01T00:00:00.000Z', true)]; },
      async applyUpdates() { return { written: 0, conflicts: 0 }; },
    };
    await expect(runBackfill(stuck, { apply: false, now: NOW, pageSize: 2 })).rejects.toThrow(/não avançou/);
  });

  it('recusa tamanho de página inválido', async () => {
    await expect(runBackfill(memoryStore([]).store, { apply: false, now: NOW, pageSize: 0 })).rejects.toThrow(/pageSize/);
    await expect(runBackfill(memoryStore([]).store, { apply: false, now: NOW, pageSize: 501 })).rejects.toThrow(/pageSize/);
  });

  it('o relatório impresso nomeia o modo e não traz conteúdo de notificação', async () => {
    const report = await runBackfill(memoryStore(sample()).store, { apply: false, now: NOW });
    const text = formatBackfillReport(report);
    expect(text).toContain('dry-run (nada foi gravado)');
    expect(text).toContain('ids: n4');
  });
});

describe('backfill de expires_at: argumentos', () => {
  it('sem --apply é dry-run', () => {
    expect(parseBackfillArgs([])).toEqual({ apply: false, allowProduction: false, maxExpired: 0 });
    expect(parseBackfillArgs(['--allow-production'])).toEqual({ apply: false, allowProduction: true, maxExpired: 0 });
    expect(parseBackfillArgs(['--allow-production', '--apply'])).toEqual({ apply: true, allowProduction: true, maxExpired: 0 });
  });

  it('aceita --max-expired=<n> e recusa o resto', () => {
    expect(parseBackfillArgs(['--apply', '--max-expired=12'])).toEqual({ apply: true, allowProduction: false, maxExpired: 12 });
    for (const bad of ['--max-expired', '--max-expired=', '--max-expired=-1', '--max-expired=1.5', '--max-expired=abc', '--force', 'abc']) {
      expect(() => parseBackfillArgs([bad])).toThrow(/Uso/);
    }
  });
});
