/**
 * Script operacional: grava `expires_at` (criação + 90 dias) nos `user_notifications` que ainda não o têm,
 * para que o TTL do Firestore os apague no prazo prometido na Política de Privacidade.
 *
 *   npx tsx scripts/backfill-notification-expires-at.ts [--apply] [--max-expired=<n>] [--allow-production]
 *
 * Sem `--apply` é dry-run: lê, conta e imprime o relatório; nada é gravado.
 * Com `--apply`, se houver documentos já vencidos (o TTL os apagaria logo depois, sem volta), a gravação é
 * recusada antes de escrever, a menos que `--max-expired=<n>` aceite aquele número.
 * Trava de ambiente (mesma do grant-complimentary): só "louvaio-staging", a menos que --allow-production;
 * aborta com emulador ativo e se o projeto realmente inicializado não for o projeto verificado.
 * GRANT_DRY_RUN=1 também impede a escrita, mesmo com --apply.
 * Lê apenas `created_at` e `expires_at` (nunca o conteúdo da notificação); o relatório não traz dados pessoais.
 * Seguro para repetir: só grava onde falta o campo e só se o documento não mudou desde a leitura.
 */
import dotenv from 'dotenv';
import { isGrantDryRun, resolveGrantTarget } from '../src/scripts/grant-complimentary.helpers';
import {
  formatBackfillReport, parseBackfillArgs, runBackfill,
  type BackfillStore, type ExpiryUpdate, type NotificationSnapshot,
} from '../src/scripts/backfill-notification-expires-at.core';

// A trava precisa enxergar o mesmo ambiente do runtime (que carrega o .env); variáveis do shell têm precedência.
dotenv.config();

async function main() {
  const args = parseBackfillArgs(process.argv.slice(2));
  const target = resolveGrantTarget(process.env, args.allowProduction);
  const dryRun = !args.apply || isGrantDryRun(process.env);
  console.log(`Projeto Firebase alvo: ${target.projectId}${target.isStaging ? '' : ' (NÃO é staging; --allow-production)'}`);
  console.log(dryRun ? 'Modo: dry-run (nada será gravado).' : 'Modo: GRAVAÇÃO.');

  const { db } = await import('../src/lib/firebase');
  const { getApps } = await import('firebase-admin/app');
  const { FieldPath, Timestamp } = await import('firebase-admin/firestore');

  // O projeto verificado acima vem do ambiente; o banco usado vem da inicialização. Têm de ser o mesmo.
  const initializedProject = getApps()[0]?.options.projectId;
  if (initializedProject !== target.projectId) {
    throw new Error(`Abortado: o Firebase inicializado (${initializedProject ?? 'desconhecido'}) não é o projeto verificado (${target.projectId}).`);
  }

  const collection = db.collection('user_notifications');
  const updateTimes = new Map<string, FirebaseFirestore.Timestamp>();

  const store: BackfillStore = {
    async listPage(afterId, limit): Promise<NotificationSnapshot[]> {
      let query = collection.orderBy(FieldPath.documentId()).select('created_at', 'expires_at').limit(limit);
      if (afterId !== null) query = query.startAfter(afterId);
      const snapshot = await query.get();
      updateTimes.clear();
      return snapshot.docs.map((document) => {
        updateTimes.set(document.id, document.updateTime);
        const data = document.data();
        return {
          id: document.id,
          created_at: data.created_at,
          has_expires_at: data.expires_at !== undefined && data.expires_at !== null,
        };
      });
    },
    async applyUpdates(updates: ExpiryUpdate[]) {
      let written = 0;
      let conflicts = 0;
      for (const update of updates) {
        const lastUpdateTime = updateTimes.get(update.id);
        if (!lastUpdateTime) { conflicts += 1; continue; }
        try {
          await collection.doc(update.id).update({ expires_at: Timestamp.fromDate(update.expiresAt) }, { lastUpdateTime });
          written += 1;
        } catch (err) {
          const code = (err as { code?: number | string }).code;
          // 9 / FAILED_PRECONDITION: o documento mudou desde a leitura. 5 / NOT_FOUND: foi apagado. Pular é o certo.
          if (code === 9 || code === 5 || code === 'failed-precondition' || code === 'not-found') conflicts += 1;
          else throw err;
        }
      }
      return { written, conflicts };
    },
  };

  const report = await runBackfill(store, { apply: !dryRun, now: new Date(), maxExpired: args.maxExpired });
  console.log(formatBackfillReport(report));
}

main().catch((err) => {
  console.error('Erro:', err instanceof Error ? err.message : err);
  process.exit(1);
});
