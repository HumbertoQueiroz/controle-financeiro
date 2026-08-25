import { useQuery } from '@tanstack/react-query';
import { Plus, Warning } from '@phosphor-icons/react';
import { useState } from 'react';
import { ROTULO_DA_DIRECAO, type Direcao, type Lancamento } from '@controle/shared';
import { deCentavos, paraCentavos, somarCentavos } from '@controle/shared';
import { api } from '@/lib/api';
import { cn, deslocarMes, formatarMes, mesAtual } from '@/lib/utils';
import { useParametroDaUrl } from '@/lib/url';
import { Button } from '@/components/ui/button';
import { TituloDaSecao } from '@/components/ui/cartao';
import { Carregando, Erro, Vazio } from '@/components/ui/estados';
import { SeletorDeMes } from '@/components/seletor-de-mes';
import { Valor } from '@/components/ui/valor';
import { ListaDeLancamentos } from '@/features/lancamentos/lista-de-lancamentos';
import { PainelDeLancamento } from '@/features/lancamentos/painel-de-lancamento';

type Situacao = 'ABERTAS' | 'BAIXADAS' | 'TODAS';

/** O `AAAA-MM` do vencimento, para comparar com o mês que a tela está mostrando. */
function mesDoVencimento(lancamento: Lancamento): string {
  return String(lancamento.vencimento).slice(0, 7);
}

const SITUACOES: { valor: Situacao; rotulo: string }[] = [
  { valor: 'ABERTAS', rotulo: 'Em aberto' },
  { valor: 'BAIXADAS', rotulo: 'Baixadas' },
  { valor: 'TODAS', rotulo: 'Todas' },
];

/**
 * De onde o lançamento veio, com nome de produto em vez de nome de coluna.
 *
 * O filtro é nomeado na URL (`?filtro=faturas`) e traduzido aqui para os parâmetros da
 * API. Assim o link do dashboard fala a língua da tela — e mudar o que um filtro abrange no
 * futuro não quebra nenhum link já compartilhado.
 */
const FILTROS: { valor: string; rotulo: string; consulta: string; direcao?: Direcao }[] = [
  { valor: 'todos', rotulo: 'Tudo', consulta: '' },

  // Uma forma de pagamento por filtro, sem agrupar. Cada uma sai de um bolso diferente: o
  // vale só paga o que ele aceita, a permuta não move dinheiro e o cartão só vira dinheiro
  // no vencimento da fatura. Juntas elas cobrem tudo sem se cruzar, e é essa partição que
  // o dashboard soma — por origem, a mesma conta de rateio paga em dinheiro cairia em dois
  // filtros e os totais deixariam de bater.
  { valor: 'dinheiro', rotulo: 'Dinheiro', consulta: '&formaDePagamento=CASH' },
  { valor: 'vale', rotulo: 'Vale alimentação', consulta: '&formaDePagamento=MEAL_VOUCHER' },
  { valor: 'cartao', rotulo: 'Cartão de crédito', consulta: '&formaDePagamento=CREDIT_CARD' },
  { valor: 'permuta', rotulo: 'Permuta', consulta: '&formaDePagamento=BARTER' },

  // A origem é o outro eixo, e por isso vem depois: responde "de onde veio", não "como se
  // paga".
  { valor: 'faturas', rotulo: 'Só faturas', consulta: '&origem=INVOICE', direcao: 'PAYABLE' },
  { valor: 'rateio', rotulo: 'Rateio', consulta: '&origem=GROUP_EXPENSE' },
  { valor: 'repasse', rotulo: 'Repasse de cartão', consulta: '&origem=CARD_ENTRY' },
  { valor: 'recorrentes', rotulo: 'Recorrentes', consulta: '&origem=RECURRENCE' },
];

/**
 * Contas a receber e a pagar.
 *
 * É a mesma tela com a direção trocada: as duas listas têm a mesma estrutura, as mesmas
 * ações e a mesma leitura. Duplicar o arquivo faria a correção de um lado esquecer o outro.
 */
export function Contas({ direcao }: { direcao: Direcao }) {
  const [mes, setMes] = useParametroDaUrl('mes', mesAtual());
  const [situacao, setSituacao] = useParametroDaUrl('situacao', 'ABERTAS');
  const [filtro, setFiltro] = useParametroDaUrl('filtro', 'todos');
  const [lancando, setLancando] = useState(false);

  const disponiveis = FILTROS.filter((item) => !item.direcao || item.direcao === direcao);
  const escolhido = disponiveis.find((item) => item.valor === filtro) ?? disponiveis[0]!;

  const lancamentos = useQuery({
    queryKey: ['lancamentos', direcao, mes, situacao, escolhido.valor],
    queryFn: () =>
      api.get<Lancamento[]>(
        `/lancamentos?direcao=${direcao}&mes=${mes}&situacao=${situacao}&incluirAtrasados=true${escolhido.consulta}`,
      ),
  });

  const ehEntrada = direcao === 'RECEIVABLE';

  /**
   * O que veio de meses anteriores, separado do que vence no mês aberto.
   *
   * O critério é o **mês do vencimento**, e não o campo `atrasado`: uma conta que vence dia 25
   * deste mês e já passou também está atrasada, mas pertence a este mês e some da seção quando
   * a pessoa vira para o mês seguinte. O que precisa de seção própria é a dívida que ficou
   * para trás — antes, ela só reaparecia se alguém voltasse o mês à mão.
   */
  const doMesAberto = lancamentos.data?.filter((item) => mesDoVencimento(item) === mes) ?? [];
  const atrasados = lancamentos.data?.filter((item) => mesDoVencimento(item) < mes) ?? [];
  const totalAtrasado = deCentavos(
    somarCentavos(atrasados.map((item) => paraCentavos(item.restante))),
  );

  return (
    <>
      <TituloDaSecao
        titulo={`Contas ${ROTULO_DA_DIRECAO[direcao].toLowerCase()}`}
        descricao={
          ehEntrada
            ? 'Salário, reembolsos e outras entradas. O salário pode ser cadastrado uma vez e repetir todo mês.'
            : 'Aluguel, assinaturas e demais saídas, incluindo o que vem da fatura e do rateio.'
        }
        acao={
          <Button onClick={() => setLancando(true)}>
            <Plus size={18} aria-hidden />
            {ehEntrada ? 'Nova entrada' : 'Nova saída'}
          </Button>
        }
      />

      <SeletorDeMes
        mes={mes}
        aoVoltar={() => setMes(deslocarMes(mes, -1))}
        aoAvancar={() => setMes(deslocarMes(mes, 1))}
      />

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          {SITUACOES.map((item) => (
            <Ficha
              key={item.valor}
              rotulo={item.rotulo}
              ativa={situacao === item.valor}
              aoTocar={() => setSituacao(item.valor)}
            />
          ))}
        </div>

        {/* A origem é um segundo eixo, e por isso numa linha própria: misturada com a
            situação, pareceria que escolher "Faturas" desmarca "Em aberto". */}
        <div className="flex flex-wrap gap-2">
          {disponiveis.map((item) => (
            <Ficha
              key={item.valor}
              rotulo={item.rotulo}
              ativa={escolhido.valor === item.valor}
              aoTocar={() => setFiltro(item.valor)}
              discreta
            />
          ))}
        </div>
      </div>

      {lancamentos.isLoading && <Carregando linhas={4} />}
      {lancamentos.isError && (
        <Erro mensagem="Não foi possível carregar" aoTentarDeNovo={() => lancamentos.refetch()} />
      )}

      {lancamentos.data?.length === 0 && (
        <Vazio
          titulo={`Nada ${situacao === 'BAIXADAS' ? 'baixado' : 'em aberto'} em ${formatarMes(mes)}`}
          descricao={
            escolhido.valor !== 'todos'
              ? `Nenhum lançamento de "${escolhido.rotulo}" neste mês. Toque em Tudo para ver o resto.`
              : ehEntrada
                ? 'Lance o que você tem a receber neste mês.'
                : 'Lance o que você tem a pagar neste mês.'
          }
          acao={
            escolhido.valor !== 'todos' ? (
              <Button variante="secundaria" onClick={() => setFiltro('todos')}>
                Ver tudo
              </Button>
            ) : (
              <Button onClick={() => setLancando(true)}>Lançar</Button>
            )
          }
        />
      )}

      {/* Os atrasados vêm **antes** do mês aberto, e não recolhidos: são o que exige ação
          hoje, e enterrá-los abaixo da lista do mês faria a tela parecer em ordem enquanto
          uma conta de dois meses atrás segue esquecida.

          O total no título é o que dá a dimensão do problema — três linhas de R$ 30 e três de
          R$ 900 ocupam o mesmo espaço na lista. */}
      {atrasados.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-padrao border border-atencao/40 bg-superficie-2 px-4 py-2.5">
            <span className="flex items-center gap-2 text-sm font-medium text-texto">
              <Warning size={18} aria-hidden className="shrink-0 text-atencao" />
              Atrasados de meses anteriores
              <span className="text-xs font-normal text-texto-suave">({atrasados.length})</span>
            </span>

            {/* `negativo` nos dois lados: um a receber atrasado é dinheiro que devia ter
                entrado e não entrou — o problema é o atraso, não o lado do caixa. */}
            <Valor valor={totalAtrasado} tom="negativo" />
          </div>

          <ListaDeLancamentos itens={atrasados} />
        </div>
      )}

      {doMesAberto.length > 0 && (
        <div className="flex flex-col gap-2">
          {/* O título do mês só aparece quando há atrasados acima: sozinho, ele repetiria o
              mês que o seletor já mostra dois blocos acima. */}
          {atrasados.length > 0 && (
            <p className="text-sm font-medium capitalize text-texto-suave">{formatarMes(mes)}</p>
          )}

          <ListaDeLancamentos itens={doMesAberto} />
        </div>
      )}

      <PainelDeLancamento aberto={lancando} aoFechar={() => setLancando(false)} direcao={direcao} />
    </>
  );
}

function Ficha({
  rotulo,
  ativa,
  aoTocar,
  discreta,
}: {
  rotulo: string;
  ativa: boolean;
  aoTocar: () => void;
  discreta?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={aoTocar}
      aria-pressed={ativa}
      className={cn(
        'min-h-11 rounded-full border px-4 text-sm transition-colors',
        ativa
          ? discreta
            ? 'border-borda bg-superficie-2 font-medium text-texto hover:opacity-90'
            : 'border-destaque bg-destaque-suave font-medium text-destaque hover:opacity-90'
          : 'border-borda text-texto-suave hover:bg-superficie-2 hover:text-texto',
      )}
    >
      {rotulo}
    </button>
  );
}

export function ContasAReceber() {
  return <Contas direcao="RECEIVABLE" />;
}

export function ContasAPagar() {
  return <Contas direcao="PAYABLE" />;
}
