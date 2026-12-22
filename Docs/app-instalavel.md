# App instalável (PWA)

O front é um web app instalável: no Android, no iPhone e no computador ele vai para a tela
inicial com ícone próprio e abre em tela cheia, sem a barra do navegador. Não há loja nem
build nativo. É o mesmo site da Vercel.

## Peças

| Arquivo                                               | Papel                                                                     |
| ----------------------------------------------------- | ------------------------------------------------------------------------- |
| `apps/web/public/site.webmanifest`                    | Nome, ícones, cor, `start_url: /app` e atalhos (A pagar, Cartões, Grupos) |
| `apps/web/public/icone-*.png`, `apple-touch-icon.png` | Ícones PNG, gerados por `pnpm --filter @controle/web icones`              |
| `apps/web/public/sw.js`                               | Service worker: guarda a casca do app para abrir rápido e offline         |
| `apps/web/src/lib/instalacao.ts`                      | Registra o service worker e captura o convite de instalação do navegador  |
| `apps/web/src/components/instalar-app.tsx`            | Cartão "Instalar o app" em Minha conta                                    |
| `apps/web/index.html`                                 | `apple-touch-icon`, metas do iOS e `viewport-fit=cover`                   |

A marca é o ícone do Peculium (o "P" em degradê índigo → magenta), e o `favicon.svg` é a
fonte única dela. O `scripts/gerar-icones.mts` renderiza dele, com o Chromium do Playwright
(o mesmo dos testes e2e), os PNGs do app e o `og-image.png`. Ao mudar o favicon, rode
`pnpm --filter @controle/web icones` de novo. Na interface, o componente `Marca`
(`components/ui/marca.tsx`) mostra o ícone e o nome juntos.

## O que o service worker guarda, e o que não guarda

**Guarda só código e casca:** o HTML do app (`/app.html`), os arquivos de `/assets` (que têm
hash no nome e nunca mudam), os ícones e o manifesto.

**Nunca guarda dado financeiro.** A API mora em outro domínio, e o service worker deixa
passar direto toda requisição de outra origem e todo método que não seja `GET`. Saldo,
lançamento e fatura não ficam em cache no aparelho, nem depois de sair da conta. Sem rede, o
app abre e cada tela mostra o erro de carregamento de sempre. Não há modo offline de
dados, e isso é deliberado: num celular compartilhado ou perdido, o que fica no aparelho é
só o código, que já é público.

Estratégias:

- **Navegação**: rede primeiro, para o HTML nunca ficar velho depois de um deploy. Sem
  rede, responde a casca guardada.
- **`/assets/*`**: cache primeiro. O cache é aparado em 80 arquivos, porque cada deploy
  deixa os do anterior para trás.
- **Ícones e manifesto**: responde do cache e atualiza por trás.

Mudar `VERSAO` em `sw.js` apaga todos os caches antigos na ativação. Um deploy comum não
precisa disso.

O registro só acontece no build de produção (`MODE === 'production'`). No `vite dev`, o
service worker guardaria os módulos do servidor de desenvolvimento e esconderia as
alterações. Não use `PROD` para isso: o `.env` da raiz traz `NODE_ENV=development`, e com
ele o `PROD` sai falso até no `vite build` local.

## A casca `app.html`

O `prerender.mts` grava, além das páginas públicas, um `dist/app.html` com o HTML cru, sem a
landing dentro. O `vercel.json` reescreve para ele toda rota que não é arquivo. Antes, as
rotas do app recebiam o `index.html` da landing pré-renderizada, e cada abertura pintava a
landing até o React montar a tela certa. No app instalado, isso era abrir pela landing.

O `/sw.js` sai com `Cache-Control: no-cache` (em `vercel.json`): sem isso, a CDN poderia
segurar um service worker velho, e a correção de um defeito nele demoraria a chegar.

## Instalação por sistema

- **Chrome, Edge e Android**: o navegador dispara `beforeinstallprompt`. O app guarda esse
  evento e o cartão de Minha conta mostra o botão **Instalar**.
- **iPhone e iPad**: não há esse evento. O cartão ensina o caminho Compartilhar → Adicionar à
  Tela de Início.
- **Já instalado** (`display-mode: standalone`): o cartão some.

## Como conferir

O `vite preview` serve o build com o service worker:

```bash
VITE_API_URL=http://localhost:4000 pnpm --filter @controle/web build
pnpm --filter @controle/web preview --port 4173
```

No DevTools, em **Application**, confira o **Manifest** (sem avisos de ícone) e o
**Service Workers** (ativo). O `preview` não reproduz a reescrita para `app.html` da
Vercel. Lá, confira em produção que `/app` devolve HTML sem o texto da landing.

A API só libera CORS para a `APP_URL`, então no `preview` (porta 4173) o login falha. Para
testar dados, use o `pnpm dev`.
