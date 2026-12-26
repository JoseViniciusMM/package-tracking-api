import { prisma } from '../lib/prisma.js';

export const malhaRepository = {
  buscarUnidadePorCodigo(codigo, db = prisma) {
    return db.unidade.findUnique({ where: { codigo } });
  },

  // Primeiro uma unidade de distribuição no mesmo município; senão, qualquer uma da UF.
  async buscarUnidadeDistribuicao({ municipio, uf }, db = prisma) {
    const noMunicipio = await db.unidade.findFirst({
      where: { tipo: 'distribuicao', uf, municipio: { equals: municipio, mode: 'insensitive' } },
    });
    if (noMunicipio) return noMunicipio;
    return db.unidade.findFirst({ where: { tipo: 'distribuicao', uf }, orderBy: { codigo: 'asc' } });
  },

  buscarRotaEntre(unidadeOrigemId, unidadeDestinoId, db = prisma) {
    return db.rota.findUnique({
      where: { unidadeOrigemId_unidadeDestinoId: { unidadeOrigemId, unidadeDestinoId } },
    });
  },

  buscarRotaComTrechos(id, db = prisma) {
    return db.rota.findUnique({
      where: { id },
      include: {
        unidadeOrigem: true,
        unidadeDestino: true,
        trechos: {
          orderBy: { ordem: 'asc' },
          include: { unidadeOrigem: true, unidadeDestino: true },
        },
      },
    });
  },

  // Média ponderada pelo número de pacotes de cada período e remetente, calculada no banco.
  async tempoObservadoPorTrecho(rotaId, db = prisma) {
    const linhas = await db.$queryRaw`
      SELECT "trechoId"                                              AS "trechoId",
             SUM("pacotesAnalisados")::int                           AS pacotes,
             SUM("tempoMedioHoras" * "pacotesAnalisados")
               / NULLIF(SUM("pacotesAnalisados"), 0)                  AS "tempoMedioHoras",
             SUM("desvioPadraoHoras" * "pacotesAnalisados")
               / NULLIF(SUM("pacotesAnalisados"), 0)                  AS "desvioPadraoHoras",
             SUM("percentualNoPrazo" * "pacotesAnalisados")
               / NULLIF(SUM("pacotesAnalisados"), 0)                  AS "percentualNoPrazo",
             MIN(periodo)                                            AS "primeiroPeriodo",
             MAX(periodo)                                            AS "ultimoPeriodo"
        FROM agregado_trecho
       WHERE "rotaId" = ${rotaId}::uuid
       GROUP BY "trechoId"`;
    return new Map(linhas.map((l) => [l.trechoId, l]));
  },

  listarJanelas(db = prisma) {
    return db.janelaSinal.findMany();
  },
};
