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
 * A lista de contas com as compras de cartão reunidas: uma linha por pessoa, cartão e fatura.
 *
 * Compra de fatura é da fatura: fora dela, aparece só o total. Dos dois lados —
 *
 * - em **A pagar**, quem usa o cartão de outra pessoa vê "Nubank de Humberto · sua parte na
 *   fatura de janeiro";
 * - em **A receber**, o titular vê "Diene · Nubank · parte dela na fatura de janeiro", e não
 *   cada compra repassada solta na lista.
 *
 * Tocar abre as compras, com as mesmas ações de sempre (dar baixa, confirmar pagamento).
 */
export function ListaComResumoDoCartao({ itens }: { itens: Lancamento[] }) {
  const grupos = new Map<string, Lancamento[]>();
  const soltos: Lancamento[] = [];

  for (const item of itens) {
    if (item.origem !== 'CARD_ENTRY') {
      soltos.push(item);
      continue;
    }

    const chave = [
      item.direcao,
      item.contraparteId ?? item.contraparte,
      item.cartaoId,
      item.mesDaFatura ?? '',
    ].join('|');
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
  const aReceber = primeiro.direcao === 'RECEIVABLE';
  const aConfirmar = itens.reduce(
    (soma, item) =>
      soma +
      (item.podeConfirmarPagamentos
        ? item.pagamentos.filter((pagamento) => !pagamento.confirmado).length
        : 0),
    0,
  );
  const fatura = primeiro.mesDaFatura ? ` na fatura de ${formatarMes(primeiro.mesDaFatura)}` : '';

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
              {aReceber
                ? `${primeiro.contraparte ?? 'Pessoa'} · ${primeiro.cartao ?? 'Cartão'}`
                : `${primeiro.cartao ?? 'Cartão'}${primeiro.contraparte ? ` de ${primeiro.contraparte}` : ''}`}
            </span>
            <span className="text-xs text-texto-suave">
              {aReceber ? `Compras repassadas${fatura}` : `Sua parte${fatura}`} · {itens.length}{' '}
              {itens.length === 1 ? 'compra' : 'compras'}
              {/* Sem a liberação do titular, o mês da fatura já diz quando vence. */}
              {!primeiro.vencimentoOculto && ` · vence ${textoDoVencimento(primeiro)}`}
              {atrasado && ' · atrasado'}
            </span>
            {aConfirmar > 0 && (
              <span className="w-fit rounded-full bg-atencao-suave px-2 py-0.5 text-xs text-atencao">
                {aConfirmar} a confirmar
              </span>
            )}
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
