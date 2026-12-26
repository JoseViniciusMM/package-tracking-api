import { z } from 'zod';

// Instante com fuso obrigatório (Z ou ±hh:mm): sem fuso, "14:32" é ambíguo.
export const instante = z.iso.datetime({ offset: true, message: 'use ISO 8601 com fuso, ex.: 2026-09-15T14:32:07.412Z' });

export const instanteData = instante.transform((s) => new Date(s));

export const uf = z.string().regex(/^[A-Z]{2}$/, 'UF com duas letras maiúsculas');

export const codigoRastreioParams = z.object({
  codigo: z.string().regex(/^[A-Z]{2}\d{9}[A-Z]{2}$/, 'código de rastreio no formato AA000000000BR'),
});

export const idParams = z.object({ id: z.uuid('id deve ser um UUID') });

export const paginacaoQuery = z.object({
  limite: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).optional(),
});
