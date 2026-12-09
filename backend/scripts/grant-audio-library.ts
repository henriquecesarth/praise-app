/**
 * Script operacional: habilita (ou revoga) a biblioteca de áudio de UM ministério.
 *
 *   npx ts-node scripts/grant-audio-library.ts <ministryId> <grantedBy> <reason> [--revoke] [--allow-production]
 *
 * Operação mutante: grava `audio_library` no documento do ministério e um registro imutável em
 * `ministries/{id}/audio_library_audit` (quem, quando, motivo, ação), na mesma transação.
 * Trava de ambiente (mesma do grant-complimentary): só "louvaio-staging", a menos que --allow-production;
 * aborta com emulador ativo. GRANT_DRY_RUN=1 valida a trava e os argumentos e sai sem escrever.
 * A habilitação independe do plano da assinatura.
 */
import dotenv from 'dotenv';
import { isGrantDryRun, resolveGrantTarget } from '../src/scripts/grant-complimentary.helpers';
import { buildAudioLibraryGrant, parseAudioLibraryArgs } from '../src/scripts/grant-audio-library.core';

// A trava precisa enxergar o mesmo ambiente do runtime (que carrega o .env); variáveis do shell têm precedência.
dotenv.config();

async function main() {
  const request = parseAudioLibraryArgs(process.argv.slice(2));
  const target = resolveGrantTarget(process.env, request.allowProduction);
  console.log(`Projeto Firebase alvo: ${target.projectId}${target.isStaging ? '' : ' (NÃO é staging; --allow-production)'}`);
  console.log(`${request.revoke ? 'Revogando' : 'Habilitando'} a biblioteca de áudio do ministério "${request.ministryId}"`);
  console.log(`Por: ${request.grantedBy} | Motivo: ${request.reason}`);

  if (isGrantDryRun(process.env)) {
    console.log('GRANT_DRY_RUN ativo: trava validada, nada foi escrito.');
    return;
  }

  const { db } = await import('../src/lib/firebase');
  const grant = buildAudioLibraryGrant(request, new Date());
  const ministryRef = db.collection('ministries').doc(request.ministryId);
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ministryRef);
    if (!snapshot.exists) throw new Error(`Ministério "${request.ministryId}" não encontrado.`);
    transaction.update(ministryRef, { audio_library: grant });
    transaction.set(ministryRef.collection('audio_library_audit').doc(), {
      action: request.revoke ? 'revoke' : 'grant',
      ...grant,
      project_id: target.projectId,
    });
  });
  console.log(`✅ Biblioteca de áudio ${request.revoke ? 'revogada' : 'habilitada'}.`);
}

main().catch((err) => {
  console.error('Erro:', err instanceof Error ? err.message : err);
  process.exit(1);
});
