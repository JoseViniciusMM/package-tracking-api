// Máquina de estados do pacote (RFP 4.2) e reconstrução do estado a partir da
// linha do tempo (RFP 8.1). Funções puras, sem banco, para serem testáveis.

export const ESTADOS_TERMINAIS = ['entregue', 'devolvido', 'cancelado'];

export const ESTADO_DO_TIPO = {
  coletado: 'coletado',
  saiu_da_unidade: 'em_transito',
  chegou_em_unidade: 'em_unidade',
  saiu_para_entrega: 'saiu_para_entrega',
  entregue: 'entregue',
  tentativa_frustrada: 'tentativa_frustrada',
  devolvido_ao_remetente: 'devolvido',
  extraviado: 'extraviado',
};

// Transições diretas válidas. "cancelado" só é alcançado pelo DELETE, nunca por evento.
export const TRANSICOES = {
  criado: ['coletado', 'cancelado'],
  coletado: ['em_transito', 'em_unidade', 'extraviado'],
  em_transito: ['em_unidade', 'extraviado', 'devolvido'],
  em_unidade: ['em_transito', 'saiu_para_entrega', 'extraviado', 'devolvido'],
  saiu_para_entrega: ['entregue', 'tentativa_frustrada', 'em_unidade', 'extraviado'],
  tentativa_frustrada: ['saiu_para_entrega', 'em_unidade', 'devolvido'],
  // Pacote extraviado que é localizado volta à malha.
  extraviado: ['em_unidade', 'em_transito'],
  entregue: [],
  devolvido: [],
  cancelado: [],
};

export function transicaoDireta(de, para) {
  return TRANSICOES[de]?.includes(para) ?? false;
}

// Um evento é aceito se o estado dele é alcançável a partir do atual por algum
// caminho do grafo, e não só por uma aresta direta. Com eventos fora de ordem,
// o "entregue" pode chegar antes do "saiu_para_entrega": o passo intermediário
// ainda está na estrada, mas a progressão é legítima. Já voltar de "entregue"
// para "em_transito" não é alcançável e vira 409.
export function alcancavel(de, para) {
  const visitados = new Set();
  const fila = [...(TRANSICOES[de] ?? [])];
  while (fila.length) {
    const atual = fila.shift();
    if (atual === para) return true;
    if (visitados.has(atual)) continue;
    visitados.add(atual);
    fila.push(...(TRANSICOES[atual] ?? []));
  }
  return false;
}

// Ordem canônica da linha do tempo: instante do fato, depois chegada, depois id.
export function compararEventos(a, b) {
  return (
    new Date(a.ocorridoEm) - new Date(b.ocorridoEm) ||
    new Date(a.recebidoEm) - new Date(b.recebidoEm) ||
    String(a.id).localeCompare(String(b.id))
  );
}

// Recalcula o estado vigente percorrendo a linha do tempo inteira em ordem de
// ocorrência. Nunca incrementa a partir do último evento recebido: assim um
// evento atrasado entra na posição certa e não faz o estado voltar.
// Eventos cuja transição é impossível naquele ponto são ignorados.
export function reconstruirEstado(eventos, estadoInicial = 'criado') {
  const ordenados = [...eventos].sort(compararEventos);
  let estado = estadoInicial;
  let eventoVigente = null;
  const ignorados = [];

  for (const ev of ordenados) {
    const alvo = ESTADO_DO_TIPO[ev.tipo];
    if (alcancavel(estado, alvo)) {
      estado = alvo;
      eventoVigente = ev;
    } else {
      ignorados.push(ev.id);
    }
  }

  return {
    estado,
    eventoVigente,
    ignorados,
    ultimoEventoEm: ordenados.length ? ordenados.at(-1).ocorridoEm : null,
  };
}
