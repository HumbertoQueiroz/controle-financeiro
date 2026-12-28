import { Link } from 'react-router-dom';
import type { Cartao, Fatura } from '@controle/shared';
import { deCentavos, formatarValor, paraCentavos } from '@controle/shared';
import { cn, comMaiuscula, formatarData, formatarMes, mesDeTrabalho } from '@/lib/utils';
import { Cartao as CartaoUi } from '@/components/ui/cartao';
import { Valor } from '@/components/ui/valor';

/** A partir de quanto do limite tomado a barra passa a avisar. */
const APERTADO = 0.8;

/**
 * A leitura do limite, num lugar só.
 *
 * A lista de cartões e a tela de um cartão mostram o mesmo número com pesos diferentes, e a
 * primeira versão repetiu a regra nas duas — a conta do percentual, o corte do amarelo, o
 * tratamento do estouro. Duas cópias da mesma regra divergem no primeiro ajuste que alguém
 * fizer só de um lado, e aqui o sintoma seria uma tela dizendo que o cartão está apertado
 * enquanto a outra diz que está folgado.
 */
function useLeitura(cartao: Cartao) {
  const limite = paraCentavos(cartao.limite ?? '0');
  const disponivel = paraCentavos(cartao.disponivel ?? '0');
  // O tomado é o que falta para o limite, parcelas a vencer incluídas: a barra precisa
  // contar a mesma história que o disponível ao lado, que é o número do app do banco.
  const tomado = limite - disponivel;

  // Satura em 100% para a barra não vazar do cartão. Quem conta que passou é a cor, e o
  // número negativo ao lado.
  const proporcao = limite > 0 ? Math.min(Math.max(tomado / limite, 0), 1) : 0;
  const estourado = disponivel < 0;

  return {
    proporcao,
    estourado,
    apertado: !estourado && proporcao >= APERTADO,
    temParcelas: paraCentavos(cartao.parcelasAVencer) > 0,
  };
}

/**
 * A barra do limite em duas cores: o gasto e as parcelas a vencer, lado a lado. O que sobra
 * do trilho é o disponível.
 *
 * As duas tomam limite, mas por motivos diferentes — uma é a conta deste mês, a outra é
 * compra parcelada que o banco já reservou —, e uma cor só escondia quanto de cada.
 * Passar o mouse mostra a legenda com os valores; no celular, a linha de texto embaixo da
 * barra já diz os mesmos números.
 */
function Barra({ cartao }: { cartao: Cartao }) {
  const { estourado } = useLeitura(cartao);
  const limite = paraCentavos(cartao.limite ?? '0');
  const gasto = Math.max(paraCentavos(cartao.usado), 0);
  const parcelas = Math.max(paraCentavos(cartao.parcelasAVencer), 0);
  // Estourado, as duas partes dividem a barra cheia na proporção delas.
  const base = Math.max(limite, gasto + parcelas, 1);
  const larguraDoGasto = (gasto / base) * 100;
  const larguraDasParcelas = (parcelas / base) * 100;

  const legenda = [
    { rotulo: 'Gasto', valor: cartao.usado, cor: estourado ? 'bg-negativo' : 'bg-destaque' },
    ...(parcelas > 0
      ? [{ rotulo: 'Parcelas a vencer', valor: cartao.parcelasAVencer, cor: 'bg-saida' }]
      : []),
    {
      rotulo: estourado ? 'Acima do limite' : 'Disponível',
      valor: cartao.disponivel ?? '0.00',
      cor: 'bg-superficie-2 ring-1 ring-inset ring-borda',
    },
  ];

  return (
    <div
      className="group/barra relative py-1.5"
      role="img"
      aria-label={legenda.map((item) => `${item.rotulo}: ${formatarValor(item.valor)}`).join('; ')}
    >
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-superficie-2 transition-colors group-hover:bg-borda">
        <div
          className={cn('h-full transition-all', estourado ? 'bg-negativo' : 'bg-destaque')}
          style={{ width: `${larguraDoGasto}%` }}
        />
        <div
          className="h-full bg-saida transition-all"
          style={{ width: `${larguraDasParcelas}%` }}
        />
      </div>

      {/* A legenda flutua sobre o conteúdo, e por isso é absoluta: é sobreposição, não
          fluxo. Só aparece com o mouse; quem toca lê os números na linha de baixo. */}
      <div
        aria-hidden
        className="pointer-events-none absolute bottom-full left-0 z-10 hidden min-w-48 flex-col gap-1 rounded-padrao border border-borda bg-superficie p-2 text-xs shadow-lg group-hover/barra:flex"
      >
        {legenda.map((item) => (
          <span key={item.rotulo} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-1.5 text-texto-suave">
              <span className={cn('size-2 shrink-0 rounded-full', item.cor)} />
              {item.rotulo}
            </span>
            <span className="tabular-nums text-texto">{formatarValor(item.valor)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * A versão da lista: cabe embaixo do nome do cartão, sem roubar a linha.
 *
 * Só existe com limite cadastrado. Sem ele a tela não fala de limite, em vez de mostrar uma
 * barra vazia ou um zero que parece cartão sem crédito.
 */
export function LimiteNaLista({ cartao }: { cartao: Cartao }) {
  const { estourado, temParcelas } = useLeitura(cartao);

  if (!cartao.limite || cartao.disponivel === null) return null;

  return (
    <div className="flex flex-col gap-1 pt-1">
      <Barra cartao={cartao} />

      <p className="text-xs text-texto-suave">
        <span className="text-base font-semibold tabular-nums text-texto">
          {formatarValor(cartao.usado)}
        </span>{' '}
        gastos
        {temParcelas && <> · {formatarValor(cartao.parcelasAVencer)} em parcelas a vencer</>}
        {' · '}
        <span className={cn('tabular-nums', estourado && 'text-negativo')}>
          {formatarValor(cartao.disponivel)}
        </span>{' '}
        {estourado ? 'acima do limite' : 'disponíveis'}
      </p>

      {/* Só com mais de um responsável: com um só, a linha de cima já diz tudo. */}
      {cartao.partes.length > 1 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-texto-suave">
          {cartao.partes.map((parte) => (
            <li key={parte.pessoaId ?? 'eu'} className="flex items-center gap-1.5">
              {parte.cor && (
                <span
                  aria-hidden
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: parte.cor }}
                />
              )}
              <span className={parte.sua ? 'text-texto' : undefined}>{parte.nome}</span>
              <span className="tabular-nums">{formatarValor(parte.valor)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * A versão da tela do cartão: o número em destaque, antes das faturas.
 *
 * É a pergunta que traz alguém aqui depois de importar — "quanto ainda posso gastar" — e ela
 * se responde com um número que não está em fatura nenhuma.
 */
export function LimiteEmDestaque({
  cartao,
  fatura,
  anteriores = [],
}: {
  cartao: Cartao;
  fatura?: Fatura;
  anteriores?: Fatura[];
}) {
  const { estourado, temParcelas } = useLeitura(cartao);

  if (!temLimite(cartao)) return null;

  // O "em aberto" é só o que ficou para trás: faturas anteriores à atual sem baixa completa.
  // A atual já tem a linha de cima, e somá-la aqui contaria a mesma conta duas vezes na
  // mesma tela. Quem quer o total tomado do limite lê a barra e o disponível.
  const pendentes = anteriores
    .filter((anterior) => anterior.status !== 'PAID')
    .map((anterior) => ({
      fatura: anterior,
      centavos: Math.max(
        paraCentavos(anterior.totalRealizado) - paraCentavos(anterior.totalPago),
        0,
      ),
    }))
    .filter((pendente) => pendente.centavos > 0);

  const emAbertoAnterior = pendentes.reduce((soma, pendente) => soma + pendente.centavos, 0);

  const para = fatura ? `/app/faturas/${fatura.id}` : undefined;

  const conteudo = (
    <CartaoUi
      className={cn(
        'flex flex-col gap-2 p-4',
        para && 'group transition-colors hover:bg-superficie-2',
      )}
    >
      {/* O número grande é sempre a fatura atual: é a conta que a pessoa vai pagar, e a que
          traz alguém a esta tela. O que ficou sem pagar de faturas anteriores vem logo abaixo como
          "Em aberto".

          Sem fatura no mês de trabalho — o cartão ainda não teve CSV importado para ele — a
          atual é essa mesma, **zerada**. Cair numa fatura antiga e já paga como se fosse a atual
          mostrava R$ 676,45 ao lado de um limite sem nada tomado. */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="text-sm text-texto-suave">
          Fatura atual ·{' '}
          <span>{comMaiuscula(formatarMes(fatura?.mesDeReferencia ?? mesDeTrabalho()))}</span>
        </span>
        <Valor valor={fatura?.totalRealizado ?? '0.00'} tom="neutro" tamanho="grande" />
      </div>

      {fatura && fatura.totalPrevisto !== '0.00' && (
        <p className="text-right text-xs tabular-nums text-texto-suave">
          + {formatarValor(fatura.totalPrevisto)} previsto
        </p>
      )}

      {!fatura && (
        <p className="text-right text-xs text-texto-suave">
          Nenhuma fatura importada para este mês ainda.
        </p>
      )}

      {emAbertoAnterior > 0 && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <span className="text-sm text-texto-suave">
            Em aberto ·{' '}
            {pendentes.length === 1 ? (
              <span>Fatura de {formatarMes(pendentes[0]!.fatura.mesDeReferencia)}</span>
            ) : (
              `${pendentes.length} faturas anteriores`
            )}
          </span>
          <Valor valor={deCentavos(emAbertoAnterior)} tom="neutro" />
        </div>
      )}

      <Barra cartao={cartao} />

      <p className="text-xs text-texto-suave">
        {temParcelas && <>{formatarValor(cartao.parcelasAVencer)} em parcelas a vencer · </>}
        {/* Neutro: limite disponível é folga, não dinheiro que entrou. */}
        <span className={cn('tabular-nums', estourado && 'text-negativo')}>
          {formatarValor(cartao.disponivel)}
        </span>{' '}
        {estourado ? 'acima do limite' : 'disponíveis'}
      </p>

      {/* De quem é o que está tomado.

          O limite responde quanto ainda dá para gastar; esta lista responde de quem é o que
          já foi. Num cartão compartilhado as duas perguntas são diferentes: R$ 3.029,62 em
          faturas abertas das quais R$ 2.800 são de outra pessoa não aperta o seu mês, e o
          número sozinho não conta isso. */}
      {cartao.partes.length > 0 && (
        <ul className="flex flex-col gap-1 border-t border-borda pt-2">
          {cartao.partes.map((parte) => (
            <li
              key={parte.pessoaId ?? 'eu'}
              className="flex items-center justify-between gap-3 text-xs"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                {parte.cor && (
                  <span
                    aria-hidden
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: parte.cor }}
                  />
                )}
                <span className={cn('truncate', parte.sua ? 'text-texto' : 'text-texto-suave')}>
                  {parte.nome}
                </span>
              </span>

              <span
                className={cn(
                  'shrink-0 tabular-nums',
                  parte.sua ? 'font-medium text-texto' : 'text-texto-suave',
                )}
              >
                {formatarValor(parte.valor)}
              </span>
            </li>
          ))}
        </ul>
      )}

      {fatura && (
        <p className="border-t border-borda pt-2 text-xs text-texto-suave">
          Fecha em {formatarData(fatura.fechamento)} · vence em {formatarData(fatura.vencimento)}
        </p>
      )}
    </CartaoUi>
  );

  // O resumo é a porta da fatura em aberto: os dois diziam o mesmo número, e o de cima
  // é o que responde "quanto gastei".
  return para ? <Link to={para}>{conteudo}</Link> : conteudo;
}

/** Sem limite cadastrado a tela não fala de limite. */
export function temLimite(
  cartao: Cartao,
): cartao is Cartao & { limite: string; disponivel: string } {
  return Boolean(cartao.limite) && cartao.disponivel !== null;
}
