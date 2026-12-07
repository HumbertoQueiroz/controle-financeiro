# Imagem da API para o Railway. O contexto de build é a RAIZ do monorepo, não esta pasta:
# o pacote compartilhado e o lockfile moram fora de apps/api.
#
#   docker build -f apps/api/Dockerfile -t controle-api .

FROM node:22-slim

# O Prisma carrega o OpenSSL em tempo de execução, e a imagem slim não o traz — sem ele o
# client falha na primeira consulta, não na subida.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# A mesma versão do `packageManager` do package.json da raiz.
RUN npm install -g pnpm@11.21.0

WORKDIR /app

# Só os manifestos primeiro: a camada de dependências só é refeita quando elas mudam, e não a
# cada linha de código editada.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY packages/shared/package.json packages/shared/package.json

# `--filter ...` instala a API e o que ela usa, sem puxar o React, o Playwright e o resto da web.
RUN pnpm install --frozen-lockfile --filter "@controle/api..."

COPY packages/shared packages/shared
COPY apps/api apps/api

# Gera o client do Prisma e empacota a API em dist/server.js.
RUN pnpm --filter @controle/api build

ENV NODE_ENV=production

# O Railway injeta PORT; a API a lê (veja env.ts).
EXPOSE 3333

# As migrations rodam antes do deploy (railway.json), e não aqui: subir várias réplicas
# aplicando migration ao mesmo tempo seria corrida.
CMD ["node", "apps/api/dist/server.js"]
