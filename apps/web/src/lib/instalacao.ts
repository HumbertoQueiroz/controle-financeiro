import { useEffect, useState } from 'react';

/**
 * Instalação do app (PWA): registro do service worker e o convite para instalar.
 *
 * O service worker só é registrado no build de produção. No `vite dev` ele guardaria a
 * casca e os módulos do servidor de desenvolvimento, e uma alteração no código passaria a
 * não aparecer até limpar o cache do navegador — o tipo de defeito que custa uma tarde.
 *
 * Pelo `MODE`, e não pelo `PROD`: o `.env` da raiz traz `NODE_ENV=development`, o Vite o
 * herda e o `PROD` sai falso até no `vite build` — o service worker sumia do build local.
 */
export function registrarServiceWorker() {
  if (import.meta.env.MODE !== 'production' || !('serviceWorker' in navigator)) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Sem service worker o app funciona igual, só não abre offline: não vale um erro na tela.
    });
  });
}

/** O evento que o Chrome, o Edge e o Android disparam quando o app pode ser instalado. */
type EventoDeInstalacao = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

let eventoGuardado: EventoDeInstalacao | null = null;
const ouvintes = new Set<() => void>();

function avisar() {
  ouvintes.forEach((ouvinte) => ouvinte());
}

// Ouvido desde o carregamento do módulo: o evento sai uma vez, logo no início, e se perde
// se a tela que oferece a instalação ainda não estiver montada.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (evento) => {
    evento.preventDefault();
    eventoGuardado = evento as EventoDeInstalacao;
    avisar();
  });

  window.addEventListener('appinstalled', () => {
    eventoGuardado = null;
    avisar();
  });
}

export function estaInstalado(): boolean {
  if (typeof window === 'undefined') return false;

  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    // Safari do iOS não conhece o display-mode: usa esta propriedade própria.
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** iPhone e iPad não têm botão de instalar: só "Compartilhar → Adicionar à Tela de Início". */
export function ehIos(): boolean {
  if (typeof navigator === 'undefined') return false;

  return (
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    // iPad com iPadOS 13+ se apresenta como Mac, mas tem tela de toque.
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export type SituacaoDaInstalacao = 'instalado' | 'pode-instalar' | 'ios' | 'indisponivel';

export function useInstalacao() {
  const [, atualizar] = useState(0);

  useEffect(() => {
    const ouvinte = () => atualizar((valor) => valor + 1);

    ouvintes.add(ouvinte);

    return () => {
      ouvintes.delete(ouvinte);
    };
  }, []);

  const situacao: SituacaoDaInstalacao = estaInstalado()
    ? 'instalado'
    : eventoGuardado
      ? 'pode-instalar'
      : ehIos()
        ? 'ios'
        : 'indisponivel';

  const instalar = async () => {
    const evento = eventoGuardado;

    if (!evento) return;

    await evento.prompt();
    await evento.userChoice;
    // O evento só pode ser usado uma vez, aceito ou recusado.
    eventoGuardado = null;
    avisar();
  };

  return { situacao, instalar };
}
