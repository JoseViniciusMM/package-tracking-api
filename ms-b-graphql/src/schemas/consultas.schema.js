import { z } from 'zod';

// Entrada das queries GraphQL. O schema GraphQL garante tipo e obrigatoriedade;
// as regras finas (faixas, formatos) ficam aqui, alinhadas às do MS-A.
const ESTADOS = [
  'criado', 'coletado', 'em_transito', 'em_unidade', 'saiu_para_entrega',
  'entregue', 'tentativa_frustrada', 'devolvido', 'extraviado', 'cancelado',
];

export const primeiros = (padrao) => z.number().int().min(1).max(100).default(padrao);
export const cursor = z.string().min(1).optional();
const codigoRastreio = z.string().regex(/^[A-Z]{2}\d{9}[A-Z]{2}$/, 'código de rastreio no formato AA000000000BR');

export const buscarPacoteSchema = z.object({ codigoRastreio });

export const listarPacotesSchema = z.object({
  estado: z.enum(ESTADOS).optional(),
  remetenteId: z.uuid('remetenteId deve ser um UUID').optional(),
  ufDestino: z.string().regex(/^[A-Z]{2}$/, 'UF com duas letras maiúsculas').optional(),
  despachadoDe: z.date().optional(),
  despachadoAte: z.date().optional(),
  atrasados: z.boolean().optional(),
  semSinalHa: z.number().int().min(1).max(24 * 365).optional(),
  primeiros: primeiros(20),
  cursor,
});

export const linhaDoTempoSchema = z.object({
  codigoRastreio,
  primeiros: primeiros(50),
  cursor,
});

export const paginaEventosSchema = z.object({
  primeiros: primeiros(50),
  cursor,
});
