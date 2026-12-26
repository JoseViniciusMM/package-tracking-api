import { naoEncontrado } from '../lib/erros.js';
import { malhaRepository } from '../repositories/malha.repository.js';
import { unidadeView } from './apresentacao.js';

const arred = (n) => (n == null ? null : Math.round(Number(n) * 100) / 100);

// O "realizado" vem dos agregados consolidados pelo worker, não dos eventos brutos.
export async function detalharRota(id) {
  const rota = await malhaRepository.buscarRotaComTrechos(id);
  if (!rota) throw naoEncontrado('Rota não encontrada');
  const observados = await malhaRepository.tempoObservadoPorTrecho(rota.id);

  const trechos = rota.trechos.map((t) => {
    const obs = observados.get(t.id);
    const realizado = obs
      ? {
          tempoMedioHoras: arred(obs.tempoMedioHoras),
          desvioPadraoHoras: arred(obs.desvioPadraoHoras),
          percentualNoPrazo: arred(obs.percentualNoPrazo),
          pacotesAnalisados: obs.pacotes,
          periodo: { de: obs.primeiroPeriodo?.toISOString().slice(0, 10), ate: obs.ultimoPeriodo?.toISOString().slice(0, 10) },
        }
      : null;
    return {
      id: t.id,
      ordem: t.ordem,
      origem: unidadeView(t.unidadeOrigem),
      destino: unidadeView(t.unidadeDestino),
      planejadoHoras: t.tempoMedioHoras,
      realizado,
      diferencaHoras: realizado ? arred(realizado.tempoMedioHoras - t.tempoMedioHoras) : null,
    };
  });

  const totalPlanejado = trechos.reduce((s, t) => s + t.planejadoHoras, 0);
  const comDados = trechos.filter((t) => t.realizado);
  return {
    id: rota.id,
    codigo: rota.codigo,
    origem: unidadeView(rota.unidadeOrigem),
    destino: unidadeView(rota.unidadeDestino),
    trechos,
    totais: {
      planejadoHoras: arred(totalPlanejado),
      // O total realizado só faz sentido quando todos os trechos têm dados.
      realizadoHoras:
        comDados.length === trechos.length && trechos.length
          ? arred(comDados.reduce((s, t) => s + t.realizado.tempoMedioHoras, 0))
          : null,
      trechosComDados: comDados.length,
    },
  };
}
