import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

// No Prisma 7 a URL do banco sai do schema e fica aqui.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'node prisma/seed.js',
  },
  datasource: {
    url: env('DATABASE_URL'),
  },
});
