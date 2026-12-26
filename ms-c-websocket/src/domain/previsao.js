// Cálculo puro da previsão de entrega (RFP 8.4). A previsão vem da rota
// planejada e do tempo médio observado por trecho, nunca de um campo estático.

const HORA = 3_600_000;

// Folgas fixas fora dos trechos da rota.
export const FOLGAS = {
  coletaHoras: 12, // do despacho até a coleta
  ultimaMilhaHoras: 8, // da unidade de distribuição até a casa do destinatário
  saidaEntregaHoras: 4, // depois de "saiu para entrega"
  reagendamentoHoras: 24, // tentativa frustrada sem data informada
};

// Só o tempo observado com amostra mínima substitui o planejado.
const AMOSTRA_MINIMA = 3;

export function tempoDoTrecho(trecho, observados) {
  const obs = observados?.get(trecho.id);
  return obs && obs.pacotes >= AMOSTRA_MINIMA && obs.tempoMedioHoras != null
    ? Number(obs.tempoMedioHoras)
    : trecho.tempoMedioHoras;
}

function horasRestantesNaRota(trechos, unidadeAtualId, observados) {
  // Índice do trecho que começa na unidade atual; fora da rota, conta tudo.
  let inicio = trechos.findIndex((t) => t.unidadeOrigemId === unidadeAtualId);
  if (inicio === -1) {
    const ehDestino = trechos.length && trechos.at(-1).unidadeDestinoId === unidadeAtualId;
    inicio = ehDestino ? trechos.length : 0;
  }
  return trechos.slice(inicio).reduce((soma, t) => soma + tempoDoTrecho(t, observados), 0);
}

// Devolve a data prevista, ou null para estados que não admitem previsão.
export function calcularEntregaPrevista({ pacote, trechos = [], observados, agora = new Date(), reagendadaPara, referencia }) {
  const { estado } = pacote;
  if (['entregue', 'devolvido', 'cancelado', 'extraviado'].includes(estado)) return null;

  const ref = new Date(referencia ?? pacote.ultimoEventoEm ?? pacote.despachadoEm);
  let horas;

  if (estado === 'tentativa_frustrada') {
    if (reagendadaPara) return new Date(reagendadaPara);
    horas = FOLGAS.reagendamentoHoras;
  } else if (estado === 'saiu_para_entrega') {
    horas = FOLGAS.saidaEntregaHoras;
  } else if (!trechos.length) {
    // Sem rota planejada: o melhor que se tem é o prazo contratado.
    return maisTarde(new Date(pacote.prazoEntregaEm), agora);
  } else if (estado === 'criado') {
    horas = FOLGAS.coletaHoras + horasRestantesNaRota(trechos, null, observados) + FOLGAS.ultimaMilhaHoras;
  } else {
    // coletado, em_transito, em_unidade: o que falta da rota + última milha.
    horas = horasRestantesNaRota(trechos, pacote.unidadeAtualId, observados) + FOLGAS.ultimaMilhaHoras;
  }

  // Pacote atrasado não recebe previsão no passado: ela é empurrada para frente.
  return maisTarde(new Date(ref.getTime() + horas * HORA), agora);
}

function maisTarde(data, agora) {
  return data < agora ? new Date(agora.getTime() + HORA) : data;
}

export function diferencaHoras(nova, anterior) {
  if (!anterior) return null;
  return Math.round(((new Date(nova) - new Date(anterior)) / HORA) * 100) / 100;
}
