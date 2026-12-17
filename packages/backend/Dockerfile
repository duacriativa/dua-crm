FROM node:18-slim

RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ffmpeg && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
COPY prisma ./prisma
RUN npm install --legacy-peer-deps --include=dev

COPY . .
RUN npm run build
RUN ls -la dist/main.js

# Aplica somente a migration do briefing (SQL idempotente: CREATE TABLE/INDEX
# IF NOT EXISTS) antes de subir. Nao usar prisma migrate deploy: as migrations
# deste repo sao aplicadas manualmente e nao ha migration_lock.toml.
CMD ["sh", "-c", "npx prisma db execute --file prisma/migrations/20261217000001_add_briefings/migration.sql --schema prisma/schema.prisma && node dist/main"]
