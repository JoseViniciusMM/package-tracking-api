import { prisma } from '../lib/prisma.js';
import { paginar } from '../lib/cursor.js';

export const ordemLinhaDoTempo = [{ ocorridoEm: 'asc' }, { recebidoEm: 'asc' }, { id: 'asc' }];

export const eventosRepository = {
  criar(dados, db = prisma) {
    return db.evento.create({ data: dados, include: { unidade: true } });
  },

  listarDoPacote(pacoteId, db = prisma) {
    return db.evento.findMany({ where: { pacoteId }, orderBy: ordemLinhaDoTempo });
  },

  paginarDoPacote(pacoteId, { limite, cursor }) {
    return paginar(prisma.evento, {
      where: { pacoteId },
      orderBy: ordemLinhaDoTempo,
      include: { unidade: true },
      limite,
      cursor,
    });
  },

  ultimoDoPacote(pacoteId, db = prisma) {
    return db.evento.findFirst({
      where: { pacoteId },
      orderBy: [{ ocorridoEm: 'desc' }, { recebidoEm: 'desc' }, { id: 'desc' }],
      include: { unidade: true },
    });
  },

  // Localiza o registro que causou o P2002: pelo idOrigem ou pela chave natural.
  buscarExistente({ idOrigem, pacoteId, tipo, unidadeId, ocorridoEm }, db = prisma) {
    return db.evento.findFirst({
      where: {
        OR: [
          ...(idOrigem ? [{ idOrigem }] : []),
          { pacoteId, tipo, unidadeId, ocorridoEm },
        ],
      },
      include: { unidade: true, pacote: { include: { unidadeAtual: true } } },
    });
  },

  contarDuplicata(id, db = prisma) {
    return db.evento.update({
      where: { id },
      data: { duplicatasRecebidas: { increment: 1 } },
      include: { unidade: true },
    });
  },

  // Sequencial de propósito: dentro de uma transação há uma única conexão.
  async marcarAplicacao(pacoteId, ignorados, db) {
    await db.evento.updateMany({ where: { pacoteId, id: { in: ignorados } }, data: { aplicado: false } });
    await db.evento.updateMany({ where: { pacoteId, id: { notIn: ignorados }, aplicado: false }, data: { aplicado: true } });
  },
};
