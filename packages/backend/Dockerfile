FROM node:18-slim

RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ffmpeg && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
COPY prisma ./prisma
RUN npm install --legacy-peer-deps --include=dev

COPY . .
RUN npm run build
RUN ls -la dist/main.js

# Aplica somente migrations idempotentes (CREATE TABLE/INDEX/ADD COLUMN
# IF NOT EXISTS) antes de subir, com limite de tempo e sem travar o backend:
# uma falha aqui nao pode derrubar o CRM inteiro (502 em todas as telas).
# A de companyName entrou no PR #106 sem ser aplicada em producao e a ficha
# do contato (que busca todos os campos) quebrava com "Contato nao encontrado".
# Nao usar prisma migrate deploy: as migrations deste repo sao aplicadas
# manualmente e nao ha migration_lock.toml.
CMD ["sh", "-c", "timeout 60 npx prisma db execute --file prisma/migrations/20261217000001_add_briefings/migration.sql --schema prisma/schema.prisma || echo '[briefing] migration nao aplicada na subida, seguindo com o backend'; timeout 60 npx prisma db execute --file prisma/migrations/20261222000001_contact_company_name/migration.sql --schema prisma/schema.prisma || echo '[companyName] migration nao aplicada na subida, seguindo com o backend'; exec node dist/main"]
