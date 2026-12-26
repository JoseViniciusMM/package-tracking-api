import 'dotenv/config';
import { z } from 'zod';

// Validada na subida: configuração faltando derruba o processo antes de atender requisições.
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  CORS_ORIGIN: z.string().default('*'),

  DATABASE_URL: z.string().min(1),

  // O mesmo segredo do MS-A: é ele que assina o cookie de sessão do BetterAuth.
  BETTER_AUTH_SECRET: z.string().min(32, 'use pelo menos 32 caracteres'),
  BETTER_AUTH_URL: z.url().default('http://localhost:3000'),

  // Usados pelo seed, que passa pela mesma ingestão de eventos do MS-A.
  TOLERANCIA_RELOGIO_SEGUNDOS: z.coerce.number().int().nonnegative().default(300),
  LIMITE_ATRASO_CHEGADA_HORAS: z.coerce.number().positive().default(6),
  RETENCAO_EVENTOS_DIAS: z.coerce.number().int().positive().default(180),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Variáveis de ambiente inválidas:', z.flattenError(parsed.error).fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
