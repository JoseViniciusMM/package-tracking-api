import { prisma } from '../lib/prisma.js';
import { codificarCursor, paginar } from '../lib/cursor.js';
import { ESTADOS_TERMINAIS } from '../domain/maquinaEstados.js';
import { escopoDoAtor } from './pacotes.repository.js';
import { ordemLinhaDoTempo } from './eventos.repository.js';

const HORA = 3_600_000;

// Connection da RFP 6.1 ({ arestas, paginaInfo, total }) sobre o paginar() do
// MS-A. O total é um COUNT no banco com o mesmo filtro.
export async function conexao(delegate, { where, orderBy, primeiros, cursor }) {
  const [{ itens, paginaInfo }, total] = await Promise.all([
    paginar(delegate, { where, orderBy, limite: primeiros, cursor }),
    delegate.count({ where }),
  ]);
  return { arestas: itens.map((no) => ({ cursor: codificarCursor(no.id), no })), paginaInfo, total };
}

// Filtros da query "pacotes" num único WHERE, com o mesmo isolamento do MS-A.
function filtroPacotes(ator, f, agora = new Date()) {
  const e = [escopoDoAtor(ator)];
  if (f.estado) e.push({ estado: f.estado });
  if (f.remetenteId) e.push({ remetenteId: f.remetenteId });
  if (f.ufDestino) e.push({ uf: f.ufDestino });
  if (f.despachadoDe) e.push({ despachadoEm: { gte: f.despachadoDe } });
  if (f.despachadoAte) e.push({ despachadoEm: { lte: f.despachadoAte } });

  if (f.atrasados != null) {
    // Atrasado: entregue depois do prazo, ou ainda em aberto com o prazo vencido.
    // Comparar duas colunas usa field reference do Prisma, sem levar linhas para o JS.
    const atrasado = {
      OR: [
        { entregueEm: { gt: prisma.pacote.fields.prazoEntregaEm } },
        { estado: { notIn: ESTADOS_TERMINAIS }, prazoEntregaEm: { lt: agora } },
      ],
    };
    e.push(f.atrasados ? atrasado : { NOT: atrasado, estado: { not: 'cancelado' } });
  }

  if (f.semSinalHa != null) {
    const limite = new Date(agora - f.semSinalHa * HORA);
    e.push({
      estado: { notIn: ESTADOS_TERMINAIS },
      OR: [{ ultimoEventoEm: { lt: limite } }, { ultimoEventoEm: null, despachadoEm: { lt: limite } }],
    });
  }

  return { AND: e };
}

export const consultasRepository = {
  listarPacotes(ator, { primeiros, cursor, ...filtros }) {
    return conexao(prisma.pacote, {
      where: filtroPacotes(ator, filtros),
      orderBy: [{ despachadoEm: 'desc' }, { id: 'desc' }],
      primeiros,
      cursor,
    });
  },

  eventosDoPacote(pacoteId, { primeiros, cursor }) {
    return conexao(prisma.evento, { where: { pacoteId }, orderBy: ordemLinhaDoTempo, primeiros, cursor });
  },

  // Consultas em lote para os DataLoaders: uma lista de ids, uma consulta.
  pacotesPorIds(ids) {
    return prisma.pacote.findMany({ where: { id: { in: ids } } });
  },

  unidadesPorIds(ids) {
    return prisma.unidade.findMany({ where: { id: { in: ids } } });
  },

  // DISTINCT ON pega só a previsão mais recente de cada pacote, no banco.
  previsoesVigentes(pacoteIds) {
    return prisma.$queryRaw`
      SELECT DISTINCT ON ("pacoteId") *
        FROM previsao
       WHERE "pacoteId" = ANY(${pacoteIds}::uuid[])
       ORDER BY "pacoteId", "calculadaEm" DESC, id DESC`;
  },

  previsoesPorPacotes(pacoteIds) {
    return prisma.previsao.findMany({ where: { pacoteId: { in: pacoteIds } }, orderBy: [{ calculadaEm: 'desc' }, { id: 'desc' }] });
  },

  tentativasPorPacotes(pacoteIds) {
    return prisma.tentativa.findMany({ where: { pacoteId: { in: pacoteIds } }, orderBy: { sequencial: 'asc' } });
  },

  ocorrenciasPorPacotes(pacoteIds) {
    return prisma.ocorrencia.findMany({ where: { pacoteId: { in: pacoteIds } }, orderBy: { abertaEm: 'desc' } });
  },
};
