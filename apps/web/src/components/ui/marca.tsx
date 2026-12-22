import { cn } from '@/lib/utils';

export const NOME_DO_PRODUTO = 'Peculium';

/**
 * Ícone e nome do produto, juntos.
 *
 * O ícone é o mesmo `favicon.svg` servido em /public, para existir um desenho só da marca.
 * Por `<img>` e sem texto alternativo próprio: o nome já vem escrito ao lado, e um leitor
 * de tela leria "Peculium Peculium".
 */
export function Marca({ tamanho = 28, className }: { tamanho?: number; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 font-semibold text-texto', className)}>
      <img src="/favicon.svg" width={tamanho} height={tamanho} alt="" className="shrink-0" />
      {NOME_DO_PRODUTO}
    </span>
  );
}
