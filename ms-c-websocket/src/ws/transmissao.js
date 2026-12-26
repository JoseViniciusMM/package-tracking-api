import { prisma } from '../lib/prisma.js';
import { reconstruirEstado } from '../domain/maquinaEstados.js';
import { ocorrenciaView, pacoteView } from '../services/apresentacao.js';

// Como o MS-C fica sabendo das mudanças: varrendo o banco compartilhado.
// Quem ingere eventos é o MS-A (ou o simulador deste repositório); o MS-C não
// recebe chamadas deles, então funciona sozinho e também integrado, sem fila
// nem alteração no schema. A verdade continua no banco (RFP 8.5): reiniciar o
// MS-C não perde nada, o cliente só reconecta e pede o que perdeu.
//
// Cada mudança tem um instante de chegada ("cursor"): recebidoEm do evento,
// calculadaEm da previsão e abertaEm/promovidaEm/encerradaEm da ocorrência.
const INTERVALO_MS = 1_000;
// Janela de releitura maior que o timeout da transação de ingestão (20s): uma
// transação longa grava recebidoEm no início e só aparece no commit.
const JANELA_MS = 30_000;
const LIMITE_RECUPERACAO = 200;

// Recálculos de previsão sem evento novo (os com evento já vão na movimentação).
const MOTIVOS_SEM_EVENTO = ['atraso_trecho', 'redirecionamento', 'ocorrencia_aberta'];

const iso = (d) => (d ? d.toISOString() : null);

/** Mensagem "pacote.movimentacao" no formato do RFP 7.1. */
async function movimentacao(e) {
  // Estado antes e depois deste evento, reconstruído pela linha do tempo que
  // existia quando ele chegou (mesma função de domínio do MS-A).
  // Eventos do mesmo lote têm o mesmo recebidoEm; entre eles o desempate é pelo id.
  const linha = await prisma.evento.findMany({
    where: { pacoteId: e.pacoteId, recebidoEm: { lte: e.recebidoEm } },
    select: { id: true, tipo: true, ocorridoEm: true, recebidoEm: true },
  });
  const antes = linha.filter((x) => x.recebidoEm < e.recebidoEm || (+x.recebidoEm === +e.recebidoEm && x.id < e.id));

  const previsao = await prisma.previsao.findFirst({
    where: { pacoteId: e.pacoteId, calculadaEm: { lte: e.recebidoEm } },
    orderBy: { calculadaEm: 'desc' },
  });

  return {
    evento: 'pacote.movimentacao',
    id: e.id,
    codigoRastreio: e.pacote.codigoRastreio,
    tipo: e.tipo,
    estadoAnterior: reconstruirEstado(antes).estado,
    estadoAtual: reconstruirEstado([...antes, e]).estado,
    unidade: { id: e.unidade.id, codigo: e.unidade.codigo, nome: e.unidade.nome, uf: e.unidade.uf },
    posicao: e.latitude == null ? null : { lat: e.latitude, lng: e.longitude },
    ocorridoEm: iso(e.ocorridoEm),
    recebidoEm: iso(e.recebidoEm),
    // A interface usa isto para reinserir o item na posição certa da linha do tempo.
    foraDeOrdem: e.foraDeOrdem,
    suspeito: e.suspeito,
    aplicado: e.aplicado,
    origem: e.origem,
    previsao: previsao && {
      entregaPrevista: iso(previsao.entregaPrevista),
      anterior: iso(previsao.entregaPrevistaAnterior),
      motivo: previsao.motivo,
    },
    cursor: iso(e.recebidoEm),
  };
}

/**
 * Mudanças com cursor em (de, ate]. Com "canal" ({ tipo, id }), só as daquele
 * canal (recuperação ao reconectar); sem, todas (varredura ao vivo).
 * Devolve [{ chave, canais, mensagem }] em ordem de cursor.
 */
export async function buscarMudancas(de, ate, canal = null, limite = 1000) {
  const janela = { gt: de, lte: ate };
  const quer = (tipo) => !canal || canal.tipo === tipo;
  const doPacote = !canal ? {} : canal.tipo === 'pacote' ? { pacote: { codigoRastreio: canal.id } } : { pacote: { remetenteId: canal.id } };
  const mudancas = [];

  if (quer('pacote') || quer('remetente') || quer('unidade')) {
    const eventos = await prisma.evento.findMany({
      where: { recebidoEm: janela, ...(canal?.tipo === 'unidade' ? { unidadeId: canal.id } : doPacote) },
      include: { unidade: true, pacote: { select: { codigoRastreio: true, remetenteId: true } } },
      orderBy: [{ recebidoEm: 'asc' }, { id: 'asc' }],
      take: limite,
    });
    for (const e of eventos) {
      mudancas.push({
        chave: `evento:${e.id}`,
        canais: [`pacote:${e.pacote.codigoRastreio}`, `remetente:${e.pacote.remetenteId}`, `unidade:${e.unidadeId}`],
        mensagem: await movimentacao(e),
      });
    }
  }

  if (quer('pacote') || quer('remetente')) {
    const previsoes = await prisma.previsao.findMany({
      where: { calculadaEm: janela, motivo: { in: MOTIVOS_SEM_EVENTO }, ...doPacote },
      include: { pacote: { select: { codigoRastreio: true, remetenteId: true } } },
      orderBy: [{ calculadaEm: 'asc' }, { id: 'asc' }],
      take: limite,
    });
    for (const p of previsoes) {
      mudancas.push({
        chave: `previsao:${p.id}`,
        canais: [`pacote:${p.pacote.codigoRastreio}`, `remetente:${p.pacote.remetenteId}`],
        mensagem: {
          evento: 'pacote.previsao_recalculada',
          id: p.id,
          codigoRastreio: p.pacote.codigoRastreio,
          previsao: { entregaPrevista: iso(p.entregaPrevista), anterior: iso(p.entregaPrevistaAnterior), motivo: p.motivo },
          diferencaHoras: p.diferencaHorasVersaoAnterior,
          cursor: iso(p.calculadaEm),
        },
      });
    }
  }

  if (quer('ocorrencias')) {
    const ocorrencias = await prisma.ocorrencia.findMany({
      where: { OR: [{ abertaEm: janela }, { promovidaEm: janela }, { encerradaEm: janela }], ...doPacote },
      include: { pacote: { select: { codigoRastreio: true, remetenteId: true } } },
      take: limite,
    });
    for (const o of ocorrencias) {
      const transicoes = [['aberta', o.abertaEm], ['promovida', o.promovidaEm], ['encerrada', o.encerradaEm]];
      for (const [acao, em] of transicoes) {
        if (!em || em <= de || em > ate) continue;
        mudancas.push({
          chave: `ocorrencia:${o.id}:${acao}`,
          canais: [`ocorrencias:${o.pacote.remetenteId}`],
          mensagem: { evento: `ocorrencia.${acao}`, codigoRastreio: o.pacote.codigoRastreio, ocorrencia: ocorrenciaView(o), cursor: iso(em) },
        });
      }
    }
  }

  return mudancas.sort((a, b) => a.mensagem.cursor.localeCompare(b.mensagem.cursor));
}

/** Varredura ao vivo: a cada segundo publica o que mudou e ainda não foi enviado. */
export function iniciarTransmissao(publicar) {
  const enviados = new Map(); // chave → quando foi enviada (ms)
  let rodando = false;

  const timer = setInterval(async () => {
    if (rodando) return; // a anterior ainda não terminou
    rodando = true;
    try {
      const ate = new Date();
      for (const m of await buscarMudancas(new Date(ate - JANELA_MS), ate)) {
        if (enviados.has(m.chave)) continue;
        enviados.set(m.chave, +ate);
        for (const canal of m.canais) publicar(canal, m.mensagem);
      }
      // Saiu da janela de releitura: não volta mais, pode esquecer.
      for (const [chave, em] of enviados) if (em < +ate - 2 * JANELA_MS) enviados.delete(chave);
    } catch (err) {
      console.error('ms-c: falha na varredura de mudanças', err.message);
    } finally {
      rodando = false;
    }
  }, INTERVALO_MS);

  return () => clearInterval(timer);
}

/**
 * Recuperação ao (re)conectar (RFP 7.2): no canal de pacote envia o estado
 * consolidado; com "desde" (o último cursor que o cliente recebeu), reenvia
 * tudo o que aconteceu no canal durante a queda.
 */
export async function recuperar(canal, desde, enviar) {
  if (canal.tipo === 'pacote') {
    const p = await prisma.pacote.findUnique({
      where: { codigoRastreio: canal.id },
      include: {
        remetente: true,
        unidadeOrigem: true,
        unidadeDestino: true,
        unidadeAtual: true,
        previsoes: { orderBy: { calculadaEm: 'desc' }, take: 1 },
        ocorrencias: { where: { encerradaEm: null }, orderBy: { abertaEm: 'asc' } },
        eventos: { where: { aplicado: true }, orderBy: [{ ocorridoEm: 'desc' }, { recebidoEm: 'desc' }], take: 1, include: { unidade: true } },
      },
    });
    enviar({
      tipo: 'estado',
      canal: canal.canal,
      pacote: pacoteView(p, { ultimoEvento: p.eventos[0] ?? null, previsaoVigente: p.previsoes[0] ?? null, ocorrenciasAbertas: p.ocorrencias }),
    });
  }

  if (desde === undefined) return;
  const inicio = new Date(desde);
  if (Number.isNaN(+inicio)) {
    return enviar({ tipo: 'erro', erro: 'desde_invalido', mensagem: 'desde deve ser um instante ISO 8601 (o cursor da última mensagem recebida).', canal: canal.canal });
  }

  const ate = new Date();
  const perdidas = (await buscarMudancas(inicio, ate, canal, LIMITE_RECUPERACAO + 1)).filter((m) => m.canais.includes(canal.canal));
  for (const m of perdidas.slice(0, LIMITE_RECUPERACAO)) enviar({ canal: canal.canal, reenvio: true, ...m.mensagem });
  enviar({
    tipo: 'recuperado',
    canal: canal.canal,
    quantidade: Math.min(perdidas.length, LIMITE_RECUPERACAO),
    // Incompleto: o cliente pede de novo com "desde" = cursor da última recebida.
    completo: perdidas.length <= LIMITE_RECUPERACAO,
    ate: iso(ate),
  });
}
