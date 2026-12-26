import { prisma } from '../lib/prisma.js';
import { env } from '../config/env.js';
import { conflito, entradaInvalida, naoEncontrado } from '../lib/erros.js';
import { pacotesRepository } from '../repositories/pacotes.repository.js';
import { eventosRepository } from '../repositories/eventos.repository.js';
import { acompanhamentoRepository } from '../repositories/acompanhamento.repository.js';
import { malhaRepository } from '../repositories/malha.repository.js';
import { ESTADO_DO_TIPO, ESTADOS_TERMINAIS, reconstruirEstado } from '../domain/maquinaEstados.js';
import { recalcularPrevisao } from './previsao.service.js';
import { eventoView, previsaoView, unidadeView } from './apresentacao.js';
import { eventoLoteSchema } from '../schemas/eventos.schema.js';

const HORA = 3_600_000;

// Evento no futuro além da tolerância de relógio é rejeitado (RFP 8.1).
function validarInstante(ocorridoEm, recebidoEm) {
  const limite = recebidoEm.getTime() + env.TOLERANCIA_RELOGIO_SEGUNDOS * 1000;
  if (ocorridoEm.getTime() > limite) {
    throw entradaInvalida(
      'evento_no_futuro',
      `ocorridoEm está mais de ${env.TOLERANCIA_RELOGIO_SEGUNDOS}s à frente do relógio do servidor`,
      { ocorridoEm: ocorridoEm.toISOString(), recebidoEm: recebidoEm.toISOString() },
    );
  }
}

function resultado({ duplicado, evento, pacote, estadoAnterior, previsao }) {
  return {
    duplicado,
    evento: eventoView(evento),
    pacote: {
      codigoRastreio: pacote.codigoRastreio,
      ...(estadoAnterior !== undefined && { estadoAnterior }),
      estado: pacote.estado,
      unidadeAtual: unidadeView(pacote.unidadeAtual),
      ...(previsao !== undefined && { previsaoVigente: previsaoView(previsao) }),
    },
  };
}

/**
 * Ingestão de um evento. Responde { duplicado, evento, pacote }.
 *
 * Fluxo, dentro de uma transação com o pacote travado (FOR UPDATE):
 *  1. insere o evento. Se a origem reenviou (mesmo idOrigem ou mesma chave
 *     natural), a restrição de unicidade do banco dispara P2002 e a transação
 *     inteira é desfeita; quem chamou recebe o registro já existente;
 *  2. reconstrói o estado a partir da linha do tempo completa;
 *  3. se o evento é o mais recente e a transição é impossível, desfaz e responde 409;
 *  4. atualiza o pacote, encerra/abre ocorrências e recalcula a previsão.
 */
export async function registrarEvento(ator, codigoRastreio, entrada, opcoes = {}) {
  const recebidoEm = opcoes.recebidoEm ?? new Date();
  const ocorridoEm = new Date(entrada.ocorridoEm);
  validarInstante(ocorridoEm, recebidoEm);

  const pacote = await pacotesRepository.buscarPorCodigo(codigoRastreio, ator);
  if (!pacote) throw naoEncontrado(`Pacote ${codigoRastreio} não encontrado`);

  const unidade = await malhaRepository.buscarUnidadePorCodigo(entrada.unidade);
  if (!unidade) throw entradaInvalida('unidade_inexistente', `Unidade ${entrada.unidade} não existe`);

  const dados = {
    pacoteId: pacote.id,
    idOrigem: entrada.idOrigem ?? null,
    tipo: entrada.tipo,
    unidadeId: unidade.id,
    latitude: entrada.latitude ?? unidade.latitude,
    longitude: entrada.longitude ?? unidade.longitude,
    ocorridoEm,
    recebidoEm,
    origem: entrada.origem,
    recebedor: entrada.recebedor ?? null,
  };

  try {
    return await prisma.$transaction((tx) => ingerir(tx, pacote, dados, opcoes), { timeout: 20_000 });
  } catch (err) {
    if (err.code !== 'P2002') throw err;
    return responderDuplicata(dados);
  }
}

async function responderDuplicata(dados) {
  const existente = await eventosRepository.buscarExistente(dados);
  if (!existente) throw conflito('conflito_unicidade', 'Evento conflita com um registro existente');
  if (existente.pacoteId !== dados.pacoteId) {
    throw conflito('id_origem_em_uso', `idOrigem ${dados.idOrigem} já foi usado em outro pacote`);
  }
  const evento = await eventosRepository.contarDuplicata(existente.id);
  return resultado({ duplicado: true, evento, pacote: existente.pacote });
}

async function ingerir(tx, pacoteLido, dados, { tentativa } = {}) {
  await pacotesRepository.travar(pacoteLido.id, tx);
  // Relido depois da trava: pode ter mudado enquanto esperávamos.
  const atual = await tx.pacote.findUnique({ where: { id: pacoteLido.id } });
  if (atual.estado === 'cancelado') {
    throw conflito('pacote_cancelado', 'Pacote cancelado não recebe eventos', { estadoAtual: 'cancelado' });
  }

  const anteriores = await eventosRepository.listarDoPacote(atual.id, tx);
  const foraDeOrdem = anteriores.some((e) => e.ocorridoEm > dados.ocorridoEm);
  const atrasoChegadaHoras = (dados.recebidoEm - dados.ocorridoEm) / HORA;
  const suspeito = atrasoChegadaHoras > env.LIMITE_ATRASO_CHEGADA_HORAS;

  // (1) P2002 aqui = duplicata.
  const evento = await eventosRepository.criar({ ...dados, foraDeOrdem, suspeito }, tx);

  // (2) estado recalculado a partir da linha do tempo inteira.
  const reconstruido = reconstruirEstado([...anteriores, evento]);
  const inconsistente = reconstruido.ignorados.includes(evento.id);

  // (3) só o evento mais recente pode ser recusado por transição inválida.
  // O atrasado nunca é rejeitado por ser antigo: entra e fica marcado.
  if (inconsistente && !foraDeOrdem) {
    throw conflito(
      'transicao_invalida',
      `Transição inválida: ${atual.estado} → ${ESTADO_DO_TIPO[dados.tipo]} (evento ${dados.tipo})`,
      { estadoAtual: atual.estado, tipoEvento: dados.tipo },
    );
  }
  await eventosRepository.marcarAplicacao(atual.id, reconstruido.ignorados, tx);
  if (inconsistente) evento.aplicado = false;

  // (4) estado vigente = o do evento mais recente aplicado.
  const pacote = await pacotesRepository.atualizar(
    atual.id,
    {
      estado: reconstruido.estado,
      unidadeAtualId: reconstruido.eventoVigente?.unidadeId ?? null,
      ultimoEventoEm: reconstruido.ultimoEventoEm,
      entregueEm: reconstruido.estado === 'entregue' ? reconstruido.eventoVigente.ocorridoEm : null,
    },
    tx,
  );

  await atualizarOcorrencias(tx, { atual, pacote, evento, foraDeOrdem, suspeito, inconsistente, atrasoChegadaHoras });

  if (dados.tipo === 'tentativa_frustrada') {
    await acompanhamentoRepository.criarTentativa(
      {
        pacoteId: pacote.id,
        sequencial: await acompanhamentoRepository.proximoSequencialTentativa(pacote.id, tx),
        motivo: tentativa?.motivo ?? 'outro',
        observacao: tentativa?.observacao ?? null,
        tentadaEm: dados.ocorridoEm,
        reagendadaPara: tentativa?.reagendadaPara ?? null,
        eventoId: evento.id,
      },
      tx,
    );
  }

  // Previsão só muda quando a posição ou o estado vigente mudou.
  let previsao;
  if (pacote.estado !== atual.estado || pacote.unidadeAtualId !== atual.unidadeAtualId) {
    previsao = await recalcularPrevisao(
      pacote,
      dados.tipo === 'tentativa_frustrada' ? 'tentativa_frustrada' : 'novo_evento',
      { db: tx, agora: dados.recebidoEm, reagendadaPara: tentativa?.reagendadaPara },
    );
  }
  previsao ??= await acompanhamentoRepository.previsaoVigente(pacote.id, tx);

  return resultado({ duplicado: false, evento, pacote, estadoAnterior: atual.estado, previsao });
}

async function atualizarOcorrencias(tx, { atual, pacote, evento, foraDeOrdem, suspeito, inconsistente, atrasoChegadaHoras }) {
  // Sinal novo encerra "parado"/"extravio suspeito", registrando quanto tempo
  // o pacote ficou sem sinal. Evento atrasado não prova que o pacote se mexeu.
  if (!foraDeOrdem) {
    const desde = atual.ultimoEventoEm ?? atual.despachadoEm;
    await acompanhamentoRepository.encerrarOcorrencias(
      { pacoteId: atual.id, tipo: { in: ['parado', 'extravio_suspeito'] } },
      {
        horasSemSinal: Math.round(((evento.ocorridoEm - desde) / HORA) * 100) / 100,
        justificativaEncerramento: `Sinal retomado: evento ${evento.tipo} em ${evento.unidade.codigo}`,
      },
      tx,
    );
  }

  if (ESTADOS_TERMINAIS.includes(pacote.estado)) {
    await acompanhamentoRepository.encerrarOcorrencias(
      { pacoteId: atual.id },
      { justificativaEncerramento: `Pacote em estado terminal (${pacote.estado})` },
      tx,
    );
  }

  if (suspeito) {
    await acompanhamentoRepository.abrirOcorrencia(
      {
        pacoteId: atual.id,
        tipo: 'evento_inconsistente',
        descricao: `Evento ${evento.tipo} recebido ${atrasoChegadaHoras.toFixed(1)}h depois de ocorrer (limite ${env.LIMITE_ATRASO_CHEGADA_HORAS}h): chegada suspeita`,
        estadoPacote: pacote.estado,
        eventoId: evento.id,
      },
      tx,
    );
  }

  if (inconsistente) {
    await acompanhamentoRepository.abrirOcorrencia(
      {
        pacoteId: atual.id,
        tipo: 'evento_inconsistente',
        descricao: `Evento ${evento.tipo} fora de ordem descreve uma transição impossível na sua posição da linha do tempo; aceito, mas ignorado no cálculo do estado`,
        estadoPacote: pacote.estado,
        eventoId: evento.id,
      },
      tx,
    );
  }

  // Evento em unidade que não pertence à rota planejada.
  if (pacote.rotaId && !ESTADOS_TERMINAIS.includes(pacote.estado)) {
    const rota = await malhaRepository.buscarRotaComTrechos(pacote.rotaId, tx);
    const unidadesDaRota = new Set(rota.trechos.flatMap((t) => [t.unidadeOrigemId, t.unidadeDestinoId]));
    if (!unidadesDaRota.has(evento.unidadeId)) {
      await acompanhamentoRepository.abrirOcorrencia(
        {
          pacoteId: atual.id,
          tipo: 'rota_divergente',
          descricao: `Evento em ${evento.unidade.codigo}, unidade fora da rota ${rota.codigo}`,
          chaveAberta: `${atual.id}:rota_divergente`,
          estadoPacote: pacote.estado,
          eventoId: evento.id,
        },
        tx,
      );
    }
  }
}

/**
 * Lote: cada item é validado e processado de forma independente, e um item
 * ruim não derruba os outros (RFP 4.3). O relatório diz quantos foram aceitos,
 * quantos eram duplicados e quantos foram rejeitados, com o motivo de cada um.
 */
export async function registrarLote(ator, itens) {
  const recebidoEm = new Date();
  const resultados = [];

  for (const [indice, bruto] of itens.entries()) {
    const validacao = eventoLoteSchema.safeParse(bruto);
    if (!validacao.success) {
      resultados.push({
        indice,
        status: 'rejeitado',
        motivo: { erro: 'entrada_invalida', mensagem: validacao.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') },
      });
      continue;
    }
    const { codigoRastreio, ...entrada } = validacao.data;
    try {
      const r = await registrarEvento(ator, codigoRastreio, entrada, { recebidoEm });
      resultados.push({ indice, status: r.duplicado ? 'duplicado' : 'aceito', codigoRastreio, ...r });
    } catch (err) {
      if (!err.status || err.status >= 500) throw err;
      resultados.push({ indice, status: 'rejeitado', codigoRastreio, motivo: { erro: err.code, mensagem: err.message } });
    }
  }

  const contar = (s) => resultados.filter((r) => r.status === s).length;
  return {
    recebidoEm: recebidoEm.toISOString(),
    total: itens.length,
    aceitos: contar('aceito'),
    duplicados: contar('duplicado'),
    rejeitados: contar('rejeitado'),
    resultados,
  };
}
