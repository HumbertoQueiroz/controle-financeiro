import { cn } from '@/lib/utils';

/**
 * O ponto colorido de uma categoria ou de uma pessoa.
 *
 * Existe como componente porque a mesma marca aparece na lista de lançamentos, na fatura, no
 * rateio, nos seletores e no dashboard — e uma cópia por tela divergiria no tamanho, que é
 * justamente o que faz duas marcas parecerem coisas diferentes.
 *
 * Sem cor definida, ele fica cinza em vez de desaparecer: um ponto que às vezes existe e às
 * vezes não desalinha a coluna de texto ao lado.
 */
export function PontoDeCor({ cor, className }: { cor: string | null; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('size-2.5 shrink-0 rounded-full', className)}
      style={{ backgroundColor: cor ?? 'var(--cor-borda)' }}
    />
  );
}
