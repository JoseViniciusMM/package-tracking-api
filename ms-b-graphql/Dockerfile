FROM node:24-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY prisma ./prisma
COPY prisma.config.js ./
# O generate não acessa o banco, mas o prisma.config.js exige a variável.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build npx prisma generate

COPY . .

ENV NODE_ENV=production
EXPOSE 4000

CMD ["sh", "docker-entrypoint.sh"]
