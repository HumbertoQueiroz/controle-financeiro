import { cn } from '@/lib/utils';

/**
 * Chip de filtro: uma opção entre várias, ligada ou desligada.
 *
 * Botão com `aria-pressed`, e não `radio`: o leitor de tela anuncia "pressionado", que é o
 * que a chip de fato comunica, e o alvo de toque continua em 44px sem depender do rótulo
 * envolver um input invisível.
 *
 * A variante `discreta` existe para o segundo eixo de filtro. Duas linhas de chips na mesma
 * cor de destaque pareceriam competir pela mesma escolha — a de baixo tem de parecer
 * subordinada, ou escolher "Faturas" dá a impressão de desmarcar "Em aberto".
 */
export function Ficha({
  rotulo,
  ativa,
  aoTocar,
  discreta,
  cor,
}: {
  rotulo: string;
  ativa: boolean;
  aoTocar: () => void;
  discreta?: boolean;
  /** Cor do participante ou da categoria, quando a chip representa um deles. */
  cor?: string | null;
}) {
  return (
    <button
      type="button"
      onClick={aoTocar}
      aria-pressed={ativa}
      className={cn(
        'flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm transition-colors',
        ativa
          ? discreta
            ? 'border-borda bg-superficie-2 font-medium text-texto hover:opacity-90'
            : 'border-destaque bg-destaque-suave font-medium text-destaque hover:opacity-90'
          : 'border-borda text-texto-suave hover:bg-superficie-2 hover:text-texto',
      )}
    >
      {/* O ponto colorido é a mesma marca que a pessoa tem na fatura, no rateio e na lista
          de participantes: é o que permite reconhecer de relance, sem ler cada nome. */}
      {cor && (
        <span
          aria-hidden
          className="size-2 shrink-0 rounded-full"
          style={{ backgroundColor: cor }}
        />
      )}
      {rotulo}
    </button>
  );
}
