import { CaretDown, CaretUp, CreditCard } from '@phosphor-icons/react';
import { useState } from 'react';
import type { Lancamento } from '@controle/shared';
import { deCentavos, paraCentavos, somarCentavos } from '@controle/shared';
import { formatarMes } from '@/lib/utils';
import { Cartao } from '@/components/ui/cartao';
import { Valor } from '@/components/ui/valor';
import { ListaDeLancamentos } from './lista-de-lancamentos';
import { textoDoVencimento } from './vencimento';

/**
 * A lista de contas com as compras no cartão de outro membro reunidas: uma linha por cartão
 * e fatura.
 *
 * Para quem usa o cartão de alguém da casa, cada compra solta em A pagar era ruído — e
 * expunha a fatura alheia linha a linha. O resumo diz o que importa ("sua parte no cartão
 * de Fulano em janeiro") e abre as compras ao tocar, com as mesmas ações de sempre.
 */
export function ListaComResumoDoCartao({ itens }: { itens: Lancamento[] }) {
  const grupos = new Map<string, Lancamento[]>();
  const soltos: Lancamento[] = [];

  for (const item of itens) {
    if (!item.resumoDoCartao) {
      soltos.push(item);
      continue;
    }

    const chave = `${item.cartaoId}|${item.mesDaFatura ?? ''}`;
    grupos.set(chave, [...(grupos.get(chave) ?? []), item]);
  }

  return (
    <div className="flex flex-col gap-2">
      {[...grupos.entries()].map(([chave, grupo]) => (
        <ResumoDoCartao key={chave} itens={grupo} />
      ))}

      {soltos.length > 0 && <ListaDeLancamentos itens={soltos} />}
    </div>
  );
}

function ResumoDoCartao({ itens }: { itens: Lancamento[] }) {
  const [aberto, setAberto] = useState(false);
  const primeiro = itens[0]!;
  const total = deCentavos(somarCentavos(itens.map((item) => paraCentavos(item.restante))));
  const atrasado = itens.some((item) => item.atrasado);

  return (
    <div className="flex flex-col gap-2">
      <Cartao className="p-0">
        <button
          type="button"
          onClick={() => setAberto((atual) => !atual)}
          aria-expanded={aberto}
          className="flex min-h-11 w-full items-center gap-3 rounded-padrao p-4 text-left transition-colors hover:bg-superficie-2"
        >
          <span
            aria-hidden
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-superficie-2"
            style={{ color: primeiro.cartaoCor ?? undefined }}
          >
            <CreditCard size={18} weight="duotone" />
          </span>

          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate font-medium text-texto">
              {primeiro.cartao ?? 'Cartão'}
              {primeiro.contraparte ? ` de ${primeiro.contraparte}` : ''}
            </span>
            <span className="text-xs text-texto-suave">
              Sua parte
              {primeiro.mesDaFatura
                ? ` na fatura de ${formatarMes(primeiro.mesDaFatura)}`
                : ''} · {itens.length} {itens.length === 1 ? 'compra' : 'compras'}
              {/* Sem a liberação do titular, o mês da fatura já diz quando vence. */}
              {!primeiro.vencimentoOculto && ` · vence ${textoDoVencimento(primeiro)}`}
              {atrasado && ' · atrasado'}
            </span>
          </span>

          <span className="flex shrink-0 items-center gap-2">
            <Valor valor={total} />
            {aberto ? (
              <CaretUp size={16} aria-hidden className="text-texto-suave" />
            ) : (
              <CaretDown size={16} aria-hidden className="text-texto-suave" />
            )}
          </span>
        </button>
      </Cartao>

      {aberto && (
        <div className="border-l-2 border-borda pl-3">
          <ListaDeLancamentos itens={itens} />
        </div>
      )}
    </div>
  );
}
