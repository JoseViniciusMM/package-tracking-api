import { prisma } from '../lib/prisma.js';
import { malhaRepository } from '../repositories/malha.repository.js';
import { acompanhamentoRepository } from '../repositories/acompanhamento.repository.js';
import { recalcularPrevisao } from '../services/previsao.service.js';

const HORA = 3_600_000;
const LOTE = 500;
const horasEntre = (a, b) => Math.round(((a - b) / HORA) * 100) / 100;

/**
 * Detecção de ausência de sinal (RFP 8.3).
 *
 * É feita por varredura periódica, e não em reação a um evento, porque o evento
 * que dispararia a detecção é justamente o que não chegou.
 *
 * Só estados com janela configurada entram na varredura. Estados terminais não
 * têm janela, então pacotes encerrados nunca são varridos.
 *
 * Cada pacote tem no máximo uma ocorrência de sinal aberta (chaveAberta única).
 * Passado o segundo limite, essa mesma ocorrência é promovida de "parado" para
 * "extravio_suspeito".
 */
export async function varrer(agora = new Date()) {
  const resumo = { parados: 0, promovidosExtravio: 0, atrasos: 0, previsoesRecalculadas: 0 };
  const janelas = await malhaRepository.listarJanelas();

  for (const janela of janelas) {
    const limiteParado = new Date(agora - janela.horasParado * HORA);
    const limiteExtravio = new Date(agora - janela.horasExtravio * HORA);

    let cursor;
    for (;;) {
      const pacotes = await prisma.pacote.findMany({
        where: {
          servico: janela.servico,
          estado: janela.estado,
          OR: [
            { ultimoEventoEm: { lt: limiteParado } },
            { ultimoEventoEm: null, despachadoEm: { lt: limiteParado } },
          ],
        },
        orderBy: { id: 'asc' },
        take: LOTE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      if (!pacotes.length) break;
      cursor = pacotes.at(-1).id;

      for (const pacote of pacotes) {
        const semSinalDesde = pacote.ultimoEventoEm ?? pacote.despachadoEm;
        const horasSemSinal = horasEntre(agora, semSinalDesde);
        const chaveAberta = `${pacote.id}:sem_sinal`;
        const extravio = semSinalDesde < limiteExtravio;
        const descricao = extravio
          ? `Sem sinal há ${horasSemSinal}h em "${pacote.estado}" (limite de extravio: ${janela.horasExtravio}h)`
          : `Sem sinal há ${horasSemSinal}h em "${pacote.estado}" (limite: ${janela.horasParado}h)`;

        if (extravio) {
          const { count } = await prisma.ocorrencia.updateMany({
            where: { chaveAberta, tipo: 'parado' },
            data: { tipo: 'extravio_suspeito', promovidaEm: agora, horasSemSinal, descricao },
          });
          resumo.promovidosExtravio += count;
        }

        const abriu = await acompanhamentoRepository.abrirOcorrencia({
          pacoteId: pacote.id,
          tipo: extravio ? 'extravio_suspeito' : 'parado',
          descricao,
          chaveAberta,
          estadoPacote: pacote.estado,
          horasSemSinal,
          abertaEm: agora,
        });

        if (abriu) {
          if (extravio) resumo.promovidosExtravio++;
          else resumo.parados++;
          // Ocorrência aberta é um dos gatilhos de recálculo da previsão (RFP 8.4).
          if (await recalcularPrevisao(pacote, 'ocorrencia_aberta', { agora, referencia: agora })) {
            resumo.previsoesRecalculadas++;
          }
        } else {
          await prisma.ocorrencia.updateMany({ where: { chaveAberta }, data: { horasSemSinal } });
        }
      }
    }
  }

  resumo.atrasos = await abrirAtrasosRelevantes(agora);
  return resumo;
}

// A previsão vigente de cada pacote vem do próprio banco (LATERAL), sem trazer o histórico para a aplicação.
async function abrirAtrasosRelevantes(agora) {
  const candidatos = await prisma.$queryRaw`
    SELECT p.id, p.estado::text AS estado, p."prazoEntregaEm", pv."entregaPrevista"
      FROM pacote p
      LEFT JOIN LATERAL (
        SELECT "entregaPrevista" FROM previsao
         WHERE "pacoteId" = p.id
         ORDER BY "calculadaEm" DESC, id DESC
         LIMIT 1
      ) pv ON true
     WHERE p.estado NOT IN ('entregue', 'devolvido', 'cancelado')
       AND (p."prazoEntregaEm" < ${agora} OR pv."entregaPrevista" > p."prazoEntregaEm")
       AND NOT EXISTS (
         SELECT 1 FROM ocorrencia o
          WHERE o."pacoteId" = p.id AND o.tipo = 'atraso_relevante' AND o."encerradaEm" IS NULL)`;

  let abertas = 0;
  for (const c of candidatos) {
    const vencido = c.prazoEntregaEm < agora;
    const abriu = await acompanhamentoRepository.abrirOcorrencia({
      pacoteId: c.id,
      tipo: 'atraso_relevante',
      descricao: vencido
        ? `Prazo contratado (${c.prazoEntregaEm.toISOString()}) vencido sem entrega`
        : `Previsão (${c.entregaPrevista.toISOString()}) passou do prazo contratado (${c.prazoEntregaEm.toISOString()})`,
      chaveAberta: `${c.id}:atraso`,
      estadoPacote: c.estado,
      abertaEm: agora,
    });
    if (abriu) abertas++;
  }
  return abertas;
}
