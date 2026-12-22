import { HouseLine } from '@phosphor-icons/react';
import { useId } from 'react';
import { cn } from '@/lib/utils';
import { useEspacoAtivo, useEspacos, useTrocarEspaco } from './use-espaco';

/**
 * Em que casa a pessoa está.
 *
 * Com um espaço só, é apenas o nome — quem usa o sistema sozinho não precisa saber que
 * espaços existem, e um seletor com uma opção é um controle que não controla nada. Com mais
 * de um, vira a troca de casa.
 */
export function SeletorDeEspaco({ className }: { className?: string }) {
  const id = useId();
  const { data: espacos } = useEspacos();
  const ativo = useEspacoAtivo();
  const trocar = useTrocarEspaco();

  if (!espacos || !ativo) return null;

  if (espacos.length === 1) {
    return (
      <p className={cn('flex min-w-0 items-center gap-2 text-sm text-texto-suave', className)}>
        <HouseLine size={18} className="shrink-0" aria-hidden />
        <span className="truncate">{ativo.nome}</span>
      </p>
    );
  }

  return (
    <div className={cn('flex min-w-0 items-center gap-2', className)}>
      <label htmlFor={id} className="sr-only">
        Espaço
      </label>
      <HouseLine size={18} className="shrink-0 text-texto-suave" aria-hidden />
      <select
        id={id}
        value={ativo.id}
        onChange={(evento) => trocar(evento.target.value)}
        className="min-h-11 min-w-0 flex-1 truncate rounded-padrao border border-borda bg-superficie px-2 text-sm text-texto transition-colors hover:border-texto-suave"
      >
        {espacos.map((espaco) => (
          <option key={espaco.id} value={espaco.id}>
            {espaco.nome}
          </option>
        ))}
      </select>
    </div>
  );
}
