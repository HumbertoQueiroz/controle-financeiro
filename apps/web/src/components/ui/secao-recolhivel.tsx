import { CaretRight } from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Seção que abre e fecha, com a contagem visível de fechada.
 *
 * `<details>` nativo em vez de estado em React: abrir e fechar é comportamento que o
 * navegador já tem, com a semântica de "expansível" que o leitor de tela entende sem
 * `aria-expanded` escrito à mão. O `summary` já ganha cursor de ponteiro pela regra global.
 *
 * A contagem aparece **no título**, e não só dentro: fechada, a seção precisa dizer o que
 * está guardando, senão abrir vira tentativa e erro. É o mesmo princípio das seções da
 * conferência de importação.
 */
export function SecaoRecolhivel({
  titulo,
  quantidade,
  aberta,
  children,
  className,
}: {
  titulo: string;
  quantidade: number;
  /** Nasce aberta. O padrão é fechada: o que precisa de atenção fica fora daqui. */
  aberta?: boolean;
  children: ReactNode;
  className?: string;
}) {
  if (quantidade === 0) return null;

  return (
    <details open={aberta} className={cn('group flex flex-col', className)}>
      <summary className="flex min-h-11 list-none items-center gap-2 text-sm font-medium text-texto-suave transition-colors hover:text-texto">
        <CaretRight
          size={14}
          aria-hidden
          className="shrink-0 transition-transform group-open:rotate-90"
        />
        {titulo}
        <span className="text-xs font-normal">({quantidade})</span>
      </summary>

      <div className="pt-1">{children}</div>
    </details>
  );
}
