import { ClockCounterClockwise } from '@phosphor-icons/react';
import { cn } from '@/lib/utils';

const FORMATO = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/**
 * Quando a fatura do cartão foi importada pela última vez, em data e hora locais.
 *
 * Os números do cartão são tão novos quanto o último CSV ou OFX: quem olha — o titular ou
 * quem tem a visão liberada — precisa saber se o gasto é de hoje ou de semanas atrás antes
 * de confiar nele. Sem importação nenhuma, a tag diz isso em vez de sumir.
 */
export function TagDaImportacao({
  em,
  className,
}: {
  em: Date | string | null;
  className?: string;
}) {
  const texto = em
    ? `Importado em ${FORMATO.format(new Date(em)).replace(', ', ' às ')}`
    : 'Nenhuma importação';

  return (
    <span
      className={cn(
        'inline-flex w-fit items-center gap-1 rounded-full bg-superficie-2 px-2 py-0.5 text-xs text-texto-suave',
        className,
      )}
    >
      <ClockCounterClockwise size={12} aria-hidden />
      {texto}
    </span>
  );
}
