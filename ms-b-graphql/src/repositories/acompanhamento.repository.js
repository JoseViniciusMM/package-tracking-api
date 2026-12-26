import { prisma } from '../lib/prisma.js';
import { paginar } from '../lib/cursor.js';

export const acompanhamentoRepository = {
  previsaoVigente(pacoteId, db = prisma) {
    return db.previsao.findFirst({
      where: { pacoteId },
      orderBy: [{ calculadaEm: 'desc' }, { id: 'desc' }],
    });
  },

  historicoPrevisoes(pacoteId, { limite, cursor }) {
    return paginar(prisma.previsao, {
      where: { pacoteId },
      orderBy: [{ calculadaEm: 'desc' }, { id: 'desc' }],
      limite,
      cursor,
    });
  },

  criarPrevisao(dados, db = prisma) {
    return db.previsao.create({ data: dados });
  },

  proximoSequencialTentativa(pacoteId, db = prisma) {
    return db.tentativa.count({ where: { pacoteId } }).then((n) => n + 1);
  },

  criarTentativa(dados, db = prisma) {
    return db.tentativa.create({ data: dados });
  },

  ocorrenciasAbertas(pacoteId, db = prisma) {
    return db.ocorrencia.findMany({
      where: { pacoteId, encerradaEm: null },
      orderBy: { abertaEm: 'asc' },
    });
  },

  paginarOcorrencias(pacoteId, { aberta, tipo, limite, cursor }) {
    return paginar(prisma.ocorrencia, {
      where: {
        pacoteId,
        ...(tipo ? { tipo } : {}),
        ...(aberta === undefined ? {} : { encerradaEm: aberta ? null : { not: null } }),
      },
      orderBy: [{ abertaEm: 'desc' }, { id: 'desc' }],
      limite,
      cursor,
    });
  },

  // Abre uma ocorrência sem duplicar: chaveAberta é única, e o ON CONFLICT DO
  // NOTHING (skipDuplicates) faz a segunda abertura do mesmo grupo não inserir
  // nada, sem abortar a transação em volta. Devolve true se abriu agora.
  async abrirOcorrencia(dados, db = prisma) {
    const { count } = await db.ocorrencia.createMany({ data: [dados], skipDuplicates: true });
    return count === 1;
  },

  encerrarOcorrencias(where, dados, db = prisma) {
    return db.ocorrencia.updateMany({
      where: { ...where, encerradaEm: null },
      data: { ...dados, chaveAberta: null, encerradaEm: dados.encerradaEm ?? new Date() },
    });
  },
};
