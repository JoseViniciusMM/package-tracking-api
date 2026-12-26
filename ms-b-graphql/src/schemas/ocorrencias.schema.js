import { z } from 'zod';
import { cursor, primeiros } from './consultas.schema.js';

const TIPOS = ['parado', 'atraso_relevante', 'extravio_suspeito', 'rota_divergente', 'evento_inconsistente'];

export const listarOcorrenciasSchema = z.object({
  tipo: z.enum(TIPOS).optional(),
  aberta: z.boolean().optional(),
  primeiros: primeiros(20),
  cursor,
});

export const encerrarOcorrenciaSchema = z.object({
  id: z.uuid('id deve ser um UUID'),
  justificativa: z.string().trim().min(5, 'justificativa com pelo menos 5 caracteres').max(500),
});
