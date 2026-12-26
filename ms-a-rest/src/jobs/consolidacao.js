import { prisma } from '../lib/prisma.js';
import { env } from '../config/env.js';

const DIA = 86_400_000;

/**
 * Consolida o tempo realizado de cada trecho em agregado_trecho, por dia e
 * remetente (RFP 8.5).
 *
 * Todo o cálculo é feito no Postgres, num único INSERT ... SELECT. A partida
 * de um trecho é o primeiro "saiu_da_unidade" na unidade de origem; a chegada é
 * o primeiro "chegou_em_unidade" na unidade de destino.
 *
 * Idempotente: (trechoId, periodo, remetenteId) é único e o ON CONFLICT regrava
 * o mesmo valor, então rodar de novo não duplica nada.
 *
 * Períodos fora da retenção ficam "fechados" e não são recalculados. Por isso
 * os eventos detalhados desses períodos podem ser apagados sem perder o
 * agregado.
 *
 * Nunca roda dentro de uma requisição HTTP: é chamada pelo worker, pelo seed e
 * por scripts/consolidar.js.
 */
export async function consolidar({ agora = new Date(), purgar = false } = {}) {
  const limiteRetencao = new Date(agora - env.RETENCAO_EVENTOS_DIAS * DIA);

  const agregados = await prisma.$executeRaw`
    WITH partidas AS (
      SELECT "pacoteId", "unidadeId", MIN("ocorridoEm") AS em
        FROM evento WHERE tipo = 'saiu_da_unidade' AND aplicado
       GROUP BY 1, 2
    ), chegadas AS (
      SELECT "pacoteId", "unidadeId", MIN("ocorridoEm") AS em
        FROM evento WHERE tipo = 'chegou_em_unidade' AND aplicado
       GROUP BY 1, 2
    ), amostras AS (
      SELECT t.id AS "trechoId", t."rotaId", p."remetenteId", t."tempoMedioHoras" AS planejado,
             (pa.em AT TIME ZONE 'UTC')::date AS periodo,
             EXTRACT(EPOCH FROM (ch.em - pa.em)) / 3600.0 AS horas
        FROM pacote p
        JOIN trecho t    ON t."rotaId" = p."rotaId"
        JOIN partidas pa ON pa."pacoteId" = p.id AND pa."unidadeId" = t."unidadeOrigemId"
        JOIN chegadas ch ON ch."pacoteId" = p.id AND ch."unidadeId" = t."unidadeDestinoId"
       WHERE ch.em > pa.em
    )
    INSERT INTO agregado_trecho
      (id, "rotaId", "trechoId", "remetenteId", periodo, "pacotesAnalisados", "tempoMedioHoras",
       "desvioPadraoHoras", "percentualNoPrazo", fechado, "atualizadoEm")
    SELECT gen_random_uuid(), "rotaId", "trechoId", "remetenteId", periodo,
           COUNT(*), AVG(horas), COALESCE(STDDEV_SAMP(horas), 0),
           100.0 * AVG(CASE WHEN horas <= planejado THEN 1 ELSE 0 END),
           periodo < (${limiteRetencao}::timestamptz AT TIME ZONE 'UTC')::date,
           now()
      FROM amostras
     GROUP BY "rotaId", "trechoId", "remetenteId", periodo
    ON CONFLICT ("trechoId", periodo, "remetenteId") DO UPDATE SET
      "pacotesAnalisados" = EXCLUDED."pacotesAnalisados",
      "tempoMedioHoras"   = EXCLUDED."tempoMedioHoras",
      "desvioPadraoHoras" = EXCLUDED."desvioPadraoHoras",
      "percentualNoPrazo" = EXCLUDED."percentualNoPrazo",
      fechado             = EXCLUDED.fechado,
      "atualizadoEm"      = now()
    WHERE agregado_trecho.fechado = false`;

  // Retenção: só eventos de pacotes encerrados e anteriores ao limite.
  let eventosRemovidos = 0;
  if (purgar) {
    eventosRemovidos = await prisma.$executeRaw`
      DELETE FROM evento e
       USING pacote p
       WHERE e."pacoteId" = p.id
         AND p.estado IN ('entregue', 'devolvido', 'cancelado')
         AND e."ocorridoEm" < ${limiteRetencao}`;
  }

  return { agregadosGravados: agregados, eventosRemovidos, limiteRetencao: limiteRetencao.toISOString() };
}
