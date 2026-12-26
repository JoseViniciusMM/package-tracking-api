import { prisma } from '../lib/prisma.js';

// O hash nunca sai deste repositório: as consultas de listagem não o selecionam.
const visivel = {
  id: true,
  nome: true,
  prefixo: true,
  escopo: true,
  ativa: true,
  ultimoUsoEm: true,
  criadaEm: true,
  revogadaEm: true,
  revogadaPorId: true,
};

export const chavesRepository = {
  criar(dados) {
    return prisma.chaveApi.create({ data: dados, select: visivel });
  },

  listarDoDono(userId, { limite, cursorId }) {
    return prisma.chaveApi.findMany({
      where: { userId },
      orderBy: [{ criadaEm: 'desc' }, { id: 'desc' }],
      select: visivel,
      take: limite + 1,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
    });
  },

  buscarDoDono(id, userId) {
    return prisma.chaveApi.findFirst({ where: { id, userId }, select: visivel });
  },

  buscarAtivaPorHash(hash) {
    return prisma.chaveApi.findFirst({
      where: { hash, ativa: true },
      include: { user: { select: { id: true, role: true } } },
    });
  },

  registrarUso(id) {
    return prisma.chaveApi.update({ where: { id }, data: { ultimoUsoEm: new Date() } });
  },

  revogar(id, revogadaPorId) {
    return prisma.chaveApi.update({
      where: { id },
      data: { ativa: false, revogadaEm: new Date(), revogadaPorId },
      select: visivel,
    });
  },
};
