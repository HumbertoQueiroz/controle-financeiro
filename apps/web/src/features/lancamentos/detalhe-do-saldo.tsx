import { useQuery } from '@tanstack/react-query';
import { CaretDown, DownloadSimple } from '@phosphor-icons/react';
import { useState } from 'react';
import type { DetalheDoSaldo, LeituraDoSaldo, LinhaDoSaldo } from '@controle/shared';
import { formatarValor } from '@controle/shared';
import { api } from '@/lib/api';
import { baixarCsv } from '@/lib/exportar-csv';
import { cn, formatarData, formatarMes } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Carregando, Erro, Vazio } from '@/components/ui/estados';
import { Painel } from '@/components/ui/painel';
import { Valor } from '@/components/ui/valor';

const ROTULO_DA_ORIGEM: Record<LinhaDoSaldo['origem'], string> = {
  INVOICE: 'Fatura',
  CARD_ENTRY: 'Repasse',
  GROUP_EXPENSE: 'Rateio',
  RECURRENCE: 'Recorrente',
  MANUAL: 'Avulso',
};

/**
 * De onde saiu o número do card.
 *
 * A lista mostra **a contribuição de cada linha naquela leitura**, e não o valor cheio do
 * título: a fatura de R$ 4.000 com R$ 2.800 repassados aparece como R$ 1.200 no "Só meu",
 * porque é isso que ela soma ali. Quando os dois diferem, o cheio vem em letra menor — sem
 * ele, uma fatura de R$ 4.000 listada como R$ 1.200 parece erro.
 *
 * Os totais vêm prontos do servidor, da mesma função que soma o card. Recalculá-los aqui
 * seria a segunda conta para o mesmo número, e duas contas divergem no primeiro ajuste que
 * alguém fizer só de um lado.
 */
export function DetalheDoSaldoPainel({
  leitura,
  titulo,
  mes,
  aoFechar,
}: {
  leitura: LeituraDoSaldo | null;
  titulo: string;
  mes: string;
  aoFechar: () => void;
}) {
  const detalhe = useQuery({
    queryKey: ['saldo', leitura, mes],
    queryFn: () => api.get<DetalheDoSaldo>(`/dashboard/saldos/${leitura}?mes=${mes}`),
    enabled: leitura !== null,
  });

  const dados = detalhe.data;

  const exportar = () => {
    if (!dados) return;

    const linhas = [
      ...dados.entradas.flatMap((linha) =>
        (linha.itens ?? [linha]).map((item) => ['Entrada', item] as const),
      ),
      ...dados.saidas.map((linha) => ['Saída', linha] as const),
    ].map(([lado, linha]) => [
      lado,
      linha.descricao,
      // O número vai cru, para o Excel somar a coluna. A formatação em reais é da tela.
      Number(linha.valor),
      linha.valorCheio ? Number(linha.valorCheio) : null,
      formatarData(linha.vencimento),
      ROTULO_DA_ORIGEM[linha.origem],
      linha.contraparte,
      linha.categoria,
      linha.cartao,
    ]);

    baixarCsv(
      `${titulo.toLowerCase().replace(/\s+/g, '-')}-${mes}`,
      [
        'Lado',
        'Descrição',
        'Valor que entra na conta',
        'Valor cheio do título',
        'Vencimento',
        'Origem',
        'Contraparte',
        'Categoria',
        'Cartão',
      ],
      linhas,
    );
  };

  return (
    <Painel
      aberto={leitura !== null}
      aoFechar={aoFechar}
      titulo={titulo}
      descricao={`Cada lançamento que compõe este número em ${formatarMes(mes)}.`}
    >
      <div className="flex flex-col gap-4">
        {detalhe.isLoading && <Carregando linhas={4} />}
        {detalhe.isError && (
          <Erro mensagem="Não foi possível carregar" aoTentarDeNovo={() => detalhe.refetch()} />
        )}

        {dados && dados.entradas.length === 0 && dados.saidas.length === 0 && (
          <Vazio
            titulo="Nada compõe este número"
            descricao="Nenhum lançamento do mês entra nesta leitura."
          />
        )}

        {dados && (dados.entradas.length > 0 || dados.saidas.length > 0) && (
          <>
            <Grupo titulo="Entradas" total={dados.totalDeEntradas} linhas={dados.entradas} />
            <Grupo titulo="Saídas" total={dados.totalDeSaidas} linhas={dados.saidas} />

            <div className="flex items-center justify-between gap-3 border-t border-borda pt-3">
              <span className="text-sm font-semibold text-texto">Saldo</span>
              <Valor valor={dados.saldo} tom="automatico" />
            </div>

            <Button variante="secundaria" onClick={exportar}>
              <DownloadSimple size={18} aria-hidden />
              Exportar para Excel
            </Button>
          </>
        )}
      </div>
    </Painel>
  );
}

function Grupo({
  titulo,
  total,
  linhas,
}: {
  titulo: string;
  total: string;
  linhas: LinhaDoSaldo[];
}) {
  if (linhas.length === 0) return null;

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-medium text-texto-suave">
          {titulo} <span className="text-xs">({linhas.length})</span>
        </h3>
        <span className="text-sm font-semibold tabular-nums text-texto">
          {formatarValor(total)}
        </span>
      </div>

      <ul className="flex flex-col gap-1.5">
        {linhas.map((linha) => (
          <li key={linha.id}>
            <LinhaDoSaldoItem linha={linha} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Uma linha da lista. Quando é um total (os repasses de uma pessoa no cartão), ela abre e
 * mostra cada lançamento que a compõe — o número no saldo é um só, a conferência é linha a linha.
 */
function LinhaDoSaldoItem({ linha }: { linha: LinhaDoSaldo }) {
  const [aberta, setAberta] = useState(false);
  const itens = linha.itens ?? [];
  const expansivel = itens.length > 0;

  const conteudo = (
    <>
      <div className="flex min-w-0 flex-col gap-0.5 text-left">
        <p className="truncate text-sm text-texto">{linha.descricao}</p>

        <p className="flex items-center gap-1.5 text-xs text-texto-suave">
          {linha.categoriaCor && !expansivel && (
            <span
              aria-hidden
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: linha.categoriaCor }}
            />
          )}
          <span className="truncate">
            {linha.categoria && !expansivel ? `${linha.categoria} · ` : ''}
            {linha.cartao ? `${linha.cartao} · ` : ''}
            {linha.contraparte ? `${linha.contraparte} · ` : ''}
            {expansivel
              ? `${itens.length} lançamentos · vence a partir de ${formatarData(linha.vencimento)}`
              : `${ROTULO_DA_ORIGEM[linha.origem]} · vence ${formatarData(linha.vencimento)}`}
          </span>
        </p>
      </div>

      <div className="flex shrink-0 items-start gap-2">
        <div className="flex flex-col items-end gap-0.5">
          <span className="text-sm font-medium tabular-nums text-texto">
            {formatarValor(linha.valor)}
          </span>

          {/* O valor cheio do título, quando a contribuição é só uma parte dele. Sem isto,
              uma fatura de R$ 4.000 listada como R$ 1.200 parece erro de conta. */}
          {linha.valorCheio && (
            <span className="text-xs tabular-nums text-texto-suave">
              de {formatarValor(linha.valorCheio)}
            </span>
          )}
        </div>

        {expansivel && (
          <CaretDown
            size={16}
            aria-hidden
            className={cn('mt-0.5 text-texto-suave transition-transform', aberta && 'rotate-180')}
          />
        )}
      </div>
    </>
  );

  if (!expansivel) {
    return (
      <div className="flex items-start justify-between gap-3 rounded-padrao bg-superficie-2 p-2.5">
        {conteudo}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        aria-expanded={aberta}
        onClick={() => setAberta((atual) => !atual)}
        className="flex min-h-11 w-full items-start justify-between gap-3 rounded-padrao bg-superficie-2 p-2.5 transition-colors hover:bg-borda"
      >
        {conteudo}
      </button>

      {aberta && (
        <ul className="ml-3 flex flex-col gap-1.5 border-l border-borda pl-3">
          {itens.map((item) => (
            <li key={item.id}>
              <LinhaDoSaldoItem linha={item} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
