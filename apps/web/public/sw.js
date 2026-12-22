/*
 * Service worker do app instalável.
 *
 * Guarda só a casca do app (HTML, JS, CSS, ícones), para ele abrir instantâneo e abrir
 * mesmo sem rede. **Nenhum dado financeiro passa por aqui**: a API mora em outro domínio
 * e toda requisição de outra origem é ignorada, então saldo, lançamento e fatura nunca
 * ficam num cache do aparelho, nem depois de sair da conta. Sem rede, o app abre e cada
 * tela mostra o erro de carregamento que já mostraria com a API fora do ar.
 *
 * Mudar VERSAO apaga os caches antigos na ativação. Os arquivos de /assets têm hash no
 * nome, então um deploy novo não precisa disso: o HTML vem sempre da rede primeiro e já
 * aponta para os arquivos novos.
 */

const VERSAO = 'v1';
const CACHE_CASCA = `controle-casca-${VERSAO}`;
const CACHE_ARQUIVOS = `controle-arquivos-${VERSAO}`;

// O HTML do app (sem a landing pré-renderizada), para abrir offline em qualquer rota /app.
const CASCA = '/app.html';
const MAXIMO_DE_ARQUIVOS = 80;

self.addEventListener('install', (evento) => {
  evento.waitUntil(
    caches
      .open(CACHE_CASCA)
      .then((cache) => cache.addAll([CASCA, '/site.webmanifest', '/favicon.svg']))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches
      .keys()
      .then((nomes) =>
        Promise.all(
          nomes
            .filter((nome) => nome !== CACHE_CASCA && nome !== CACHE_ARQUIVOS)
            .map((nome) => caches.delete(nome)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/** Cada deploy deixa os /assets do anterior para trás: corta os mais antigos. */
async function aparar(cache) {
  const chaves = await cache.keys();
  const excesso = chaves.length - MAXIMO_DE_ARQUIVOS;

  for (let indice = 0; indice < excesso; indice += 1) {
    await cache.delete(chaves[indice]);
  }
}

async function guardar(nomeDoCache, requisicao, resposta) {
  // Só resposta completa e da própria origem: um 404 ou um redirecionamento guardado
  // viraria a página offline para sempre.
  if (!resposta.ok || resposta.type !== 'basic') return;

  const cache = await caches.open(nomeDoCache);
  await cache.put(requisicao, resposta.clone());

  if (nomeDoCache === CACHE_ARQUIVOS) await aparar(cache);
}

/** Navegação: rede primeiro, para o HTML nunca ficar velho; sem rede, a casca guardada. */
async function navegar(requisicao) {
  try {
    const resposta = await fetch(requisicao);
    const caminho = new URL(requisicao.url).pathname;

    // Só as rotas do app renovam a casca; a landing e os termos têm outro HTML.
    if (caminho.startsWith('/app')) await guardar(CACHE_CASCA, CASCA, resposta);

    return resposta;
  } catch {
    return (await caches.match(requisicao)) ?? (await caches.match(CASCA)) ?? Response.error();
  }
}

/** Arquivo com hash no nome: nunca muda, então o cache responde sem ir à rede. */
async function arquivoImutavel(requisicao) {
  const guardado = await caches.match(requisicao);

  if (guardado) return guardado;

  const resposta = await fetch(requisicao);
  await guardar(CACHE_ARQUIVOS, requisicao, resposta);

  return resposta;
}

/** Ícones e manifesto: responde do cache e atualiza por trás. */
async function atualizarPorTras(requisicao) {
  const guardado = await caches.match(requisicao);
  const daRede = fetch(requisicao)
    .then(async (resposta) => {
      await guardar(CACHE_CASCA, requisicao, resposta);
      return resposta;
    })
    .catch(() => guardado ?? Response.error());

  return guardado ?? daRede;
}

self.addEventListener('fetch', (evento) => {
  const { request: requisicao } = evento;
  const url = new URL(requisicao.url);

  // A API e qualquer outra origem passam direto, sem cache: ver o comentário do topo.
  if (requisicao.method !== 'GET' || url.origin !== self.location.origin) return;

  if (requisicao.mode === 'navigate') {
    evento.respondWith(navegar(requisicao));
  } else if (url.pathname.startsWith('/assets/')) {
    evento.respondWith(arquivoImutavel(requisicao));
  } else if (/\.(png|svg|webmanifest|ico)$/.test(url.pathname)) {
    evento.respondWith(atualizarPorTras(requisicao));
  }
});
