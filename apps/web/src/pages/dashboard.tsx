import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CaretRight,
  SquaresFour,
  UsersThree,
  Warning,
} from '@phosphor-icons/react';
import { Link } from 'react-router-dom';
import type {
  BlocoDoDashboard,
  Dashboard as TipoDeDashboard,
  LeituraDoSaldo,
  LinhaDoDashboard,
} from '@controle/shared';
import { formatarValor } from '@controle/shared';
import { api } from '@/lib/api';
import { DetalheDoSaldoPainel } from '@/features/lancamentos/detalhe-do-saldo';
import { usePreferenciasDoDashboard } from '@/features/configuracoes/preferencias-do-dashboard';
import { cn, deslocarMes } from '@/lib/utils';
import { useParametroDaUrl } from '@/lib/url';
import { Cartao, TituloDaSecao } from '@/components/ui/cartao';
import { Carregando, Erro } from '@/components/ui/estados';
import { SeletorDeMes } from '@/components/seletor-de-mes';
import { Valor } from '@/components/ui/valor';
import { useMesInicial } from '@/features/configuracoes/mes-inicial';

/**
 * O mês inteiro numa tela.
 *
 * A tela responde uma pergunta dominante — "como está este mês?" — e todo o resto é caminho
 * para a tela que resolve. Por isso cada bloco leva **o número que a pessoa tocou** até o
 * destino: o link carrega o mês e o filtro, e o total da lista de destino bate com o do
 * card. Um "ver todos" que abrisse a lista inteira faria o número mudar no caminho, e é
 * assim que se perde a confiança num sistema de dinheiro.
 */
export function Dashboard() {
  const [detalhando, setDetalhando] = useState<LeituraDoSaldo | null>(null);
  // O mês em que a tela abre segue Configurações → Datas.
  const mesInicial = useMesInicial();
  const [mes, setMes] = useParametroDaUrl('mes', mesInicial);

  const dashboard = useQuery({
    queryKey: ['dashboard', mes],
    queryFn: () => api.get<TipoDeDashboard>(`/dashboard?mes=${mes}`),
  });

  const dados = dashboard.data;
  // O que a pessoa desligou em Configurações → Dashboard.
  const { visivel } = usePreferenciasDoDashboard();
  const algumCard = (
    ['saldo-realizado', 'so-meu', 'saldo-previsto', 'com-estimativas'] as const
  ).some(visivel);

  return (
    <>
      <TituloDaSecao
        titulo="Dashboard"
        descricao="O mês inteiro numa tela: o que entrou, o que falta e para onde foi."
      />

      <SeletorDeMes
        mes={mes}
        aoVoltar={() => setMes(deslocarMes(mes, -1))}
        aoAvancar={() => setMes(deslocarMes(mes, 1))}
      />

      {dashboard.isLoading && <Carregando linhas={5} />}
      {dashboard.isError && (
        <Erro
          mensagem="Não foi possível carregar o mês"
          aoTentarDeNovo={() => dashboard.refetch()}
        />
      )}

      {dados && (
        <>
          {/* Quatro leituras do mesmo mês, em ordem de firmeza.

              O realizado ganha a borda de destaque porque é fato. "Só meu" desconta o que
              vai voltar de terceiros. Os dois últimos diferem no que fazem com a assinatura
              de cartão ainda não cobrada: o primeiro a ignora, o segundo a soma.

              Cada cartão muda **um** eixo em relação ao anterior. Um cartão que mudasse dois
              de uma vez deixaria de ser comparável com os vizinhos, e a fileira viraria
              quatro números soltos em vez de uma progressão.

              Duas colunas a partir de `sm:` e quatro só em `xl:`: com quatro lado a lado num
              notebook, o valor grande quebra em duas linhas na casa dos milhares. */}
          {algumCard && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {visivel('saldo-realizado') && (
                <CartaoDeSaldo
                  titulo="Saldo realizado"
                  auxilio="O que de fato entrou e saiu até agora"
                  dados={dados.saldoRealizado}
                  destacado
                  aoAbrir={() => setDetalhando('REALIZADO')}
                />
              )}
              {visivel('so-meu') && (
                <CartaoDeSaldo
                  titulo="Só meu"
                  auxilio="Sem o que é de terceiros, dos dois lados"
                  dados={dados.saldoSoMeu}
                  aoAbrir={() => setDetalhando('SO_MEU')}
                />
              )}
              {visivel('saldo-previsto') && (
                <CartaoDeSaldo
                  titulo="Saldo previsto"
                  auxilio="Contando só o que o cartão já confirmou"
                  dados={dados.saldoPrevisto}
                  aoAbrir={() => setDetalhando('PREVISTO')}
                />
              )}
              {visivel('com-estimativas') && (
                <CartaoDeSaldo
                  titulo="Com estimativas"
                  auxilio="Somando as assinaturas ainda não cobradas"
                  dados={dados.saldoPrevistoComEstimativas}
                  aoAbrir={() => setDetalhando('COM_ESTIMATIVAS')}
                />
              )}
            </div>
          )}

          {visivel('atrasados') && dados.atrasados > 0 && (
            <Link to={`/app/a-pagar?mes=${mes}`}>
              <Cartao className="flex items-center gap-3 border-atencao/40 p-4 transition-colors hover:bg-superficie-2">
                <Warning size={20} aria-hidden className="shrink-0 text-atencao" />
                <span className="flex-1 text-sm text-texto">
                  {dados.atrasados === 1
                    ? '1 lançamento venceu sem baixa'
                    : `${dados.atrasados} lançamentos venceram sem baixa`}
                </span>
                <CaretRight size={16} aria-hidden className="shrink-0 text-texto-suave" />
              </Cartao>
            </Link>
          )}

          {visivel('a-pagar') && (
            <Secao
              titulo="A pagar"
              Icone={ArrowUp}
              total={dados.aPagar.total}
              tom="saida"
              blocos={dados.aPagar.blocos.map((bloco) => ({
                ...bloco,
                destino: `/app/a-pagar?mes=${mes}&filtro=${bloco.filtro}`,
              }))}
            />
          )}

          {/* O outro lado do mês, depois do a pagar: a pergunta que abre o app é "quanto eu
              devo", e o que entra vem em seguida. Dois blocos porque cobrar de alguém
              depende de uma conversa e um salário não depende de nada. */}
          {visivel('a-receber') && (
            <Secao
              titulo="A receber"
              Icone={ArrowDown}
              total={dados.aReceber.total}
              tom="entrada"
              blocos={dados.aReceber.blocos.map((bloco) => ({
                ...bloco,
                tom: 'entrada' as const,
                destino:
                  bloco.chave === 'a-receber-participantes'
                    ? `/app/participantes?mes=${mes}`
                    : `/app/a-receber?mes=${mes}`,
              }))}
            />
          )}

          {visivel('categorias') && (
            <Secao
              titulo="Por categoria"
              Icone={SquaresFour}
              blocos={[
                {
                  chave: 'despesas',
                  titulo: 'Despesas',
                  total: dados.categorias.despesas.total,
                  quantidade: dados.categorias.despesas.linhas.length,
                  linhas: dados.categorias.despesas.linhas,
                  destino: `/app/categorias?mes=${mes}&direcao=PAYABLE`,
                  tom: 'saida' as const,
                },
                {
                  chave: 'entradas',
                  titulo: 'Entradas',
                  total: dados.categorias.entradas.total,
                  quantidade: dados.categorias.entradas.linhas.length,
                  linhas: dados.categorias.entradas.linhas,
                  destino: `/app/categorias?mes=${mes}&direcao=RECEIVABLE`,
                  tom: 'entrada' as const,
                },
              ]}
            />
          )}

          {visivel('participantes') && (
            <Secao
              titulo="Participantes"
              Icone={UsersThree}
              blocos={[
                {
                  chave: 'a-receber',
                  titulo: 'Receber',
                  total: dados.participantes.aReceber.total,
                  quantidade: dados.participantes.aReceber.quantidade,
                  linhas: dados.participantes.aReceber.linhas,
                  destino: `/app/participantes?mes=${mes}`,
                  tom: 'entrada' as const,
                },
                {
                  chave: 'a-pagar',
                  titulo: 'Pagar',
                  total: dados.participantes.aPagar.total,
                  quantidade: dados.participantes.aPagar.quantidade,
                  linhas: dados.participantes.aPagar.linhas,
                  destino: `/app/participantes?mes=${mes}`,
                  tom: 'saida' as const,
                },
              ]}
            />
          )}
        </>
      )}

      {/* O título do painel repete o do card tocado: sem ele, quatro painéis iguais abrindo
          sobre quatro números diferentes não dizem qual deles está sendo explicado. */}
      <DetalheDoSaldoPainel
        leitura={detalhando}
        titulo={detalhando ? ROTULO_DA_LEITURA[detalhando] : ''}
        mes={mes}
        aoFechar={() => setDetalhando(null)}
      />
    </>
  );
}

const ROTULO_DA_LEITURA: Record<LeituraDoSaldo, string> = {
  REALIZADO: 'Saldo realizado',
  SO_MEU: 'Só meu',
  PREVISTO: 'Saldo previsto',
  COM_ESTIMATIVAS: 'Com estimativas',
};

/**
 * Um card de saldo, que abre o detalhamento ao ser tocado.
 *
 * O card inteiro é o alvo, e não um link discreto num canto: o número é a coisa que a pessoa
 * está olhando, e é nele que ela toca quando quer saber de onde ele veio.
 */
function CartaoDeSaldo({
  titulo,
  auxilio,
  dados,
  destacado,
  aoAbrir,
}: {
  titulo: string;
  auxilio: string;
  dados: { entradas: string; saidas: string; saldo: string };
  destacado?: boolean;
  aoAbrir: () => void;
}) {
  return (
    // O botão embrulha o cartão, como a lista de faturas faz com o `Link`: mantém o `Cartao`
    // sendo só aparência e deixa o alvo de toque cobrir o número inteiro.
    <button
      type="button"
      onClick={aoAbrir}
      aria-label={`Ver de onde vem o ${titulo.toLowerCase()}`}
      className="text-left"
    >
      <Cartao
        className={cn(
          'flex h-full flex-col gap-4 p-5 transition-colors hover:bg-superficie-2',
          destacado && 'border-destaque',
        )}
      >
        <div className="flex flex-col gap-0.5">
          <p className="text-sm font-medium text-texto-suave">{titulo}</p>
          <p className="text-xs text-texto-suave">{auxilio}</p>
        </div>

        <Valor valor={dados.saldo} tom="automatico" tamanho="grande" />

        {/* Sempre uma embaixo da outra, em todos os cards: lado a lado, "R$ 7.842,71" não
            cabia e encostava na borda, e quebrar só onde não cabe deixava cada card de um
            jeito. */}
        <div className="flex flex-col gap-2">
          {[
            { rotulo: 'Entradas', valor: dados.entradas, cor: 'text-entrada', Icone: ArrowDown },
            { rotulo: 'Saídas', valor: dados.saidas, cor: 'text-saida', Icone: ArrowUp },
          ].map(({ rotulo, valor, cor, Icone }) => (
            <div key={rotulo} className="flex flex-col gap-0.5">
              <span className="flex items-center gap-1.5 text-xs text-texto-suave">
                <Icone size={12} aria-hidden className={cor} />
                {rotulo}
              </span>
              <span className={cn('text-sm font-medium tabular-nums', cor)}>
                {formatarValor(valor)}
              </span>
            </div>
          ))}
        </div>
      </Cartao>
    </button>
  );
}

/**
 * Um bloco já com o destino resolvido.
 *
 * `realizado` e `previsto` são opcionais porque só os blocos de a pagar e a receber os têm:
 * eles saem de lançamentos com baixa, e categoria e participante são recortes de outra
 * natureza — não existe "categoria realizada".
 */
type BlocoDaTela = Omit<BlocoDoDashboard, 'filtro' | 'realizado' | 'previsto'> & {
  destino: string;
  tom?: 'entrada' | 'saida';
  realizado?: string;
  previsto?: string;
};

function Secao({
  titulo,
  Icone,
  total,
  tom,
  blocos,
}: {
  titulo: string;
  Icone: typeof ArrowUp;
  total?: string;
  tom?: 'entrada' | 'saida';
  blocos: BlocoDaTela[];
}) {
  // Um bloco vazio não vira caixa vazia: ela ocupa o mesmo espaço da que tem conteúdo e
  // faz a seção parecer quebrada. Sem nenhum bloco, a seção inteira sai da tela.
  const comConteudo = blocos.filter((bloco) => bloco.linhas.length > 0);

  if (comConteudo.length === 0) return null;

  return (
    <Cartao className="flex flex-col gap-3 p-5">
      <div className="flex items-center gap-2.5">
        <Icone size={18} aria-hidden className="text-texto-suave" />
        <h2 className="flex-1 text-base font-semibold text-texto">{titulo}</h2>
        {total && (
          <span
            className={cn(
              'text-base font-semibold tabular-nums',
              tom === 'saida' ? 'text-saida' : tom === 'entrada' ? 'text-entrada' : 'text-texto',
            )}
          >
            {formatarValor(total)}
          </span>
        )}
      </div>

      <div className="flex flex-col gap-3 md:flex-row">
        {comConteudo.map((bloco) => (
          <Bloco key={bloco.chave} bloco={bloco} />
        ))}
      </div>
    </Cartao>
  );
}

function Bloco({ bloco }: { bloco: BlocoDaTela }) {
  return (
    <div className="flex flex-1 flex-col gap-2 rounded-padrao border border-borda bg-fundo p-3.5">
      <div className="flex items-center gap-2">
        <span className="flex-1 text-sm font-medium text-texto-suave">{bloco.titulo}</span>
        <span
          className={cn(
            'text-sm font-semibold tabular-nums',
            bloco.tom === 'saida'
              ? 'text-saida'
              : bloco.tom === 'entrada'
                ? 'text-entrada'
                : 'text-texto',
          )}
        >
          {formatarValor(bloco.total)}
        </span>
      </div>

      {/* Quanto do bloco já teve baixa, e quanto o mês inteiro soma.

          Os rótulos são "baixado" e "total do mês", e não "realizado" e "previsto", porque
          essas duas palavras já significam outra coisa na fatura: lá, realizado é o que veio
          no extrato e previsto é a assinatura projetada. O mesmo par de palavras respondendo
          duas perguntas diferentes na mesma tela fazia ler R$ 0,00 de realizado no cartão e
          concluir que a fatura estava zerada, quando o que estava zerado era o pagamento. */}
      {bloco.realizado !== undefined && bloco.previsto !== undefined && (
        <div className="flex gap-4 border-b border-borda pb-2">
          {[
            { rotulo: 'Baixado', valor: bloco.realizado },
            { rotulo: 'Total do mês', valor: bloco.previsto },
          ].map(({ rotulo, valor }) => (
            <div key={rotulo} className="flex flex-col gap-0.5">
              <span className="text-[11px] text-texto-suave">{rotulo}</span>
              <span className="text-xs font-medium tabular-nums text-texto-suave">
                {formatarValor(valor)}
              </span>
            </div>
          ))}
        </div>
      )}

      <ul className="flex flex-col gap-1.5">
        {bloco.linhas.map((linha) => (
          <li key={linha.id ?? linha.rotulo}>
            <Linha linha={linha} />
          </li>
        ))}
      </ul>

      {/* O link leva o mês e o filtro do bloco: o total da tela de destino bate com o
          número acima, e é isso que faz o caminho valer a pena. */}
      <Link
        to={bloco.destino}
        className="flex min-h-11 items-center justify-end gap-1 text-xs text-destaque transition-opacity hover:opacity-80"
      >
        {bloco.quantidade > bloco.linhas.length
          ? `ver todos os ${bloco.quantidade}`
          : 'ver na lista'}
        <CaretRight size={12} aria-hidden />
      </Link>
    </div>
  );
}

function Linha({ linha }: { linha: LinhaDoDashboard }) {
  return (
    <div className="flex min-h-9 items-center gap-2.5 rounded-padrao bg-superficie-2 px-3 py-1.5">
      <span
        aria-hidden
        className="size-2 shrink-0 rounded-full"
        style={{ backgroundColor: linha.cor ?? 'var(--cor-texto-suave)' }}
      />

      <span className="min-w-0 flex-1 truncate text-sm text-texto">{linha.rotulo}</span>

      {linha.atrasado && <span className="shrink-0 text-xs text-negativo">atrasado</span>}

      <span className="shrink-0 text-sm tabular-nums text-texto">{formatarValor(linha.valor)}</span>
    </div>
  );
}
