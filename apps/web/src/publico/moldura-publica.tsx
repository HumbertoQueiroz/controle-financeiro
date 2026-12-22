import type { ReactNode } from 'react';
import { Marca } from '@/components/ui/marca';
import { cn } from '@/lib/utils';
import { EMAIL_DE_SUPORTE, linkDeSuporte } from './contato';

/**
 * Cabeçalho e rodapé das páginas públicas (início, quem somos, suporte, documentos legais).
 *
 * Markup puro, sem hook: estas páginas são pré-renderizadas no build e precisam existir
 * inteiras no HTML, antes de qualquer JavaScript. Por isso os links são `<a href>` e não
 * `<Link>`: o roteador não existe quando o HTML estático é gerado.
 */
export type PaginaPublica = 'inicio' | 'quem-somos' | 'suporte' | 'documento';

const MENU: { pagina: PaginaPublica; rotulo: string; href: string }[] = [
  { pagina: 'inicio', rotulo: 'Início', href: '/' },
  { pagina: 'quem-somos', rotulo: 'Quem somos', href: '/quem-somos' },
  { pagina: 'suporte', rotulo: 'Suporte', href: '/suporte' },
];

export function MolduraPublica({ atual, children }: { atual: PaginaPublica; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-fundo">
      <header className="sticky top-0 z-10 border-b border-borda bg-fundo/90 backdrop-blur">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-1 px-5 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <div className="flex items-center justify-between gap-4">
            <a href="/" className="inline-flex min-h-11 items-center" aria-label="Peculium, início">
              <Marca tamanho={28} />
            </a>

            {/* No celular o "Entrar" fica ao lado da marca; o menu desce para a linha de baixo. */}
            <a
              href="/entrar"
              className="inline-flex min-h-11 items-center rounded-padrao px-4 text-sm font-medium text-texto transition-colors hover:bg-superficie-2 sm:hidden"
            >
              Entrar
            </a>
          </div>

          <nav aria-label="Páginas" className="flex items-center gap-1 sm:gap-2">
            {MENU.map((item) => (
              <a
                key={item.pagina}
                href={item.href}
                aria-current={item.pagina === atual ? 'page' : undefined}
                className={cn(
                  'inline-flex min-h-11 items-center rounded-padrao px-3 text-sm transition-colors hover:bg-superficie-2 hover:text-texto',
                  item.pagina === atual ? 'font-semibold text-destaque' : 'text-texto-suave',
                )}
              >
                {item.rotulo}
              </a>
            ))}

            <a
              href="/entrar"
              className="ml-2 hidden min-h-11 items-center rounded-padrao border border-borda px-4 text-sm font-medium text-texto transition-colors hover:border-texto-suave hover:bg-superficie-2 sm:inline-flex"
            >
              Entrar
            </a>
          </nav>
        </div>
      </header>

      <main className="flex flex-1 flex-col">{children}</main>

      <footer className="border-t border-borda">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-5 py-10 sm:flex-row sm:justify-between">
          <div className="flex max-w-xs flex-col gap-2">
            <Marca tamanho={24} className="text-sm" />
            <p className="text-xs leading-relaxed text-texto-suave">
              Não movimentamos dinheiro nem acessamos sua conta bancária. O Peculium é um caderno de
              anotações financeiras.
            </p>
          </div>

          <nav aria-label="Rodapé" className="flex flex-col gap-1 text-sm">
            {MENU.map((item) => (
              <a
                key={item.pagina}
                href={item.href}
                className="inline-flex min-h-11 items-center text-texto-suave transition-colors hover:text-texto"
              >
                {item.rotulo}
              </a>
            ))}
          </nav>

          <nav aria-label="Documentos" className="flex flex-col gap-1 text-sm">
            <a
              href="/termos"
              className="inline-flex min-h-11 items-center text-texto-suave transition-colors hover:text-texto"
            >
              Termos de Uso
            </a>
            <a
              href="/privacidade"
              className="inline-flex min-h-11 items-center text-texto-suave transition-colors hover:text-texto"
            >
              Política de Privacidade
            </a>
            <a
              href={linkDeSuporte()}
              className="inline-flex min-h-11 items-center break-all text-texto-suave transition-colors hover:text-texto"
            >
              {EMAIL_DE_SUPORTE}
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}

/** Faixa de conteúdo com a largura das páginas públicas. */
export function Secao({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section className={cn('px-5 py-12 sm:py-16', className)}>
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">{children}</div>
    </section>
  );
}

/** Texto com o degradê da marca (o mesmo do ícone: índigo para magenta). */
export function Degrade({ children }: { children: ReactNode }) {
  return (
    <span className="bg-gradient-to-r from-[#4338ca] to-[#b923cc] bg-clip-text text-transparent dark:from-[#818cf8] dark:to-[#e879f9]">
      {children}
    </span>
  );
}
