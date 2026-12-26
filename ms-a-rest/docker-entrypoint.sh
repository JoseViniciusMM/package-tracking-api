#!/bin/sh
set -e

npx prisma migrate deploy

# --se-vazio: popula só na primeira subida, nunca apaga dados existentes.
if [ "$SEED_ON_START" = "true" ]; then
  node prisma/seed.js --se-vazio
fi

exec node src/server.js
