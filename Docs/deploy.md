# Deploy: API no Railway, web na Vercel

A API sobe no **Railway** (imagem Docker + Postgres gerenciado) e o front na **Vercel** (build estático, pré-renderizado). Os arquivos de configuração já estão no repositório:

| Arquivo                           | Para quê                                                                                                          |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `apps/api/Dockerfile`             | Imagem da API. O contexto de build é a **raiz** do monorepo.                                                      |
| `railway.json`                    | Usa o Dockerfile, roda as migrations antes do deploy e checa `/health`.                                           |
| `apps/api/scripts/build.mjs`      | Empacota a API em `dist/server.js` com esbuild (veja abaixo).                                                     |
| `vercel.json`                     | Comandos de build, fallback de SPA, cache e cabeçalhos de segurança.                                              |
| `.dockerignore` / `.vercelignore` | Deixam de fora `docker-container/` (o banco de dev é commitado e tem centenas de MB), testes e a pasta `.claude`. |

## Por que a API é empacotada

`packages/shared` é consumido como **código-fonte TypeScript** (`main: ./src/index.ts`), o que funciona em dev com `tsx`, mas não com `node dist/server.js`. O `build.mjs` embute o `shared` no bundle e deixa as demais dependências externas. Por isso o `prisma` está em `dependencies` (o client é gerado no build e as migrations rodam no deploy).

## 1. Railway (API)

1. **Novo projeto → Deploy from GitHub repo**, apontando para a **raiz** do repositório. O `railway.json` já escolhe o Dockerfile; não defina Root Directory.
2. **Adicione o plugin PostgreSQL** ao projeto.
3. No serviço da API, em **Variables**:

| Variável          | Valor                                                                                                                               |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`        | `production`                                                                                                                        |
| `DATABASE_URL`    | `${{Postgres.DATABASE_URL}}` (referência ao plugin)                                                                                 |
| `JWT_SECRET`      | 32+ caracteres aleatórios — `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`                        |
| `COOKIE_SECRET`   | outro valor aleatório, 32+ caracteres                                                                                               |
| `APP_URL`         | endereço público do front (ex.: `https://app.seudominio.com`), **sem** barra no fim                                                 |
| `COOKIE_SAMESITE` | `lax` com domínio próprio; `none` sem ele (veja a próxima seção)                                                                    |
| `RESEND_API_KEY`  | chave do Resend, para os e-mails de confirmação e de senha. Sem ela ninguém recebe o link, e o cadastro aberto fica sem como entrar |
| `EMAIL_DE`        | remetente. Padrão `Peculium <nao-responda@mail.devhumbertoqueiroz.com.br>`; o domínio precisa estar verificado no Resend            |
| `TZ_APP`          | fuso em que o app decide o "hoje" (conta atrasada, avisos). Padrão `America/Sao_Paulo`; só defina para outro fuso IANA              |

O Railway injeta `PORT` sozinho — a API a lê. **Não** defina `API_PORT`.

4. **Deploy.** Antes de subir a nova versão o Railway roda o `preDeployCommand` do `railway.json`, `pnpm --filter @controle/api db:release`: aplica as migrations uma única vez, mesmo com várias réplicas, e depois roda o seed. Se a migration falhar, o deploy não troca de versão. É um script só porque o Railway aceita um comando e não o passa por shell: um `&&` escrito direto ali chegava como argumento do primeiro comando, e o seed nunca rodava.
5. **O admin nasce no primeiro deploy.** O seed roda em todo deploy e é idempotente: cria o admin só se a conta de `ADMIN_EMAIL` ainda não existir, e nos deploys seguintes só imprime "Admin já existe". Defina `ADMIN_EMAIL` (e, se quiser, `ADMIN_NAME`) **antes** do primeiro deploy: sem ela, o seed cria `admin@controle.local`.

   Sem `ADMIN_PASSWORD`, a senha é gerada e impressa **uma vez**, no log de pre-deploy do Railway (**Deployments → o deploy → Pre-deploy**). Ela obriga a troca no primeiro acesso, então o que ficou no log deixa de valer assim que o admin entra. Rodar o seed no deploy evita abrir o banco para a internet ou registrar chave SSH só para isso.

6. Confira `https://<api>/health` — deve responder 200.

A API roda com `trustProxy` em produção: o IP gravado no registro de consentimento (LGPD) é o do cliente, não o do proxy do Railway.

## 2. Vercel (web)

1. **Add New → Project**, importando o mesmo repositório. **Root Directory = raiz do repositório** (não `apps/web`): o build lê `Docs/legal` pelo alias `@legal` e o `pnpm-lock.yaml` está na raiz.
2. O `vercel.json` já define Install, Build e Output Directory. Não sobrescreva no painel.
3. Em **Environment Variables**:

| Variável       | Valor                                                                                  |
| -------------- | -------------------------------------------------------------------------------------- |
| `VITE_API_URL` | endereço público da API (ex.: `https://api.seudominio.com`). **Obrigatória em build.** |
| `SITE_URL`     | endereço público do front; vai nas URLs canônicas e no `sitemap.xml`                   |

`VITE_API_URL` entra no bundle em **tempo de build**: mudar o valor exige um novo deploy. O build **falha de propósito** se ela faltar, em vez de publicar um front apontando para `localhost`.

4. Deploy. O build roda `tsc`, o bundle do cliente, o bundle SSR e o pré-renderizador (`/`, `/termos`, `/privacidade`, `sitemap.xml`).

## 3. Cookie de sessão: o ponto que quebra o login

O cookie `controle_sessao` é `httpOnly`. O navegador só o envia se a API e o front forem considerados o **mesmo site**.

- **Recomendado — domínio próprio.** Front em `app.seudominio.com` e API em `api.seudominio.com`: são o mesmo _site_ (mesmo domínio registrável), então `COOKIE_SAMESITE=lax` funciona e a proteção contra CSRF continua valendo. Aponte os domínios nos painéis da Vercel e do Railway.
- **Sem domínio próprio** (`*.vercel.app` + `*.up.railway.app`): são sites diferentes, e o cookie só viaja com `COOKIE_SAMESITE=none` (o flag `Secure` é forçado, exige HTTPS). Isso tem custo: perde a defesa de `SameSite` contra CSRF e o **Safari/ITP e navegadores com bloqueio de cookie de terceiros recusam o cookie** — o sintoma é "faz login, a próxima tela volta para o login". Serve para demonstração, não para uso real.

O CORS da API libera **uma única origem**, a `APP_URL`. Se o login responde mas toda chamada seguinte falha, confira primeiro se `APP_URL` bate exatamente com a origem do front (esquema, host, sem barra final).

## 4. Testar a imagem localmente

```powershell
docker build -f apps/api/Dockerfile -t controle-api .
```

Para subir, passe as variáveis acima e um `DATABASE_URL` alcançável de dentro do container (`host.docker.internal` no Docker Desktop). Rode as migrations com `pnpm db:deploy` apontando para esse banco antes do primeiro start.

## 5. Antes de abrir para usuários reais

O deploy técnico não torna o sistema publicável. Faltam, e estão listadas nos respectivos documentos:

- [`seo.md`](seo.md) — trocar `SITE_URL` pelo domínio real.
- [`lgpd.md`](lgpd.md) — revisão jurídica dos Termos e da Política, contato do encarregado (DPO) e política de backup. O Postgres gerenciado do Railway tem backup próprio, que também é cópia de dado pessoal e precisa de prazo de retenção definido.
