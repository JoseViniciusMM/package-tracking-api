import { z } from 'zod';

const horas = z.number().positive().max(24 * 60);

export const criarRemetenteSchema = z.object({
  razaoSocial: z.string().trim().min(2).max(200),
  // CNPJ ou CPF, só dígitos.
  documento: z.string().regex(/^(\d{11}|\d{14})$/, 'CPF (11) ou CNPJ (14) apenas com dígitos'),
  limiarNotificacaoHoras: z.number().positive().max(240).default(6),
  prazosPorServico: z
    .object({ padrao: horas, expresso: horas })
    .default({ padrao: 120, expresso: 48 }),
});
