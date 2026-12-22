import { useId } from 'react';
import { cn } from '@/lib/utils';

/**
 * Chave de liga/desliga, para quando a escolha é entre fazer e não fazer uma coisa só.
 *
 * Diferente do par de botões: o par serve a duas opções que **se nomeiam** — "A receber" e
 * "A pagar" —, onde ler o nome do outro lado é o que explica a diferença. O switch serve ao
 * caso em que existe um estado padrão e um desvio dele, e o rótulo descreve o que ligar faz.
 *
 * Sem `<input type="checkbox">` porque o alvo de toque tem de ser a linha inteira: uma
 * caixinha nativa de 16px é alvo ruim no celular, e a versão estilizada dela precisaria de um
 * `peer` para pintar o trilho. O `role="switch"` num botão diz a mesma coisa ao leitor de
 * tela com metade do CSS.
 */
export function Switch({
  rotulo,
  auxilio,
  ligado,
  aoAlternar,
  className,
}: {
  rotulo: string;
  /** O que ligar significa. Sem isto, o rótulo sozinho raramente basta. */
  auxilio?: string;
  ligado: boolean;
  aoAlternar: (ligado: boolean) => void;
  className?: string;
}) {
  const id = useId();

  return (
    <div className={cn('flex flex-col gap-0.5', className)}>
      <button
        type="button"
        role="switch"
        aria-checked={ligado}
        aria-describedby={auxilio ? id : undefined}
        onClick={() => aoAlternar(!ligado)}
        // `flex-row-reverse` põe o trilho à direita do texto sem inverter a ordem no DOM: o
        // leitor de tela ouve o rótulo antes do estado, que é a ordem em que a frase faz
        // sentido.
        // `max-w-full` e o rótulo com `min-w-0`: o rótulo costuma ser um nome digitado por
        // alguém, e um nome comprido sem espaço levaria o trilho para fora da tela — onde
        // ninguém mais consegue ligar nem desligar.
        className="flex min-h-11 w-fit max-w-full flex-row-reverse items-center gap-2.5 rounded-padrao text-left text-sm text-texto"
      >
        <span
          aria-hidden
          className={cn(
            'flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 transition-colors',
            ligado ? 'bg-destaque' : 'bg-superficie-2 ring-1 ring-inset ring-borda',
          )}
        >
          {/* Ligado, o botão usa a cor de contraste do destaque, que é o par pensado para
              ficar legível sobre ele nos dois temas. Desligado, a cor apagada do texto: um
              botão branco sobre o trilho claro do tema claro sumiria. */}
          <span
            className={cn(
              'size-5 rounded-full shadow-sm transition-transform',
              ligado ? 'translate-x-4 bg-destaque-texto' : 'translate-x-0 bg-texto-suave',
            )}
          />
        </span>

        <span className="min-w-0 wrap-anywhere">{rotulo}</span>
      </button>

      {auxilio && (
        <p id={id} className="text-xs text-texto-suave">
          {auxilio}
        </p>
      )}
    </div>
  );
}
