import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, DeviceMobile, Printer } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { AgendaDeFechamento, FechamentoDoParticipante } from '@controle/shared';
import { deCentavos, formatarValor, mesPorExtenso } from '@controle/shared';
import { api } from '@/lib/api';
import { useParametroDaUrl } from '@/lib/url';
import { erroDaFalha } from '@/lib/erros';
import { usePapel } from '@/features/espaco/use-espaco';
import { cn, comMaiuscula, deslocarMes, formatarData, formatarMes } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Cartao } from '@/components/ui/cartao';
import { PontoDeCor } from '@/components/ui/ponto-de-cor';
import { Input } from '@/components/ui/campo';
import { Carregando, Erro, Vazio } from '@/components/ui/estados';
import { SeletorDeMes } from '@/components/seletor-de-mes';
import { Valor } from '@/components/ui/valor';
import { PainelDeQuitacao } from '@/features/participantes/painel-quitacao';
import { quitavelNoFechamento } from '@/features/lancamentos/acoes-do-lancamento';
import { textoDoVencimento } from '@/features/lancamentos/vencimento';
import {
  selecaoDoFechamento,
  type TituloDoFechamento,
} from '@/features/participantes/selecao-do-fechamento';
import { useMesInicial } from '@/features/configuracoes/mes-inicial';

/**
 * O tamanho da página de cada formato de saída.
 *
 * **A4** é o papel, e o A4 de sempre.
 *
 * **Celular** é o formato em que esta folha de fato circula: um PDF enviado pelo WhatsApp e
 * aberto no telefone. Numa página A4, o leitor do celular encaixa a largura inteira na tela,
 * o texto fica ilegível, e quem dá zoom passa a arrastar de um lado para o outro em cada
 * linha — foi o que motivou este segundo formato.
 *
 * 100mm × 180mm é quase a proporção de uma tela de celular (1:1,8 contra 9:16). Cada página
 * cabe inteira na tela, no tamanho em que se lê, e a rolagem é só vertical.
 *
 * A largura também muda o **layout**: na impressão o viewport é a página, então 100mm
 * (≈378px) fica abaixo de todos os breakpoints e a folha sai no layout de celular, que é o
 * layout base deste app. O A4 (≈794px) passa de `sm:` e `md:` e sai no layout largo.
 *
 * A margem acompanha: 1,5cm dos dois lados numa folha de 10cm comeria um terço da largura.
 */
const FORMATOS = {
  a4: { tamanho: '210mm 297mm', margem: '1.5cm' },
  celular: { tamanho: '100mm 180mm', margem: '6mm' },
} as const;

/**
 * Imprime a tela no formato escolhido.
 *
 * `@page` não aceita seletor, então não dá para trocar o tamanho da página com uma classe no
 * `body`: a regra é global ao documento. O caminho é injetar a folha de estilo, imprimir, e
 * removê-la — o navegador lê o `@page` no momento em que a impressão é montada.
 *
 * A remoção fica no `finally`: se a pessoa cancelar o diálogo, a regra não pode ficar
 * pendurada e mudar o formato da próxima impressão feita de qualquer outra tela.
 */
function imprimir(formato: keyof typeof FORMATOS) {
  const { tamanho, margem } = FORMATOS[formato];
  const estilo = document.createElement('style');

  estilo.textContent = `@page { size: ${tamanho}; margin: ${margem}; }`;
  document.head.appendChild(estilo);

  try {
    window.print();
  } finally {
    estilo.remove();
  }
}

/**
 * Acerto de contas com um participante.
 *
 * A tela é ao mesmo tempo a conferência e o papel: o mesmo HTML vira a folha impressa, com
 * o CSS de impressão escondendo o que é navegação. Uma segunda montagem só para o PDF
 * divergiria da tela no primeiro ajuste, e o número conferido não seria o número impresso.
 */
export function Fechamento() {
  const { id = '' } = useParams();
  const clienteDeQuery = useQueryClient();
  // O mês em que a tela abre segue Configurações → Datas.
  const mesInicial = useMesInicial();
  const [mes, setMes] = useParametroDaUrl('mes', mesInicial);
  const [desmarcados, setDesmarcados] = useState<Set<string>>(new Set());
  const [quitando, setQuitando] = useState(false);
  // Quitar e mudar a agenda pedem papel de editor: a API recusa os outros com 403. Oferecer
  // o botão e só recusar no fim do formulário era pior que não oferecer (INI-003, rodada 4).
  const { podeEditar } = usePapel();

  const fechamento = useQuery({
    queryKey: ['fechamento', id, mes],
    queryFn: () => api.get<FechamentoDoParticipante>(`/participantes/${id}/fechamento?mes=${mes}`),
  });

  const dados = fechamento.data;

  const alternar = (lancamentoId: string) =>
    setDesmarcados((atual) => {
      const proximo = new Set(atual);

      if (proximo.has(lancamentoId)) proximo.delete(lancamentoId);
      else proximo.add(lancamentoId);

      return proximo;
    });

  const selecao = useMemo(
    () => selecaoDoFechamento(dados?.aReceber ?? [], dados?.aPagar ?? [], desmarcados),
    [dados, desmarcados],
  );

  const vazio = (dados?.aReceber.length ?? 0) + (dados?.aPagar.length ?? 0) === 0;
  const deOutraCasa = [...(dados?.aReceber ?? []), ...(dados?.aPagar ?? [])].filter(
    (item) => item.somenteLeitura,
  ).length;

  return (
    <div className="flex flex-col gap-4">
      {/* `sem-impressao`: navegação, setas e botões não pertencem a uma folha de papel. */}
      <div className="sem-impressao flex items-center justify-between gap-2">
        <Link
          to="/app/pessoas"
          className="flex min-h-11 items-center gap-1 text-sm text-texto-suave transition-colors hover:text-texto"
        >
          <ArrowLeft size={16} aria-hidden />
          Pessoas
        </Link>

        {/* Dois formatos, porque são dois destinos diferentes. Ver abaixo, em `imprimir`. */}
        <div className="flex items-center gap-2">
          <Button variante="secundaria" tamanho="pequeno" onClick={() => imprimir('celular')}>
            <DeviceMobile size={16} aria-hidden />
            Para o celular
          </Button>

          <Button variante="secundaria" tamanho="pequeno" onClick={() => imprimir('a4')}>
            <Printer size={16} aria-hidden />
            Em A4
          </Button>
        </div>
      </div>

      <div className="sem-impressao">
        <SeletorDeMes
          mes={mes}
          aoVoltar={() => setMes(deslocarMes(mes, -1))}
          aoAvancar={() => setMes(deslocarMes(mes, 1))}
        />
      </div>

      {fechamento.isLoading && <Carregando />}
      {fechamento.isError && (
        <Erro mensagem="Não foi possível carregar" aoTentarDeNovo={() => fechamento.refetch()} />
      )}

      {dados && (
        <>
          {/* O cabeçalho do papel: quem, qual mês, qual número. Na tela ele também serve,
              e é o que identifica a folha depois de impressa. */}
          {/* `wrap-anywhere`: o nome da pessoa pode ser uma palavra só de 80 letras, e sem
              quebra ele empurrava a tela inteira para a direita no celular. */}
          <header className="flex min-w-0 flex-col gap-1 border-b border-borda pb-3">
            <h1 className="text-lg font-semibold text-texto wrap-anywhere">
              Fechamento nº {dados.proximoNumero} — {dados.participante.nome}
            </h1>
            <p className="text-sm text-texto-suave">{comMaiuscula(formatarMes(dados.mes))}</p>
            <p className="text-xs text-texto-suave">
              Inclui o que vence até o fim do mês, mais as contas anteriores ainda em aberto.
            </p>
          </header>

          {vazio ? (
            <Vazio
              titulo="Nada a acertar"
              descricao={`Não há contas em aberto com ${dados.participante.nome} até ${formatarMes(dados.mes)}.`}
            />
          ) : (
            <>
              <Resumo
                aReceber={selecao.totalAReceber}
                aPagar={selecao.totalAPagar}
                vencidoAReceber={selecao.vencidoAReceber}
                vencidoAPagar={selecao.vencidoAPagar}
                saldo={deCentavos(selecao.saldoEmCentavos)}
                nome={dados.participante.nome}
                porCartao={dados.totaisPorCartao}
              />

              {/* O papel vai para o participante, então os títulos falam com **ele**: o que
                  aqui é "a receber" é, do outro lado da folha, o que ele deve. Manter o texto
                  da tela faria quem recebe ler a própria dívida como crédito. */}
              <Secao
                titulo="A receber"
                tituloImpresso="Você deve"
                tom="entrada"
                itens={dados.aReceber}
                desmarcados={desmarcados}
                aoAlternar={alternar}
              />

              <Secao
                titulo="A pagar"
                tituloImpresso="Você tem a receber"
                tom="saida"
                itens={dados.aPagar}
                desmarcados={desmarcados}
                aoAlternar={alternar}
              />

              <Agenda
                participanteId={id}
                nome={dados.participante.nome}
                agenda={dados.agenda}
                somenteLeitura={!podeEditar}
                aoMudar={() => {
                  void clienteDeQuery.invalidateQueries({ queryKey: ['avisos'] });

                  return fechamento.refetch();
                }}
              />

              <div className="sem-impressao flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
                {deOutraCasa > 0 && (
                  <p className="text-sm text-texto-suave sm:mr-auto">
                    {deOutraCasa === 1
                      ? '1 conta é de outra casa e fica fora da quitação: quem quita é quem está nela.'
                      : `${deOutraCasa} contas são de outra casa e ficam fora da quitação: quem quita é quem está nela.`}
                  </p>
                )}

                {podeEditar ? (
                  <Button
                    largura="cheia"
                    onClick={() => setQuitando(true)}
                    disabled={selecao.ids.length === 0}
                    className="sm:w-auto"
                  >
                    Quitar {selecao.ids.length} conta{selecao.ids.length === 1 ? '' : 's'}
                  </Button>
                ) : (
                  <p className="text-sm text-texto-suave">
                    Só leitura: quem quita é quem edita nesta casa.
                  </p>
                )}
              </div>
            </>
          )}

          <PainelDeQuitacao
            aberto={quitando}
            aoFechar={() => setQuitando(false)}
            participanteId={id}
            mes={mes}
            numero={dados.proximoNumero}
            nomeDoParticipante={dados.participante.nome}
            lancamentosIds={selecao.ids}
            saldoEmCentavos={selecao.saldoEmCentavos}
            aoConcluir={() => {
              setDesmarcados(new Set());
              return fechamento.refetch();
            }}
          />
        </>
      )}
    </div>
  );
}

function Resumo({
  aReceber,
  aPagar,
  vencidoAReceber,
  vencidoAPagar,
  saldo,
  nome,
  porCartao,
}: {
  aReceber: string;
  aPagar: string;
  vencidoAReceber: string;
  vencidoAPagar: string;
  saldo: string;
  nome: string;
  porCartao: FechamentoDoParticipante['totaisPorCartao'];
}) {
  const positivo = !saldo.startsWith('-');

  return (
    <Cartao className="flex flex-col gap-3 p-4">
      {/*
       * O saldo abre o resumo, grande, e sem sinal.
       *
       * É o número da conversa — "quanto dá no fim" —, e vinha por último, do tamanho dos
       * parciais que o compõem. Os totais que o formam ficam abaixo, para quem quiser
       * conferir de onde ele saiu.
       *
       * O sinal sai porque **a frase diz melhor**: "+R$ 50" não informa quem paga quem, e
       * "Mãe deve a você" informa. A regra de nunca deixar a cor sozinha continua valendo —
       * o que a acompanha aqui é a frase, que é mais explícita que um `+`.
       */}
      <div className="flex flex-col gap-1 border-b border-borda pb-3">
        <span className="text-sm font-medium text-texto-suave">Saldo do acerto</span>

        <Valor
          valor={saldo.replace('-', '')}
          tom={saldo === '0.00' ? 'neutro' : positivo ? 'positivo' : 'negativo'}
          tamanho="grande"
        />

        <span className="text-sm text-texto-suave wrap-anywhere">
          {saldo === '0.00' ? (
            'As contas se anulam'
          ) : (
            <>
              {/* O papel vai para o participante: na folha, quem lê é ele. */}
              <span className="sem-impressao">
                {positivo ? `${nome} deve a você` : `Você deve a ${nome}`}
              </span>
              <span className="apenas-impressao-inline">
                {positivo ? 'Você deve este valor' : 'Você tem este valor a receber'}
              </span>
            </>
          )}
        </span>
      </div>

      {/* Os totais seguem os títulos das seções, e invertem junto na folha impressa. */}
      <Linha
        rotulo="Total a receber"
        rotuloImpresso="Total que você deve"
        tom="entrada"
        valor={aReceber}
        vencido={vencidoAReceber}
      />
      <Linha
        rotulo="Total a pagar"
        rotuloImpresso="Total que você tem a receber"
        tom="saida"
        valor={aPagar}
        vencido={vencidoAPagar}
      />

      {/* Quanto vem de cada cartão, logo abaixo dos totais. É a pergunta que se faz antes de
          conferir linha por linha: "o que é do Nubank" — e somar as compras à mão para
          chegar nesse número é justamente o trabalho que o resumo existe para poupar. */}
      {porCartao.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-borda pt-3">
          <span className="text-xs font-medium uppercase tracking-wide text-texto-suave">
            Por cartão
          </span>

          {porCartao.map((cartao) => (
            <div key={cartao.cartaoId} className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2 text-sm text-texto-suave">
                <PontoDeCor cor={cartao.cor} className="size-2" />
                <span className="truncate">{cartao.nome}</span>
              </span>

              <Valor valor={cartao.total} />
            </div>
          ))}
        </div>
      )}
    </Cartao>
  );
}

function Linha({
  rotulo,
  rotuloImpresso,
  tom,
  valor,
  vencido,
}: {
  rotulo: string;
  /** O mesmo rótulo dito para quem recebe a folha, onde os lados se invertem. */
  rotuloImpresso?: string;
  /**
   * De que lado do dinheiro a linha está, para a cor.
   *
   * A mesma do título da seção correspondente: o total e a lista que ele resume precisam se
   * reconhecer de relance, e um rótulo cinza no resumo não se liga ao "A receber" azul logo
   * abaixo. Ausente é neutro — o "Por cartão" não tem lado.
   */
  tom?: 'entrada' | 'saida';
  valor: string;
  /** Quanto do total já venceu. Some quando é zero — não há o que separar. */
  vencido?: string;
}) {
  const temVencido = vencido !== undefined && vencido !== '0.00';

  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center justify-between gap-3">
        <span
          className={cn(
            'text-sm font-medium',
            tom === 'entrada'
              ? 'text-entrada'
              : tom === 'saida'
                ? 'text-saida'
                : 'text-texto-suave',
          )}
        >
          {rotuloImpresso ? (
            <>
              <span className="sem-impressao">{rotulo}</span>
              <span className="apenas-impressao-inline">{rotuloImpresso}</span>
            </>
          ) : (
            rotulo
          )}
        </span>
        <Valor valor={valor} />
      </div>

      {/* O quanto do total já venceu, quando há. R$ 500 a receber com R$ 450 vencidos não é
          a mesma situação de R$ 500 que ainda vão vencer, e o total sozinho não distingue. */}
      {temVencido && (
        <span className="text-xs text-negativo">
          {formatarValor(vencido)} já vencido{vencido === valor ? ' (tudo)' : ''}
        </span>
      )}
    </div>
  );
}

function Secao({
  titulo,
  tituloImpresso,
  tom,
  itens,
  desmarcados,
  aoAlternar,
}: {
  titulo: string;
  /** O mesmo título dito para quem recebe a folha, onde os lados se invertem. */
  tituloImpresso: string;
  tom: 'entrada' | 'saida';
  itens: TituloDoFechamento[];
  desmarcados: Set<string>;
  aoAlternar: (id: string) => void;
}) {
  if (itens.length === 0) return null;

  // O que já venceu vem antes: numa conversa de acerto, é por essas contas que se começa.
  const vencidos = itens.filter((item) => item.atrasado);
  const doMes = itens.filter((item) => !item.atrasado);

  return (
    <section className="flex flex-col gap-3">
      <h2
        className={cn('text-lg font-semibold', tom === 'entrada' ? 'text-entrada' : 'text-saida')}
      >
        {/* Os dois textos no mesmo lugar, um por meio: quem editar um vê o outro ao lado, e
            não há como corrigir o da tela esquecendo o do papel. */}
        <span className="sem-impressao">{titulo}</span>
        <span className="apenas-impressao-inline">{tituloImpresso}</span>
      </h2>

      {vencidos.length > 0 && (
        <Grupo
          titulo="Vencidos"
          itens={vencidos}
          desmarcados={desmarcados}
          aoAlternar={aoAlternar}
        />
      )}

      {doMes.length > 0 && (
        <Grupo
          // O rótulo do grupo do mês só aparece quando há vencidos acima: sozinho, ele
          // repetiria o mês que o cabeçalho da folha já anuncia.
          titulo={vencidos.length > 0 ? 'A vencer' : null}
          itens={doMes}
          desmarcados={desmarcados}
          aoAlternar={aoAlternar}
        />
      )}
    </section>
  );
}

/** Do lançamento mais recente para o mais antigo, dentro de cada grupo. */
function porDataDecrescente(a: TituloDoFechamento, b: TituloDoFechamento) {
  return new Date(b.dataDoLancamento).getTime() - new Date(a.dataDoLancamento).getTime();
}

/**
 * Um grupo da seção, com as compras de cartão separadas do resto.
 *
 * São duas conversas diferentes. A compra no cartão se confere contra a fatura, linha por
 * linha; o empréstimo e a cota de rolê se conferem de memória. Misturados, quem recebe o papel
 * lê trinta linhas de extrato e perde no meio delas o título de R$ 500 que importava.
 *
 * O subtítulo só aparece quando os dois existem: com um tipo só, ele rotularia uma divisão
 * que não há.
 */
function Grupo({
  titulo,
  itens,
  desmarcados,
  aoAlternar,
}: {
  titulo: string | null;
  itens: TituloDoFechamento[];
  desmarcados: Set<string>;
  aoAlternar: (id: string) => void;
}) {
  const doCartao = itens.filter((item) => item.cartaoId).sort(porDataDecrescente);
  const avulsos = itens.filter((item) => !item.cartaoId).sort(porDataDecrescente);
  const misturado = doCartao.length > 0 && avulsos.length > 0;

  return (
    <div className="flex flex-col gap-2">
      {titulo && (
        <h3 className="text-xs font-medium uppercase tracking-wide text-texto-suave">{titulo}</h3>
      )}

      {doCartao.length > 0 && (
        <Linhas
          titulo={misturado ? 'Compras no cartão' : null}
          itens={doCartao}
          desmarcados={desmarcados}
          aoAlternar={aoAlternar}
        />
      )}

      {avulsos.length > 0 && (
        <Linhas
          titulo={misturado ? 'Outros lançamentos' : null}
          itens={avulsos}
          desmarcados={desmarcados}
          aoAlternar={aoAlternar}
        />
      )}
    </div>
  );
}

function Linhas({
  titulo,
  itens,
  desmarcados,
  aoAlternar,
}: {
  titulo: string | null;
  itens: TituloDoFechamento[];
  desmarcados: Set<string>;
  aoAlternar: (id: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      {titulo && <h4 className="text-xs text-texto-suave">{titulo}</h4>}

      <ul className="flex flex-col gap-2">
        {itens.map((item) => {
          const quitavel = quitavelNoFechamento(item);
          const incluido = quitavel && !desmarcados.has(item.id);

          return (
            <li key={item.id}>
              {/* A linha inteira é o alvo do toque: uma caixa de 16px é alvo ruim no
                  celular, e aqui marcar e desmarcar é a ação principal da tela. */}
              <label
                className={cn(
                  'flex min-h-14 items-center gap-3 rounded-padrao border border-borda p-3 transition-colors',
                  quitavel ? 'cursor-pointer hover:bg-superficie-2' : 'cursor-not-allowed',
                  !incluido && 'opacity-50',
                )}
              >
                <input
                  type="checkbox"
                  checked={incluido}
                  disabled={!quitavel}
                  onChange={() => aoAlternar(item.id)}
                  aria-label={`Incluir ${item.apelido ?? item.descricao} no fechamento`}
                  className="sem-impressao h-4 w-4 shrink-0"
                />

                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  {/* O apelido do fornecedor em destaque e a descrição do banco embaixo. A
                      descrição não some: é ela que está no extrato, e quem confere o papel
                      contra a fatura precisa dela. */}
                  <span className="truncate text-sm text-texto">
                    {item.apelido ?? item.descricao}
                  </span>

                  {item.apelido && (
                    <span className="truncate text-xs text-texto-suave">{item.descricao}</span>
                  )}

                  {/* As duas datas, porque respondem coisas diferentes: **quando foi** é o
                      que identifica o gasto para quem confere o papel, e **quando vence** é
                      o que decide se está atrasado. Uma compra de 3 de agosto no cartão
                      vence em 6 de setembro, e só o vencimento não diz que gasto foi esse. */}
                  <span className="text-xs text-texto-suave">
                    Lançado {formatarData(item.dataDoLancamento)} · vence {textoDoVencimento(item)}
                    {item.atrasado && ' · atrasado'}
                    {item.status === 'PARTIAL' && ' · parcial'}
                    {quitavel && !incluido && ' · fora deste fechamento'}
                  </span>

                  {/* O motivo por escrito, e não só a caixa desabilitada: sem ele, a linha
                      apagada parece um defeito da tela. */}
                  {item.somenteLeitura ? (
                    <span className="sem-impressao text-xs text-texto-suave">
                      Só leitura · lançado em outra casa, só quem está nela quita
                    </span>
                  ) : (
                    item.aguardandoConfirmacao && (
                      <span className="sem-impressao text-xs text-texto-suave">
                        Você já avisou que pagou; aguarda a confirmação de quem recebe
                      </span>
                    )
                  )}

                  {/* De qual cartão veio, e de qual fatura dele. Sem o cartão, quem racha
                      dois cartões com a mesma pessoa não sabe onde conferir; sem o mês, não
                      sabe qual fatura abrir — um fechamento junta o que está em aberto de
                      vários meses. */}
                  {item.cartao && (
                    <span className="flex items-center gap-1.5 text-xs text-texto-suave">
                      <PontoDeCor cor={item.cartaoCor} className="size-2" />
                      {/* Sem `capitalize` aqui: ele age palavra a palavra e sairia "Fatura
                          De Setembro De 2026". No meio da frase, o mês fica em minúscula. */}
                      <span>
                        {item.cartao}
                        {item.mesDaFatura && ` · fatura de ${formatarMes(item.mesDaFatura)}`}
                      </span>
                    </span>
                  )}
                </div>

                {/* O que este título soma ao acerto: o já declarado sai da conta. */}
                <Valor valor={item.restanteNoAcerto} />
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * A combinação de repetir o fechamento todo mês.
 *
 * Ela **não** fecha nada sozinha: marca a partir de que dia o acerto do mês anterior passa
 * a ser cobrado na tela e nos avisos. Fechar por conta própria quitaria títulos sem ninguém
 * conferir, e a conferência é a razão de o fechamento existir.
 */
function Agenda({
  participanteId,
  nome,
  agenda,
  somenteLeitura,
  aoMudar,
}: {
  participanteId: string;
  nome: string;
  agenda: AgendaDeFechamento | null;
  /** Leitor e colaborador veem a combinação, mas não a mudam: a API recusaria. */
  somenteLeitura: boolean;
  aoMudar: () => Promise<unknown>;
}) {
  const ativa = agenda?.ativa ?? false;
  const [dia, setDia] = useState(agenda?.diaDoMes ?? 1);
  const [erro, setErro] = useState<string | null>(null);

  const definir = useMutation({
    mutationFn: (dados: { ativa: boolean; diaDoMes: number }) =>
      api.put(`/participantes/${participanteId}/fechamento/agenda`, dados),
    onSuccess: () => {
      setErro(null);
      return aoMudar();
    },
    onError: (falha) => setErro(erroDaFalha(falha, 'Não foi possível salvar o dia').mensagem),
  });

  // Confere antes de enviar: a API recusa fora de 1–31, e a recusa chegava sem frase nenhuma
  // na tela, com o campo ainda mostrando o número que não foi salvo.
  const salvar = (ligada: boolean) => {
    const valido = Number.isInteger(dia) && dia >= 1 && dia <= 31;

    // Desligar não depende do dia: vai o último salvo, e o campo inválido some junto.
    if (!ligada) {
      if (!valido) setDia(agenda?.diaDoMes ?? 1);
      definir.mutate({ ativa: false, diaDoMes: valido ? dia : (agenda?.diaDoMes ?? 1) });
      return;
    }

    if (!valido) {
      setErro('Use um dia de 1 a 31');
      return;
    }

    definir.mutate({ ativa: true, diaDoMes: dia });
  };

  const situacao = (
    <p className="text-xs text-texto-suave">
      {agenda?.mesPendente
        ? `O acerto de ${mesPorExtenso(agenda.mesPendente)} está esperando.`
        : 'Nada esperando agora. O aviso aparece quando o mês fechar.'}
      {agenda?.ultimoMes && ` Último fechado: ${mesPorExtenso(agenda.ultimoMes)}.`}
    </p>
  );

  if (somenteLeitura) {
    // Sem combinação, não há o que mostrar a quem não pode criá-la.
    if (!ativa) return null;

    return (
      <Cartao className="sem-impressao flex flex-col gap-2 p-4">
        <p className="text-sm text-texto wrap-anywhere">
          As contas com {nome} são acertadas todo mês, a partir do dia {agenda?.diaDoMes}.
        </p>
        {situacao}
      </Cartao>
    );
  }

  return (
    <Cartao className="sem-impressao flex flex-col gap-3 p-4">
      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-texto">
        <input
          type="checkbox"
          checked={ativa}
          onChange={(evento) => salvar(evento.target.checked)}
          className="h-4 w-4"
        />
        <span className="min-w-0 wrap-anywhere">Acertar as contas com {nome} todo mês</span>
      </label>

      {ativa && (
        <>
          <label className="flex flex-wrap items-center gap-2 text-sm text-texto-suave">
            A partir do dia
            <Input
              type="number"
              min={1}
              max={31}
              step={1}
              value={dia}
              onChange={(evento) => {
                setDia(Number(evento.target.value));
                setErro(null);
              }}
              onBlur={() => salvar(true)}
              className="w-20"
              aria-label="Dia do mês"
              aria-invalid={erro ? true : undefined}
              aria-describedby={erro ? 'erro-do-dia-do-mes' : undefined}
            />
            de cada mês
          </label>

          {situacao}
        </>
      )}

      {/* Fora do bloco `ativa`: a falha ao **ligar** deixa a caixa desmarcada, e o aviso
          dentro do bloco nunca aparecia — o 403 passava em silêncio (INI-003, rodada 4). */}
      {erro && (
        <p id="erro-do-dia-do-mes" role="alert" className="text-xs text-negativo wrap-anywhere">
          {erro}
        </p>
      )}
    </Cartao>
  );
}
