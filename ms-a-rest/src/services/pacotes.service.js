import { prisma } from '../lib/prisma.js';
import { conflito, entradaInvalida, naoEncontrado } from '../lib/erros.js';
import { gerarCodigoRastreio } from '../domain/codigoRastreio.js';
import { pacotesRepository } from '../repositories/pacotes.repository.js';
import { eventosRepository } from '../repositories/eventos.repository.js';
import { acompanhamentoRepository } from '../repositories/acompanhamento.repository.js';
import { malhaRepository } from '../repositories/malha.repository.js';
import { remetentesRepository } from '../repositories/remetentes.repository.js';
import { recalcularPrevisao } from './previsao.service.js';
import { registrarEvento } from './eventos.service.js';
import {
  eventoView,
  ocorrenciaView,
  pacoteResumoView,
  pacoteView,
  previsaoView,
  rastreioPublicoView,
  tentativaView,
} from './apresentacao.js';

const HORA = 3_600_000;

async function buscarOu404(ator, codigo) {
  const pacote = await pacotesRepository.buscarPorCodigo(codigo, ator);
  if (!pacote) throw naoEncontrado(`Pacote ${codigo} não encontrado`);
  return pacote;
}

// Unidade de destino e rota planejada derivadas do endereço.
async function planejarRota(unidadeOrigemId, endereco, db) {
  const unidadeDestino = await malhaRepository.buscarUnidadeDistribuicao(endereco, db);
  const rota = unidadeDestino ? await malhaRepository.buscarRotaEntre(unidadeOrigemId, unidadeDestino.id, db) : null;
  return { unidadeDestinoId: unidadeDestino?.id ?? null, rotaId: rota?.id ?? null };
}

export async function despachar(ator, dados, { agora = new Date() } = {}) {
  const remetente = await remetentesRepository.buscarPorId(ator.remetenteId);
  const unidadeOrigem = await malhaRepository.buscarUnidadePorCodigo(dados.unidadeOrigem);
  if (!unidadeOrigem) throw entradaInvalida('unidade_inexistente', `Unidade ${dados.unidadeOrigem} não existe`);

  const despachadoEm = agora;
  const prazoHoras = remetente.prazosPorServico?.[dados.servico] ?? (dados.servico === 'expresso' ? 48 : 120);
  const { endereco, destinatario, dimensoes } = dados;

  // O código é aleatório; numa colisão (P2002) gera outro e tenta de novo.
  for (let tentativa = 1; ; tentativa++) {
    try {
      const pacote = await prisma.$transaction(async (tx) => {
        const criado = await pacotesRepository.criar(
          {
            codigoRastreio: gerarCodigoRastreio(),
            remetenteId: remetente.id,
            destinatarioNome: destinatario.nome,
            destinatarioDocumento: destinatario.documento ?? null,
            ...endereco,
            pesoGramas: dados.pesoGramas,
            ...dimensoes,
            valorDeclarado: dados.valorDeclarado ?? null,
            servico: dados.servico,
            unidadeOrigemId: unidadeOrigem.id,
            ...(await planejarRota(unidadeOrigem.id, endereco, tx)),
            despachadoEm,
            prazoEntregaEm: new Date(despachadoEm.getTime() + prazoHoras * HORA),
          },
          tx,
        );
        const previsao = await recalcularPrevisao(criado, 'despacho', { db: tx, agora: despachadoEm });
        return { criado, previsao };
      });
      return pacoteView(pacote.criado, { ultimoEvento: null, previsaoVigente: pacote.previsao, ocorrenciasAbertas: [] });
    } catch (err) {
      if (err.code === 'P2002' && tentativa < 5) continue;
      throw err;
    }
  }
}

export async function consultar(ator, codigo) {
  const pacote = await buscarOu404(ator, codigo);
  const [ultimoEvento, previsaoVigente, ocorrenciasAbertas] = await Promise.all([
    eventosRepository.ultimoDoPacote(pacote.id),
    acompanhamentoRepository.previsaoVigente(pacote.id),
    acompanhamentoRepository.ocorrenciasAbertas(pacote.id),
  ]);
  return pacoteView(pacote, { ultimoEvento, previsaoVigente, ocorrenciasAbertas });
}

export async function listar(ator, filtros) {
  const { itens, paginaInfo } = await pacotesRepository.listar(ator, filtros);
  return { dados: itens.map(pacoteResumoView), paginaInfo };
}

// Cancelamento só enquanto o pacote não foi coletado. A condição vai no
// próprio UPDATE, então um evento de coleta simultâneo não escapa da checagem.
export async function cancelar(ator, codigo) {
  const pacote = await buscarOu404(ator, codigo);
  if (pacote.estado === 'cancelado') return pacoteView(pacote);
  const ok = pacote.estado === 'criado' && (await pacotesRepository.cancelarSeCriado(pacote.id));
  if (!ok) {
    throw conflito('cancelamento_indisponivel', `Pacote em "${pacote.estado}" já foi coletado e não pode ser cancelado`, {
      estadoAtual: pacote.estado,
    });
  }
  return pacoteView(await pacotesRepository.buscarPorCodigo(codigo, ator));
}

export async function linhaDoTempo(ator, codigo, paginacao) {
  const pacote = await buscarOu404(ator, codigo);
  const { itens, paginaInfo } = await eventosRepository.paginarDoPacote(pacote.id, paginacao);
  return { codigoRastreio: pacote.codigoRastreio, estado: pacote.estado, dados: itens.map(eventoView), paginaInfo };
}

export async function previsao(ator, codigo, paginacao) {
  const pacote = await buscarOu404(ator, codigo);
  const [vigente, historico] = await Promise.all([
    acompanhamentoRepository.previsaoVigente(pacote.id),
    acompanhamentoRepository.historicoPrevisoes(pacote.id, paginacao),
  ]);
  return {
    codigoRastreio: pacote.codigoRastreio,
    estado: pacote.estado,
    prazoEntregaEm: pacote.prazoEntregaEm.toISOString(),
    vigente: previsaoView(vigente),
    historico: historico.itens.map(previsaoView),
    paginaInfo: historico.paginaInfo,
  };
}

export async function ocorrencias(ator, codigo, filtros) {
  const pacote = await buscarOu404(ator, codigo);
  const { itens, paginaInfo } = await acompanhamentoRepository.paginarOcorrencias(pacote.id, filtros);
  return { codigoRastreio: pacote.codigoRastreio, dados: itens.map(ocorrenciaView), paginaInfo };
}

// Tentativa frustrada = evento "tentativa_frustrada" + registro de Tentativa.
// Passa pela mesma ingestão dos eventos, então herda ordenação e deduplicação.
export async function registrarTentativa(ator, codigo, dados, opcoes = {}) {
  const r = await registrarEvento(
    ator,
    codigo,
    {
      idOrigem: dados.idOrigem,
      tipo: 'tentativa_frustrada',
      unidade: dados.unidade,
      ocorridoEm: dados.tentadaEm,
      origem: dados.origem,
      latitude: dados.latitude,
      longitude: dados.longitude,
    },
    { ...opcoes, tentativa: { motivo: dados.motivo, observacao: dados.observacao, reagendadaPara: dados.reagendadaPara } },
  );
  const tentativa = await prisma.tentativa.findUnique({ where: { eventoId: r.evento.id } });
  return { ...r, tentativa: tentativa ? tentativaView(tentativa) : null };
}

const REDIRECIONAVEIS = ['criado', 'coletado', 'em_transito', 'em_unidade', 'tentativa_frustrada'];

// Redirecionamento troca o endereço e invalida a rota planejada: a nova rota é
// procurada para o novo destino e, se não existir, o pacote fica sem rota e a
// previsão passa a usar o prazo contratado.
export async function redirecionar(ator, codigo, dados) {
  const lido = await buscarOu404(ator, codigo);

  return prisma.$transaction(async (tx) => {
    await pacotesRepository.travar(lido.id, tx);
    const atual = await tx.pacote.findUnique({ where: { id: lido.id } });
    if (!REDIRECIONAVEIS.includes(atual.estado)) {
      throw conflito('redirecionamento_indisponivel', `Pacote em "${atual.estado}" não pode ser redirecionado`, {
        estadoAtual: atual.estado,
      });
    }

    const pacote = await pacotesRepository.atualizar(
      atual.id,
      {
        ...dados.endereco,
        complemento: dados.endereco.complemento ?? null,
        ...(dados.destinatario && {
          destinatarioNome: dados.destinatario.nome,
          destinatarioDocumento: dados.destinatario.documento ?? null,
        }),
        ...(await planejarRota(atual.unidadeOrigemId, dados.endereco, tx)),
        redirecionadoEm: new Date(),
      },
      tx,
    );

    // A rota antiga deixou de valer, então a divergência apontada nela também.
    await acompanhamentoRepository.encerrarOcorrencias(
      { pacoteId: atual.id, tipo: 'rota_divergente' },
      { justificativaEncerramento: 'Pacote redirecionado: rota replanejada' },
      tx,
    );

    const previsaoVigente = await recalcularPrevisao(pacote, 'redirecionamento', { db: tx });
    return pacoteView(pacote, { previsaoVigente });
  });
}

export async function rastreioPublico(codigo) {
  const pacote = await pacotesRepository.buscarPorCodigo(codigo, null);
  if (!pacote) throw naoEncontrado(`Pacote ${codigo} não encontrado`);
  const [eventos, previsaoVigente] = await Promise.all([
    prisma.evento.findMany({
      where: { pacoteId: pacote.id, aplicado: true },
      orderBy: [{ ocorridoEm: 'desc' }, { recebidoEm: 'desc' }],
      take: 50,
      include: { unidade: true },
    }),
    acompanhamentoRepository.previsaoVigente(pacote.id),
  ]);
  return rastreioPublicoView(pacote, { eventos: eventos.reverse(), previsaoVigente });
}
