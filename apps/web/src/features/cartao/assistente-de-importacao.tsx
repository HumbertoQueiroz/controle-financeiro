import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CaretRight, Plus, Warning } from '@phosphor-icons/react';
import { useRef, useState, type FormEvent } from 'react';
import type {
  AcaoDoPagamento,
  Cartao,
  Pessoa,
  PagamentoDaPrevia,
  PreviaDaImportacao,
  RatearLancamento,
  ResultadoDaImportacao,
} from '@controle/shared';
import { deCentavos, formatarValor, paraCentavos, somarCentavos } from '@controle/shared';
import { api } from '@/lib/api';
import { useAutenticacao } from '@/auth/auth-context';
import { pessoasEscolhiveis } from '@/features/pessoas/pessoas-escolhiveis';
import { DIA_DA_VIRADA, cn, formatarData, formatarMes, rotuloDaFatura } from '@/lib/utils';
import { mesDoCartao, useModoDoMes } from '@/features/configuracoes/mes-inicial';
import { Button } from '@/components/ui/button';
import { Campo, Input, Select } from '@/components/ui/campo';
import { Cartao as CartaoUi } from '@/components/ui/cartao';
import { Painel } from '@/components/ui/painel';
import { Valor } from '@/components/ui/valor';
import { SeletorDeCategoria } from '@/features/categorias/seletor-de-categoria';
import { SeletorDePessoa } from '@/features/pessoas/seletor-de-pessoa';
import { PainelDeRateio, type CompraARatear } from '@/features/cartao/painel-de-rateio';
import { SeletorDeCartao } from './seletor-de-cartao';

/** Uma cota do rateio lançado ainda na classificação, antes de a linha existir no banco. */
type CotaLocal = { pessoaId: string; valor: string };

type Etapa = 'arquivo' | 'classificar' | 'resultado';

/** Meses ao redor do escolhido, para corrigir a fatura de um lançamento específico. */
function mesesVizinhos(mes: string): string[] {
  const [ano, numero] = mes.split('-').map(Number);

  return [-2, -1, 0, 1, 2].map((passo) => {
    const data = new Date(Date.UTC(ano!, numero! - 1 + passo, 1));

    return `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(2, '0')}`;
  });
}

/**
 * Importação da fatura, em duas etapas.
 *
 * A primeira lê o arquivo e não grava nada; a segunda grava o que a pessoa classificou.
 * Gravar antes de perguntar deixaria lançamento errado no sistema no intervalo — e o gasto
 * do outro participante entraria como se fosse seu.
 */
export function AssistenteDeImportacao({
  aberto,
  aoFechar,
  cartoes,
  cartaoInicial,
}: {
  aberto: boolean;
  aoFechar: () => void;
  cartoes: Cartao[];
  /** O cartão da tela de onde a importação foi aberta. */
  cartaoInicial?: string;
}) {
  const clienteDeQuery = useQueryClient();
  const { usuario } = useAutenticacao();
  const referenciaDoArquivo = useRef<HTMLInputElement>(null);

  const [etapa, setEtapa] = useState<Etapa>('arquivo');
  const [escolhido, setEscolhido] = useState<string>('');

  /**
   * O cartão escolhido, ou o primeiro da lista.
   *
   * Derivado em vez de guardado no estado inicial: a lista chega depois da primeira
   * renderização, e um `useState(cartoes[0]?.id)` congelaria o valor vazio — o select
   * mostraria o cartão e o botão continuaria desabilitado, sem explicação na tela.
   */
  const cartaoId = escolhido || cartaoInicial || (cartoes[0]?.id ?? '');
  const setCartaoId = setEscolhido;
  // Vazio até a pessoa escolher: o mês sugerido depende do cartão (o automático vira depois
  // do vencimento dele), e o cartão só é conhecido depois que a lista chega.
  const [modoDoMes] = useModoDoMes();
  const [mesEscolhido, setMes] = useState('');
  const mes =
    mesEscolhido ||
    mesDoCartao(
      modoDoMes,
      cartoes.find((cartao) => cartao.id === cartaoId)?.diaDeVencimento ?? DIA_DA_VIRADA,
    );
  const [previa, setPrevia] = useState<PreviaDaImportacao | null>(null);
  const [resultado, setResultado] = useState<ResultadoDaImportacao | null>(null);
  const [responsaveis, setResponsaveis] = useState<Record<string, string | null>>({});
  const [faturas, setFaturas] = useState<Record<string, string>>({});
  const [acoes, setAcoes] = useState<Record<string, AcaoDoPagamento>>({});
  // A decisão sobre cada sobra da conferência. Ausente é **manter**: apagar lançamento é o
  // lado caro do erro, e o padrão nunca pode ser o caro.
  const [aRemover, setARemover] = useState<Record<string, boolean>>({});
  const [categoriaDaLinha, setCategoriaDaLinha] = useState<Record<string, string | null>>({});
  const [observacaoDaLinha, setObservacaoDaLinha] = useState<Record<string, string | null>>({});
  // Rateio lançado já na classificação — antes da linha existir no banco, e por isso
  // guardado por chave e não por id de lançamento.
  const [cotasDaLinha, setCotasDaLinha] = useState<Record<string, CotaLocal[]>>({});
  const [rateando, setRateando] = useState<CompraARatear | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [divergenciaAceita, setDivergenciaAceita] = useState(false);
  const [excedenteAceito, setExcedenteAceito] = useState(false);

  // O cartão escolhido dá os dois dias, e sem eles não dá para dizer em que mês a fatura
  // vence — que é metade do nome dela.
  const cartao = cartoes.find((item) => item.id === cartaoId);

  const nomeDaFatura = (mesDeReferencia: string) =>
    cartao
      ? rotuloDaFatura(mesDeReferencia, cartao.diaDeVencimento, cartao.diaDeFechamento)
      : `ref. ${formatarMes(mesDeReferencia)}`;

  const pessoas = useQuery({ queryKey: ['pessoas'], queryFn: () => api.get<Pessoa[]>('/pessoas') });

  /**
   * Esquece o que foi classificado, sem fechar o assistente nem largar o arquivo.
   *
   * As escolhas são guardadas por `chave`, e a chave inclui o mês: relendo noutro mês, elas
   * não casariam com linha nenhuma e ficariam penduradas na memória.
   */
  const reiniciarClassificacao = () => {
    setResponsaveis({});
    setFaturas({});
    setAcoes({});
    setARemover({});
    setCategoriaDaLinha({});
    setObservacaoDaLinha({});
    setCotasDaLinha({});
    setRateando(null);
    setDivergenciaAceita(false);
    setExcedenteAceito(false);
  };

  const reiniciar = () => {
    setEtapa('arquivo');
    setEscolhido('');
    setPrevia(null);
    setResultado(null);
    setResponsaveis({});
    setFaturas({});
    setAcoes({});
    setARemover({});
    setCategoriaDaLinha({});
    setObservacaoDaLinha({});
    setCotasDaLinha({});
    setRateando(null);
    setErro(null);
    setDivergenciaAceita(false);
    setExcedenteAceito(false);
  };

  const fechar = () => {
    reiniciar();
    aoFechar();
  };

  const analisar = useMutation({
    mutationFn: (formulario: FormData) =>
      api.enviarArquivo<PreviaDaImportacao>(`/cartoes/${cartaoId}/importacoes/previa`, formulario),
    onSuccess: (dados) => {
      setErro(null);
      setPrevia(dados);
      setFaturas(
        Object.fromEntries(
          [...dados.lancamentos, ...dados.novosParcelamentos].map((linha) => [
            linha.chave,
            linha.faturaSugerida,
          ]),
        ),
      );
      setEtapa('classificar');
    },
    onError: (falha) => setErro(falha instanceof Error ? falha.message : 'Não foi possível ler'),
  });

  const confirmar = useMutation({
    mutationFn: () => {
      const classificar = (linha: PreviaDaImportacao['lancamentos'][number]) => ({
        chave: linha.chave,
        data: linha.data,
        descricao: linha.descricao,
        valor: linha.valor,
        fatura: faturas[linha.chave] ?? linha.faturaSugerida,
        responsavelPessoaId: responsavelDe(linha),
        cotas: cotasDaLinha[linha.chave] ?? [],
        categoriaId: categoriaDaLinha[linha.chave] ?? linha.categoriaSugerida,
        observacao: observacaoDaLinha[linha.chave] ?? null,
        parcelaNumero: linha.parcelaNumero,
        parcelaTotal: linha.parcelaTotal,
        ocorrencia: linha.ocorrencia,
      });

      return api.post<ResultadoDaImportacao>(`/cartoes/${cartaoId}/importacoes`, {
        nomeDoArquivo: referenciaDoArquivo.current?.files?.[0]?.name ?? 'fatura.csv',
        mesSelecionado: mes,
        // Os já conhecidos vão junto: o banco os descarta pelo único de (fatura, hash), e
        // é o que mantém o contador de "já existiam" dizendo a verdade. Separá-los aqui
        // faria a tela e a gravação usarem critérios diferentes para a mesma pergunta.
        lancamentos: [...previa!.lancamentos, ...previa!.lancamentosConhecidos].map(classificar),
        novosParcelamentos: previa!.novosParcelamentos.map(classificar),
        // Nada é inserido a partir delas — a parcela já existe. Vão junto porque são a
        // notícia sobre uma linha projetada: a data, o valor e o número de parcela que o
        // banco de fato cobrou. Sem isso a parcela ficava previsto para sempre.
        parcelamentosAnteriores: previa!.parcelamentosAnteriores,
        // Só o que a pessoa marcou. A lista sai da própria conferência, e o servidor recusa
        // qualquer id que esteja no arquivo.
        lancamentosARemover: previa!.naFaturaForaDoExtrato
          .filter((linha) => aRemover[linha.id])
          .map((linha) => linha.id),
        pagamentos: previa!.pagamentos.map((linha) => ({
          chave: linha.chave,
          data: linha.data,
          descricao: linha.descricao,
          valor: linha.valor,
          fatura: linha.faturaSugerida,
          acao: acoes[linha.chave] ?? linha.acaoSugerida,
        })),
        divergenciaAceita,
        excedenteAceito,
      });
    },
    onSuccess: async (dados) => {
      setErro(null);
      setResultado(dados);
      setEtapa('resultado');
      await Promise.all([
        clienteDeQuery.invalidateQueries({ queryKey: ['faturas'] }),
        clienteDeQuery.invalidateQueries({ queryKey: ['cartoes'] }),
        clienteDeQuery.invalidateQueries({ queryKey: ['parcelamentos'] }),
        clienteDeQuery.invalidateQueries({ queryKey: ['orcamento'] }),
        clienteDeQuery.invalidateQueries({ queryKey: ['resumo'] }),
      ]);
    },
    onError: (falha) => {
      const mensagem = falha instanceof Error ? falha.message : 'Não foi possível importar';

      setErro(mensagem);

      // Só os dois alertas de conferência oferecem "confirmar mesmo assim"; as demais
      // recusas são erro de dado, e insistir não resolveria. Cada um libera o **seu** flag:
      // aceitar os dois de uma vez faria o alerta que a pessoa nunca viu passar junto.
      if (mensagem.includes('maior que o saldo em aberto')) setExcedenteAceito(true);
      else if (mensagem.includes('Confirme para prosseguir')) setDivergenciaAceita(true);
    },
  });

  const aoEnviarArquivo = (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();

    const arquivo = referenciaDoArquivo.current?.files?.[0];

    if (!arquivo) {
      setErro('Escolha o arquivo da fatura (CSV ou OFX)');
      return;
    }

    lerNoMes(mes, arquivo);
  };

  /**
   * Relê o mesmo arquivo apontando para outro mês.
   *
   * O arquivo continua no input, então não há upload novo nem nada a pedir de novo à pessoa:
   * trocar o mês é um toque, e é isso que faz o aviso de mês provável valer a pena. Mandá-la
   * voltar, reescolher o arquivo e reescolher o mês seria o mesmo que não avisar.
   */
  const lerNoMes = (mesEscolhido: string, arquivo: File) => {
    const formulario = new FormData();
    // O mês vai antes do arquivo: o servidor lê os campos na ordem em que chegam, e o
    // arquivo é o último a ser consumido.
    formulario.append('mes', mesEscolhido);
    formulario.append('arquivo', arquivo);
    analisar.mutate(formulario);
  };

  const trocarDeMes = (destino: string) => {
    const arquivo = referenciaDoArquivo.current?.files?.[0];

    if (!arquivo) return;

    setMes(destino);
    reiniciarClassificacao();
    lerNoMes(destino, arquivo);
  };

  /**
   * A categoria da linha: a escolha da pessoa, ou a sugestão de um gasto igual já
   * classificado. `null` explícito é "sem categoria", e por isso o `??` não serve — ele
   * traria a sugestão de volta depois de a pessoa tê-la tirado.
   */
  const categoriaDe = (linha: { chave: string; categoriaSugerida: string | null }) =>
    linha.chave in categoriaDaLinha ? categoriaDaLinha[linha.chave]! : linha.categoriaSugerida;

  /**
   * Quem paga: a escolha da pessoa, ou quem pagou compras parecidas neste fornecedor.
   *
   * `null` explícito é "meu", e por isso o teste é `in` e não `??`: com `??`, desmarcar a
   * sugestão a traria de volta na renderização seguinte.
   */
  const responsavelDe = (linha: { chave: string; responsavelSugerido: string | null }) =>
    linha.chave in responsaveis ? responsaveis[linha.chave]! : linha.responsavelSugerido;

  const titulos: Record<Etapa, string> = {
    arquivo: 'Importar fatura',
    classificar: 'Conferir e classificar',
    resultado: 'Importação concluída',
  };

  return (
    <>
      <Painel
        aberto={aberto}
        aoFechar={fechar}
        // A classificação tem colunas próprias — descrição, valor, quem paga e qual fatura.
        // Na largura de formulário, cada seletor fica com metade de meia coluna.
        largura={etapa === 'classificar' ? 'largo' : 'estreito'}
        titulo={titulos[etapa]}
        descricao={
          etapa === 'arquivo'
            ? 'Escolha o cartão e o arquivo. Nada é gravado antes de você conferir.'
            : etapa === 'classificar'
              ? 'Diga de quem é cada gasto e em qual fatura ele entra.'
              : undefined
        }
      >
        {etapa === 'arquivo' && (
          <form onSubmit={aoEnviarArquivo} className="flex flex-col gap-4">
            <SeletorDeCartao cartoes={cartoes} valor={cartaoId} aoMudar={setCartaoId} />

            <Campo
              rotulo="Mês da fatura"
              auxilio={
                cartao ? (
                  <>
                    <strong className="font-semibold text-texto">
                      {nomeDaFatura(mes).split(' · ')[0]}
                    </strong>
                    {nomeDaFatura(mes).includes(' · ') &&
                      ` · ${nomeDaFatura(mes).split(' · ').slice(1).join(' · ')}`}
                    . Todos os lançamentos do arquivo entram nela.
                  </>
                ) : (
                  'Todos os lançamentos do arquivo entram nesta fatura.'
                )
              }
            >
              {(id) => (
                <Input
                  id={id}
                  type="month"
                  value={mes}
                  onChange={(evento) => setMes(evento.target.value)}
                  required
                />
              )}
            </Campo>

            <Campo rotulo="Arquivo da fatura" auxilio="O CSV ou OFX que você baixou do seu banco.">
              {(id) => (
                <input
                  id={id}
                  ref={referenciaDoArquivo}
                  type="file"
                  // O OFX não tem um tipo MIME de fato: cada banco e cada sistema manda um
                  // diferente, ou nenhum. A extensão é o que o seletor de arquivo respeita.
                  accept=".csv,text/csv,.ofx"
                  required
                  className="min-h-11 w-full rounded-padrao border border-borda bg-superficie px-3 py-2 text-sm text-texto transition-colors hover:bg-superficie-2 file:mr-3 file:rounded-md file:border-0 file:bg-superficie-2 file:px-3 file:py-1.5 file:text-sm file:text-texto"
                />
              )}
            </Campo>

            {erro && (
              <p role="alert" className="text-sm text-negativo">
                {erro}
              </p>
            )}

            <Button type="submit" largura="cheia" disabled={analisar.isPending || !cartaoId}>
              {analisar.isPending ? 'Lendo…' : 'Continuar'}
            </Button>
          </form>
        )}

        {etapa === 'classificar' && previa && (
          <div className="flex flex-col gap-4">
            <Secao
              titulo="Novos lançamentos"
              descricao="Classifique os novos lançamentos, defina quem irá paga e qual a categoria."
              vazio="Nenhuma compra avulsa nova neste arquivo."
              quantidade={previa.lancamentos.length}
              total={somar(previa.lancamentos)}
              padraoAberto
            >
              {previa.lancamentos.map((linha) => (
                <LinhaClassificavel
                  key={linha.chave}
                  linha={linha}
                  mes={mes}
                  fatura={faturas[linha.chave] ?? linha.faturaSugerida}
                  responsavel={responsavelDe(linha)}
                  categoria={categoriaDe(linha)}
                  observacao={observacaoDaLinha[linha.chave] ?? null}
                  aoTrocarFatura={(valor) =>
                    setFaturas((atual) => ({ ...atual, [linha.chave]: valor }))
                  }
                  aoTrocarResponsavel={(valor) =>
                    setResponsaveis((atual) => ({ ...atual, [linha.chave]: valor }))
                  }
                  aoTrocarCategoria={(valor) =>
                    setCategoriaDaLinha((atual) => ({ ...atual, [linha.chave]: valor }))
                  }
                  aoTrocarObservacao={(valor) =>
                    setObservacaoDaLinha((atual) => ({ ...atual, [linha.chave]: valor }))
                  }
                  cotas={cotasDaLinha[linha.chave] ?? []}
                  aoRatear={() =>
                    setRateando({
                      id: linha.chave,
                      descricao: linha.descricao,
                      apelido: linha.apelido,
                      valor: linha.valor,
                      cotas: (cotasDaLinha[linha.chave] ?? []).map((cota) => ({
                        pessoaId: cota.pessoaId,
                      })),
                    })
                  }
                  pessoas={pessoas.data ?? []}
                />
              ))}
            </Secao>

            <Secao
              titulo="Já importados antes"
              descricao="Estas linhas já estão nesta fatura. Não serão duplicadas."
              vazio="Nenhuma."
              quantidade={previa.lancamentosConhecidos.length}
              total={somar(previa.lancamentosConhecidos)}
            >
              {previa.lancamentosConhecidos.map((linha) => (
                <LinhaSimples
                  key={linha.chave}
                  descricao={linha.descricao}
                  detalhe={formatarData(linha.data)}
                  valor={linha.valor}
                />
              ))}
            </Secao>

            <Secao
              titulo="Novos parcelamentos"
              descricao="As parcelas seguintes serão criadas nas próximas faturas."
              vazio="Nenhuma compra parcelada nova."
              quantidade={previa.novosParcelamentos.length}
              total={somar(previa.novosParcelamentos)}
              padraoAberto
            >
              {previa.novosParcelamentos.map((linha) => (
                <LinhaClassificavel
                  key={linha.chave}
                  linha={linha}
                  mes={mes}
                  fatura={faturas[linha.chave] ?? linha.faturaSugerida}
                  responsavel={responsavelDe(linha)}
                  categoria={categoriaDe(linha)}
                  observacao={observacaoDaLinha[linha.chave] ?? null}
                  aoTrocarFatura={(valor) =>
                    setFaturas((atual) => ({ ...atual, [linha.chave]: valor }))
                  }
                  aoTrocarResponsavel={(valor) =>
                    setResponsaveis((atual) => ({ ...atual, [linha.chave]: valor }))
                  }
                  aoTrocarCategoria={(valor) =>
                    setCategoriaDaLinha((atual) => ({ ...atual, [linha.chave]: valor }))
                  }
                  aoTrocarObservacao={(valor) =>
                    setObservacaoDaLinha((atual) => ({ ...atual, [linha.chave]: valor }))
                  }
                  cotas={cotasDaLinha[linha.chave] ?? []}
                  aoRatear={() =>
                    setRateando({
                      id: linha.chave,
                      descricao: linha.descricao,
                      apelido: linha.apelido,
                      valor: linha.valor,
                      cotas: (cotasDaLinha[linha.chave] ?? []).map((cota) => ({
                        pessoaId: cota.pessoaId,
                      })),
                    })
                  }
                  pessoas={pessoas.data ?? []}
                  detalhe={`Parcela ${linha.parcelaNumero} de ${linha.parcelaTotal} · gera ${linha.mesesDasParcelas.length} parcela(s)`}
                  totalDaCompra={totalDoParcelamento(linha.valor, linha.parcelaTotal)}
                />
              ))}
            </Secao>

            <Secao
              titulo="Parcelamentos anteriores"
              descricao="Já lançados numa importação passada. Não serão duplicados."
              vazio="Nenhum."
              quantidade={previa.parcelamentosAnteriores.length}
              total={somar(previa.parcelamentosAnteriores)}
            >
              {previa.parcelamentosAnteriores.map((linha) => (
                <LinhaSimples
                  key={linha.parcelamentoId + linha.parcelaNumero}
                  descricao={linha.descricao}
                  detalhe={`Parcela ${linha.parcelaNumero} de ${linha.parcelaTotal} · fatura ${formatarMes(linha.faturaDaParcela)}${linha.responsavel ? ` · ${linha.responsavel}` : ''}`}
                  valor={linha.valor}
                />
              ))}
            </Secao>

            {previa.pagamentos.length > 0 && (
              <Secao
                titulo="Pagamento da fatura anterior"
                descricao="O pagamento que aparece neste extrato quitou a fatura do mês passado."
                vazio=""
                quantidade={previa.pagamentos.length}
                total={somar(previa.pagamentos)}
                padraoAberto
              >
                {previa.pagamentos.map((linha) => (
                  <LinhaDePagamento
                    key={linha.chave}
                    linha={linha}
                    acao={acoes[linha.chave] ?? linha.acaoSugerida}
                    aoTrocarAcao={(valor) =>
                      setAcoes((atual) => ({ ...atual, [linha.chave]: valor }))
                    }
                  />
                ))}
              </Secao>
            )}

            {/* O aviso do mês provável vem antes do resumo, e não depois: ele muda o
                significado de todos os números abaixo, e lido depois deles já é tarde — a
                pessoa leu o total errado achando que era o certo. */}
            {previa.mesProvavel && (
              <div className="flex flex-col gap-3 rounded-padrao border border-atencao bg-atencao/5 p-3">
                <div className="flex flex-col gap-1">
                  <p className="text-sm font-medium text-texto">
                    Este arquivo parece ser a fatura {nomeDaFatura(previa.mesProvavel)}, e não a{' '}
                    {nomeDaFatura(mes)}.
                  </p>

                  <p className="text-xs text-texto-suave">
                    {previa.parcelasNoMesProvavel === previa.parcelasConhecidas
                      ? `As ${previa.parcelasConhecidas} parcelas conhecidas deste extrato`
                      : `${previa.parcelasNoMesProvavel} das ${previa.parcelasConhecidas} parcelas conhecidas deste extrato`}{' '}
                    entram nela. Confirmando assim, elas ficam onde já estão e esta fatura recebe só
                    o resto.
                  </p>
                </div>

                <div className="flex flex-col-reverse gap-2 sm:flex-row">
                  <Button
                    variante="secundaria"
                    onClick={() => trocarDeMes(previa.mesProvavel!)}
                    disabled={analisar.isPending}
                  >
                    {analisar.isPending ? 'Relendo…' : `Usar ${nomeDaFatura(previa.mesProvavel)}`}
                  </Button>

                  <p className="text-xs text-texto-suave sm:self-center">
                    Ou siga na fatura {nomeDaFatura(mes)}, se for mesmo essa.
                  </p>
                </div>
              </div>
            )}

            <Resumo
              previa={previa}
              mes={mes}
              aRemover={aRemover}
              aoDecidir={(id, remover) => setARemover((atual) => ({ ...atual, [id]: remover }))}
            />

            {erro && (
              <CartaoUi className="flex items-start gap-3 border-atencao/40 bg-superficie-2 p-4">
                <Warning size={20} className="mt-0.5 shrink-0 text-atencao" aria-hidden />
                <p role="alert" className="text-sm text-texto">
                  {erro}
                </p>
              </CartaoUi>
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variante="secundaria" onClick={() => setEtapa('arquivo')}>
                Voltar
              </Button>

              <Button onClick={() => confirmar.mutate()} disabled={confirmar.isPending}>
                {confirmar.isPending
                  ? 'Gravando…'
                  : divergenciaAceita || excedenteAceito
                    ? 'Confirmar mesmo assim'
                    : 'Confirmar importação'}
              </Button>
            </div>
          </div>
        )}

        {etapa === 'resultado' && resultado && (
          <div className="flex flex-col gap-4">
            <dl className="flex flex-col gap-2">
              <Linha rotulo="Lançamentos novos" valor={String(resultado.lancamentosInseridos)} />
              <Linha
                rotulo="Já existiam (não duplicados)"
                valor={String(resultado.lancamentosIgnorados)}
              />
              {/* Reimportação que muda algo em silêncio é o tipo de coisa que se descobre
                  tarde, conferindo o total. Estas duas linhas dizem o que mudou sem ter
                  sido novidade. */}
              {resultado.datasCorrigidas > 0 && (
                <Linha
                  rotulo="Corrigidos pelo banco (data ou valor)"
                  valor={String(resultado.datasCorrigidas)}
                />
              )}
              {resultado.parcelasConfirmadas > 0 && (
                <Linha
                  rotulo="Parcelas que deixaram de ser previsto"
                  valor={String(resultado.parcelasConfirmadas)}
                />
              )}
              {resultado.parcelamentosCriados > 0 && (
                <Linha
                  rotulo="Parcelamentos criados"
                  valor={`${resultado.parcelamentosCriados} (${resultado.parcelasGeradas} parcelas)`}
                />
              )}
              <Linha
                rotulo="Pagamentos registrados"
                valor={String(resultado.pagamentosRegistrados)}
              />
              {resultado.lancamentosRemovidos > 0 && (
                <Linha
                  rotulo="Apagados por não constarem do extrato"
                  valor={String(resultado.lancamentosRemovidos)}
                />
              )}
              {resultado.saldosAnterioresCriados > 0 && (
                <Linha
                  rotulo="Faturas anteriores criadas"
                  valor={String(resultado.saldosAnterioresCriados)}
                />
              )}
              {resultado.pagamentosIgnorados > 0 && (
                <Linha
                  rotulo="Pagamentos ignorados"
                  valor={String(resultado.pagamentosIgnorados)}
                />
              )}
            </dl>

            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium text-texto">Faturas afetadas</p>

              {resultado.faturasAfetadas.map((fatura) => (
                <div key={fatura.faturaId} className="flex items-center justify-between gap-3">
                  <span className="text-sm text-texto-suave first-letter:uppercase">
                    {formatarMes(fatura.mes)}
                  </span>
                  <div className="flex flex-col items-end gap-0.5">
                    <Valor valor={fatura.total} />
                    {fatura.previsto !== '0.00' && (
                      <span className="text-xs tabular-nums text-texto-suave">
                        + {formatarValor(fatura.previsto)} previsto
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Respiro antes do botão: colado no último número, ele parece parte da lista e
              vira alvo de toque acidental de quem só ia conferir o total. */}
            <Button largura="cheia" className="mt-4" onClick={fechar}>
              Fechar
            </Button>
          </div>
        )}
      </Painel>

      <PainelDeRateio
        lancamento={rateando}
        pessoas={pessoasEscolhiveis(pessoas.data, usuario?.id)}
        propria={pessoas.data?.find((pessoa) => pessoa.usuarioId === usuario?.id) ?? null}
        erro={null}
        salvando={false}
        aoFechar={() => setRateando(null)}
        aoSalvar={(corpo) => {
          if (!rateando) return;

          setCotasDaLinha((atual) => ({
            ...atual,
            [rateando.id]: cotasDoResultado(corpo, rateando.valor),
          }));
          // Rateio já lançado substitui o "quem paga" único desta linha — evita os dois
          // caminhos coexistindo e a gravação não saber qual dos dois vale.
          setResponsaveis((atual) => ({ ...atual, [rateando.id]: null }));
          setRateando(null);
        }}
      />
    </>
  );
}

/**
 * As cotas em centavos que o `PainelDeRateio` calculou, prontas para viajar no payload da
 * classificação. O painel não fecha a soma sozinho — quem decide o que sobra pra você é
 * quem gravou a linha, então esta função só traduz o que ele já calculou.
 */
function cotasDoResultado(corpo: RatearLancamento, valorDaCompra: string): CotaLocal[] {
  if (corpo.modo === 'VALORES') {
    return corpo.cotas;
  }

  const total = paraCentavos(valorDaCompra);
  const partes = corpo.pessoaIds.length + (corpo.incluirVoce ? 1 : 0);

  if (partes === 0) return [];

  const base = Math.trunc(total / partes);
  const resto = total - base * partes;

  return corpo.pessoaIds.map((pessoaId, indice) => ({
    pessoaId,
    valor: deCentavos(indice < resto ? base + 1 : base),
  }));
}

/**
 * Uma seção da conferência, que abre e fecha.
 *
 * O que **exige decisão** nasce aberto; o que é só informação nasce fechado. Um extrato de
 * trinta linhas com tudo aberto empurra o botão de confirmar para fora da tela, e o que
 * precisa de atenção se perde no meio do que já está resolvido.
 *
 * Fechada, ela continua dizendo quantas linhas e quanto somam — que é a informação pela
 * qual alguém abriria.
 */
function Secao({
  titulo,
  descricao,
  vazio,
  quantidade,
  total,
  padraoAberto = false,
  children,
}: {
  titulo: string;
  descricao: string;
  vazio: string;
  quantidade: number;
  total?: string;
  padraoAberto?: boolean;
  children: React.ReactNode;
}) {
  const [aberta, setAberta] = useState(padraoAberto);

  return (
    // Três tons empilhados: o painel, a seção um passo acima e os cartões de volta ao tom
    // do painel. Sem a diferença, a seção some no fundo e a lista vira um bloco só — que é
    // o oposto do motivo de as seções existirem.
    <section className="flex flex-col gap-2 rounded-padrao border border-borda bg-superficie-2 p-3">
      <button
        type="button"
        onClick={() => setAberta((atual) => !atual)}
        aria-expanded={aberta}
        disabled={quantidade === 0}
        className="flex min-h-11 items-center gap-3 rounded-padrao text-left transition-colors hover:text-texto disabled:cursor-default"
      >
        <CaretRight
          size={16}
          aria-hidden
          className={`shrink-0 text-texto-suave transition-transform ${aberta ? 'rotate-90' : ''} ${
            quantidade === 0 ? 'opacity-0' : ''
          }`}
        />

        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-sm font-semibold text-texto">
            {titulo}
            {quantidade > 0 && (
              <span className="ml-2 rounded-full bg-superficie-2 px-2 py-0.5 text-xs font-normal text-texto-suave">
                {quantidade}
              </span>
            )}
          </span>
          <span className="text-xs text-texto-suave">{descricao}</span>
        </span>

        {quantidade > 0 && total && <Valor valor={total} />}
      </button>

      {quantidade === 0
        ? vazio && <p className="pl-7 text-xs text-texto-suave">{vazio}</p>
        : aberta && <div className="flex flex-col gap-2 pl-7">{children}</div>}
    </section>
  );
}

/** Uma linha que só informa: já importada, ou parcela de compra já conhecida. */
function LinhaSimples({
  descricao,
  detalhe,
  valor,
}: {
  descricao: string;
  detalhe: string;
  valor: string;
}) {
  return (
    <CartaoUi className="flex items-center justify-between gap-3 p-3 opacity-70">
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="truncate text-sm text-texto">{descricao}</p>
        <p className="text-xs text-texto-suave">{detalhe}</p>
      </div>

      <Valor valor={valor} />
    </CartaoUi>
  );
}

/**
 * A conferência lado a lado: o que o arquivo soma e como a fatura fica.
 *
 * É a conta que se faz com o extrato do banco na mão, e que antes precisava ser feita de
 * cabeça — o resumo só dizia o total da fatura, sem nada para comparar.
 *
 * Batendo, a linha é discreta: é o caso normal, e um alarme que acende sempre deixa de ser
 * lido. Divergindo, os números vão em vermelho e a divergência vira uma decisão por linha.
 *
 * **Nada é apagado por conta própria.** Cada sobra tem duas saídas explícitas, e o padrão é
 * manter: uma importação que apagasse sozinha destruiria a fatura inteira no dia em que
 * alguém enviasse o extrato parcial, ou o do cartão errado.
 */
function ConferenciaComOExtrato({
  previa,
  mes,
  aRemover,
  aoDecidir,
}: {
  previa: PreviaDaImportacao;
  mes: string;
  aRemover: Record<string, boolean>;
  aoDecidir: (id: string, remover: boolean) => void;
}) {
  const removido = somarCentavos(
    previa.naFaturaForaDoExtrato
      .filter((linha) => aRemover[linha.id])
      .map((linha) => paraCentavos(linha.valor)),
  );

  // O total reage à decisão na hora: marcar a compra cancelada é o que faz o vermelho virar
  // "vai bater". Sem isso a pessoa só descobriria o efeito depois de gravar.
  const totalDaFatura = paraCentavos(previa.totalDaFatura) - removido;
  const diferenca = totalDaFatura - paraCentavos(previa.totalDoExtrato);
  const bate = diferenca === 0;
  const pendentes = previa.naFaturaForaDoExtrato.filter((linha) => !aRemover[linha.id]).length;

  return (
    <div className="flex flex-col gap-2 border-t border-borda pt-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span className="text-sm text-texto-suave">
          Como a fatura de <span className="first-letter:uppercase">{formatarMes(mes)}</span> fica
        </span>
        <span
          className={cn(
            'text-sm font-semibold tabular-nums',
            bate ? 'text-texto' : 'text-negativo',
          )}
        >
          {formatarValor(deCentavos(totalDaFatura))}
        </span>
      </div>

      {bate ? (
        <p className="text-xs text-texto-suave">A fatura vai bater com o arquivo.</p>
      ) : (
        <p className="text-xs font-medium text-negativo">
          Diferença de {formatarValor(deCentavos(Math.abs(diferenca)))}
          {diferenca > 0 ? ' a mais na fatura.' : ' a menos na fatura.'}
        </p>
      )}

      {/* O banco reexporta a compra com outra data quando ela sai de pendente. Dizer isso
          aqui é o que explica por que a fatura não cresce o tanto que a lista de novidades
          sugere — sem a linha, o total parecia errado. */}
      {previa.datasCorrigidas > 0 && (
        <p className="text-xs text-texto-suave">
          {previa.datasCorrigidas === 1
            ? '1 compra teve a data ou o valor corrigidos pelo banco e será atualizada, não duplicada.'
            : `${previa.datasCorrigidas} compras tiveram a data ou o valor corrigidos pelo banco e serão atualizadas, não duplicadas.`}
        </p>
      )}

      {previa.naFaturaForaDoExtrato.length > 0 && (
        <div className="flex flex-col gap-2 rounded-padrao border border-atencao/40 p-2">
          <span className="text-sm font-medium text-texto">
            {previa.naFaturaForaDoExtrato.length === 1
              ? '1 lançamento está na fatura e não veio neste arquivo'
              : `${previa.naFaturaForaDoExtrato.length} lançamentos estão na fatura e não vieram neste arquivo`}
          </span>

          {/* Os dois casos, e eles pedem decisões opostas: a compra que o banco cancelou
              precisa sair, e a que ele só ainda não processou precisa ficar. O arquivo não
              distingue os dois, e por isso quem decide é quem importa. */}
          <p className="text-xs text-texto-suave">
            Pode ser uma compra <strong className="font-medium">cancelada</strong> pelo banco, e
            então ela deve sair da fatura. Pode ser uma compra que o banco{' '}
            <strong className="font-medium">ainda não processou</strong>, e então ela fica e aparece
            no próximo extrato.
          </p>

          <ul className="flex flex-col gap-2">
            {previa.naFaturaForaDoExtrato.map((linha) => {
              const remover = aRemover[linha.id] ?? false;

              return (
                <li
                  key={linha.id}
                  className={cn(
                    'flex flex-col gap-2 rounded-padrao border p-2',
                    remover ? 'border-negativo/50 bg-negativo/5' : 'border-borda',
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-col">
                      <span
                        className={cn(
                          'text-sm text-texto',
                          remover && 'line-through decoration-negativo',
                        )}
                      >
                        {linha.descricao}
                      </span>
                      <span className="text-xs text-texto-suave">{formatarData(linha.data)}</span>
                    </div>

                    <Valor valor={linha.valor} />
                  </div>

                  {/* Dois botões, e não um interruptor: manter e apagar são escolhas de peso
                      muito diferente, e um interruptor não diz qual lado é qual. */}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => aoDecidir(linha.id, false)}
                      aria-pressed={!remover}
                      className={cn(
                        'min-h-11 flex-1 rounded-padrao border px-3 text-sm',
                        !remover
                          ? 'border-primaria bg-primaria/10 font-medium text-texto'
                          : 'border-borda text-texto-suave hover:border-primaria/50',
                      )}
                    >
                      Manter na fatura
                    </button>

                    <button
                      type="button"
                      onClick={() => aoDecidir(linha.id, true)}
                      aria-pressed={remover}
                      className={cn(
                        'min-h-11 flex-1 rounded-padrao border px-3 text-sm',
                        remover
                          ? 'border-negativo bg-negativo/10 font-medium text-negativo'
                          : 'border-borda text-texto-suave hover:border-negativo/50',
                      )}
                    >
                      Apagar da fatura
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          {removido > 0 && (
            <p className="text-xs font-medium text-negativo">
              {formatarValor(deCentavos(removido))} sairão da fatura ao confirmar.
              {pendentes > 0 &&
                ` ${pendentes === 1 ? '1 lançamento continua' : `${pendentes} lançamentos continuam`} na fatura.`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * O fecho da conferência: quanto cada seção soma, e como isso se compara com a fatura.
 *
 * As quatro linhas somam **o arquivo**, e não a fatura. Já foi o contrário, e o resultado
 * era a tela mostrando dois totais diferentes com o mesmo nome — o de baixo contava o que
 * já estava gravado e o de cima não, e não havia como saber qual era o certo. O total do
 * arquivo é o número que se confere com o extrato do banco; como a fatura fica é a outra
 * ponta, e vem logo abaixo justamente para a comparação ser imediata.
 */
function Resumo({
  previa,
  mes,
  aRemover,
  aoDecidir,
}: {
  previa: PreviaDaImportacao;
  mes: string;
  aRemover: Record<string, boolean>;
  aoDecidir: (id: string, remover: boolean) => void;
}) {
  const novos = somar(previa.lancamentos);
  const conhecidos = somar(previa.lancamentosConhecidos);
  const parcelamentos = somar(previa.novosParcelamentos);
  const parcelasConhecidas = somar(previa.parcelamentosAnteriores);

  // Parcela que o extrato traz neste mês e o sistema colocou em outro. Não muda o total do
  // arquivo, mas explica por que ela não aparece na fatura que está sendo importada.
  const emOutrosMeses = previa.parcelamentosAnteriores.filter(
    (linha) => linha.faturaDaParcela !== mes,
  );

  return (
    <section className="flex flex-col gap-2 rounded-padrao border border-borda bg-superficie-2 p-3">
      <h3 className="text-sm font-semibold text-texto">Resumo</h3>

      <dl className="flex flex-col gap-1">
        <LinhaDoResumo rotulo="Novos lançamentos" valor={novos} />
        <LinhaDoResumo rotulo="Já importados antes" valor={conhecidos} />
        <LinhaDoResumo rotulo="Novos parcelamentos" valor={parcelamentos} />
        <LinhaDoResumo rotulo="Parcelas já conhecidas" valor={parcelasConhecidas} />
      </dl>

      <div className="flex items-center justify-between gap-3 border-t border-borda pt-2">
        <span className="text-sm font-semibold text-texto">Total do arquivo</span>
        <Valor valor={previa.totalDoExtrato} />
      </div>

      <ConferenciaComOExtrato previa={previa} mes={mes} aRemover={aRemover} aoDecidir={aoDecidir} />

      {emOutrosMeses.length > 0 && (
        <p className="text-xs text-texto-suave">
          {emOutrosMeses.length === 1
            ? '1 parcela deste arquivo entra'
            : `${emOutrosMeses.length} parcelas deste arquivo entram`}{' '}
          em outra fatura, pelo mês em que o parcelamento começou:{' '}
          {formatarValor(somar(emOutrosMeses))}.
        </p>
      )}

      {previa.pagamentos.length > 0 && (
        // Fora do total de propósito: o pagamento quita a fatura anterior, e somá-lo aqui
        // daria um número que não existe em extrato nenhum.
        <p className="text-xs text-texto-suave">
          O pagamento de {formatarValor(somar(previa.pagamentos))} não entra neste total: ele é da
          fatura anterior.
        </p>
      )}
    </section>
  );
}

function LinhaDoResumo({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-sm text-texto-suave first-letter:uppercase">{rotulo}</dt>
      <dd className="text-sm tabular-nums text-texto-suave">{formatarValor(valor)}</dd>
    </div>
  );
}

/** Quanto a compra parcelada custa inteira: a parcela vezes o número de parcelas. */
function totalDoParcelamento(valor: string, parcelas: number | null) {
  if (!parcelas || parcelas < 2) return undefined;

  return { total: deCentavos(paraCentavos(valor) * parcelas), parcelas };
}

/** Soma os valores de um grupo de linhas da prévia. */
function somar(linhas: { valor: string }[]): string {
  return deCentavos(somarCentavos(linhas.map((linha) => paraCentavos(linha.valor))));
}

function LinhaClassificavel({
  linha,
  mes,
  fatura,
  responsavel,
  categoria,
  observacao,
  aoTrocarFatura,
  aoTrocarResponsavel,
  aoTrocarCategoria,
  aoTrocarObservacao,
  cotas,
  aoRatear,
  pessoas,
  detalhe,
  totalDaCompra,
}: {
  linha: {
    chave: string;
    data: string | Date;
    descricao: string;
    valor: string;
    apelido?: string | null;
    porValorParecido?: boolean;
  };
  mes: string;
  fatura: string;
  responsavel: string | null;
  categoria: string | null;
  observacao: string | null;
  aoTrocarFatura: (valor: string) => void;
  aoTrocarResponsavel: (valor: string | null) => void;
  aoTrocarCategoria: (valor: string | null) => void;
  aoTrocarObservacao: (valor: string | null) => void;
  /** O rateio já lançado nesta linha, antes de ela existir no banco. */
  cotas: CotaLocal[];
  aoRatear: () => void;
  /** Para mostrar nome e cor de quem entra no rateio, em vez de só o id. */
  pessoas: Pessoa[];
  detalhe?: string;
  /** Nas compras parceladas: quanto ela custa inteira, que a parcela sozinha não diz. */
  totalDaCompra?: { total: string; parcelas: number };
}) {
  const divergente = fatura !== mes;
  // A observação nasce escondida atrás do "+": ela é a exceção, não a regra. Um campo de
  // texto em cada uma das trinta linhas do extrato dobraria a altura da tela para servir a
  // duas ou três compras.
  const [escrevendo, setEscrevendo] = useState(observacao !== null);

  return (
    <CartaoUi className="flex flex-col gap-3 p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          {/* O apelido em destaque e a descrição do banco embaixo, em letra menor. A
              descrição não pode desaparecer: é ela que aparece no extrato, e esconder
              deixaria a conferência impossível. */}
          <p className="truncate text-sm font-medium text-texto">
            {linha.apelido ?? linha.descricao}
          </p>

          <p className="text-xs text-texto-suave">
            {linha.apelido && <span className="mr-1 opacity-80">{linha.descricao} ·</span>}
            {formatarData(linha.data)}
            {detalhe ? ` · ${detalhe}` : ''}
          </p>

          {totalDaCompra && (
            <p className="text-xs text-texto-suave">
              Total da compra{' '}
              <span className="font-medium tabular-nums text-texto">
                {formatarValor(totalDaCompra.total)}
              </span>{' '}
              ({totalDaCompra.parcelas} × {formatarValor(linha.valor)})
            </p>
          )}

          {/* Dizer de onde a sugestão veio é o que a torna confiável: sem isso, uma
              categoria já marcada parece decisão do sistema, e a pessoa não sabe se pode
              discordar. */}
          {linha.porValorParecido && (
            <p className="text-xs text-destaque">Classificado automaticamente.</p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Valor valor={linha.valor} />

          {!escrevendo && (
            <Button
              variante="fantasma"
              tamanho="icone"
              aria-label={`Adicionar observação em ${linha.descricao}`}
              title="Adicionar observação"
              onClick={() => setEscrevendo(true)}
            >
              <Plus size={16} aria-hidden />
            </Button>
          )}
        </div>
      </div>

      {/* O rateio já feito aqui substitui o "quem paga" único: uma compra dividida entre
          três pessoas não tem UM responsável, tem três cotas. Editar o rateio de novo é
          sempre possível — a lista de pessoas some enquanto ele existir, e reaparece se
          o rateio for desfeito. */}
      {cotas.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-padrao border border-borda p-2">
          <span className="text-xs text-texto-suave">Rateado:</span>

          {cotas.map((cota) => (
            <span key={cota.pessoaId} className="text-xs text-texto">
              {pessoas.find((pessoa) => pessoa.id === cota.pessoaId)?.nome ?? '?'} ·{' '}
              {formatarValor(cota.valor)}
            </span>
          ))}

          <Button variante="fantasma" tamanho="pequeno" onClick={aoRatear}>
            Editar rateio
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row">
          <label className="flex flex-1 flex-col gap-1">
            <span className="text-xs text-texto-suave">Quem paga</span>
            <span className="flex items-center gap-2">
              <SeletorDePessoa
                valor={responsavel}
                aoMudar={aoTrocarResponsavel}
                rotulo={`Quem paga ${linha.descricao}`}
              />

              <Button
                variante="fantasma"
                tamanho="pequeno"
                title="Dividir esta compra entre várias pessoas"
                onClick={aoRatear}
              >
                Ratear
              </Button>
            </span>
          </label>
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <label className="flex flex-1 flex-col gap-1">
          <span className="text-xs text-texto-suave">
            Fatura
            {/* A divergência é marcada linha a linha, não só no total: é assim que se
                descobre QUAL compra caiu no mês errado. */}
            {divergente && <span className="ml-1 text-atencao">difere do mês escolhido</span>}
          </span>

          <Select
            aria-label={`Fatura de ${linha.descricao}`}
            value={fatura}
            onChange={(evento) => aoTrocarFatura(evento.target.value)}
            className={divergente ? 'border-atencao' : undefined}
          >
            {mesesVizinhos(mes).map((opcao) => (
              <option key={opcao} value={opcao}>
                {formatarMes(opcao)}
              </option>
            ))}
            {!mesesVizinhos(mes).includes(fatura) && (
              <option value={fatura}>{formatarMes(fatura)}</option>
            )}
          </Select>
        </label>

        <label className="flex flex-1 flex-col gap-1">
          <span className="text-xs text-texto-suave">Categoria</span>

          {/* Classificar aqui, e não depois: é neste momento que se sabe o que a compra
              foi. Duas semanas depois, "PG *IFD" não diz nada a ninguém. */}
          <SeletorDeCategoria
            valor={categoria}
            aoMudar={aoTrocarCategoria}
            rotulo={`Categoria de ${linha.descricao}`}
          />
        </label>
      </div>

      {escrevendo && (
        <label className="flex flex-col gap-1">
          <span className="text-xs text-texto-suave">Observação</span>

          <textarea
            rows={2}
            maxLength={500}
            autoFocus
            value={observacao ?? ''}
            placeholder="O que você quer lembrar sobre esta compra"
            onChange={(evento) => aoTrocarObservacao(evento.target.value || null)}
            onBlur={() => {
              // Fecha ao sair vazia: um campo aberto e em branco em cada linha vira o
              // mesmo ruído que o "+" existe para evitar.
              if (!observacao) setEscrevendo(false);
            }}
            className="w-full rounded-padrao border border-borda bg-superficie px-3 py-2 text-base text-texto transition-colors placeholder:text-texto-suave hover:border-texto-suave md:text-sm"
          />
        </label>
      )}
    </CartaoUi>
  );
}

/**
 * O pagamento encontrado no extrato, e o que fazer com ele.
 *
 * Ele é a única linha do arquivo que pertence a outro mês: quita a fatura anterior. Na
 * primeira importação de um cartão essa fatura não existe no sistema, e é aí que a escolha
 * importa — ignorar em silêncio some com um valor que a pessoa vê no extrato do banco.
 */
function LinhaDePagamento({
  linha,
  acao,
  aoTrocarAcao,
}: {
  linha: PagamentoDaPrevia;
  acao: AcaoDoPagamento;
  aoTrocarAcao: (valor: AcaoDoPagamento) => void;
}) {
  const mes = formatarMes(linha.faturaSugerida);

  return (
    <CartaoUi className="flex flex-col gap-3 p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="truncate text-sm font-medium text-texto">{linha.descricao}</p>
          <p className="text-xs text-texto-suave">
            {formatarData(linha.data)} · fatura de {mes}
          </p>
        </div>

        <Valor valor={linha.valor} tom="positivo" />
      </div>

      {!linha.faturaExiste && (
        <p className="flex items-start gap-2 text-xs text-atencao">
          <Warning size={14} className="mt-0.5 shrink-0" aria-hidden />A fatura de {mes} não está no
          sistema. É o normal na primeira importação deste cartão.
        </p>
      )}

      <label className="flex flex-col gap-1">
        <span className="text-xs text-texto-suave">O que fazer</span>

        <Select
          aria-label={`O que fazer com ${linha.descricao}`}
          value={acao}
          onChange={(evento) => aoTrocarAcao(evento.target.value as AcaoDoPagamento)}
        >
          <option value="REGISTRAR">Abater da fatura de {mes}</option>
          <option value="IGNORAR">Ignorar este pagamento</option>
          <option value="SALDO_ANTERIOR">Registrar como saldo anterior</option>
        </Select>

        <span className="text-xs text-texto-suave">
          {acao === 'REGISTRAR' &&
            (linha.saldoEmAberto === null
              ? 'Só funciona se a fatura existir e estiver em aberto.'
              : paraCentavos(linha.saldoEmAberto) > 0
                ? `Faltam ${formatarValor(linha.saldoEmAberto)} nessa fatura.`
                : 'Essa fatura não tem mais saldo em aberto. Se este pagamento já foi registrado antes, ele é ignorado.')}
          {acao === 'IGNORAR' &&
            'Nada é gravado. Escolha certa quando a fatura anterior é de antes de você usar o sistema.'}
          {acao === 'SALDO_ANTERIOR' &&
            `Cria a fatura de ${mes} com um único lançamento deste valor, já quitado. O dinheiro saiu da conta de verdade, mas você não terá o detalhe do que foi gasto.`}
        </span>
      </label>
    </CartaoUi>
  );
}

function Linha({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-borda pb-2 last:border-0">
      <dt className="text-sm text-texto-suave">{rotulo}</dt>
      <dd className="text-sm font-medium text-texto">{valor}</dd>
    </div>
  );
}
