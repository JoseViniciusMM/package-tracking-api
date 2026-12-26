import { prisma } from '../lib/prisma.js';

export const remetentesRepository = {
  buscarPorUsuario(userId, db = prisma) {
    return db.remetente.findUnique({ where: { userId } });
  },

  buscarPorId(id, db = prisma) {
    return db.remetente.findUnique({ where: { id } });
  },

  criar(dados, db = prisma) {
    return db.remetente.create({ data: dados });
  },
};
