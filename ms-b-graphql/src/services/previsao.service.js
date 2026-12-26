import { prisma } from '../lib/prisma.js';
import { acompanhamentoRepository } from '../repositories/acompanhamento.repository.js';
import { malhaRepository } from '../repositories/malha.repository.js';
import { calcularEntregaPrevista, diferencaHoras } from '../domain/previsao.js';

// Recalcula a previsão do pacote e grava uma nova versão no histórico.
// Variações de menos de um minuto não geram versão, para o histórico não
// encher de ruído. Variações abaixo do limiar do remetente são gravadas mas
// não ficam marcadas como notificáveis (acimaDoLimiar = false).
export async function recalcularPrevisao(pacote, motivo, { db = prisma, agora = new Date(), reagendadaPara, referencia } = {}) {
  const rota = pacote.rotaId ? await malhaRepository.buscarRotaComTrechos(pacote.rotaId, db) : null;
  const observados = rota ? await malhaRepository.tempoObservadoPorTrecho(rota.id, db) : undefined;

  const entregaPrevista = calcularEntregaPrevista({
    pacote,
    trechos: rota?.trechos ?? [],
    observados,
    agora,
    reagendadaPara,
    referencia,
  });
  if (!entregaPrevista) return null;

  const vigente = await acompanhamentoRepository.previsaoVigente(pacote.id, db);
  const diferenca = diferencaHoras(entregaPrevista, vigente?.entregaPrevista);
  if (vigente && Math.abs(diferenca) < 1 / 60) return vigente;

  // Um evento novo que empurra a previsão para frente significa que algum
  // trecho demorou mais do que o esperado.
  const motivoFinal = motivo === 'novo_evento' && diferenca > 1 ? 'atraso_trecho' : motivo;

  const remetente = await db.remetente.findUnique({
    where: { id: pacote.remetenteId },
    select: { limiarNotificacaoHoras: true },
  });

  return acompanhamentoRepository.criarPrevisao(
    {
      pacoteId: pacote.id,
      entregaPrevista,
      calculadaEm: agora,
      motivo: motivoFinal,
      entregaPrevistaAnterior: vigente?.entregaPrevista ?? null,
      diferencaHorasVersaoAnterior: diferenca,
      acimaDoLimiar: diferenca != null && Math.abs(diferenca) >= (remetente?.limiarNotificacaoHoras ?? 6),
    },
    db,
  );
}
