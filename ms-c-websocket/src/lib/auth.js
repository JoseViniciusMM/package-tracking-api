import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { prisma } from './prisma.js';
import { env } from '../config/env.js';

// BetterAuth com sessão persistida no Postgres (não JWT): revogar a sessão vale
// na hora para os três microserviços, que leem a mesma tabela.
export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: 'postgresql' }),
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  basePath: '/api/auth',
  trustedOrigins: env.CORS_ORIGIN === '*' ? [env.BETTER_AUTH_URL] : env.CORS_ORIGIN.split(','),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
  },
  user: {
    additionalFields: {
      // input: false impede que alguém se cadastre já como operador.
      role: { type: 'string', defaultValue: 'remetente', input: false },
    },
  },
  advanced: {
    // Ids UUID também nas tabelas do BetterAuth (RFP seção 9).
    database: { generateId: 'uuid' },
  },
});
