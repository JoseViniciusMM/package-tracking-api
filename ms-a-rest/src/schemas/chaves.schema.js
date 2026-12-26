import { z } from 'zod';

export const criarChaveSchema = z.object({
  nome: z.string().trim().min(1).max(100),
  escopo: z.enum(['leitura', 'leitura_escrita']).default('leitura_escrita'),
});
