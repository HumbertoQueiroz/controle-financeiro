import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Plus } from '@phosphor-icons/react';
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Fechamento, Membro, Pessoa, PreviaDoFechamento } from '@controle/shared';
import { api } from '@/lib/api';
import {
  erroDaFalha,
  erroDoCampo,
  erroGeral,
  useEnvioUnico,
  type ErroDeFormulario,
} from '@/lib/erros';
import { comMaiuscula, formatarData, formatarMes, formatarMomento, mesAtual } from '@/lib/utils';
import { usePapel } from '@/features/espaco/use-espaco';
import { Button } from '@/components/ui/button';
import { Campo, Input, Select } from '@/components/ui/campo';
import { Cartao, TituloDaSecao } from '@/components/ui/cartao';
import { Carregando, Erro, Vazio } from '@/components/ui/estados';
import { Painel } from '@/components/ui/painel';
import { Valor } from '@/components/ui/valor';

interface Evento {
  id: string;
  nome: string;
  data: string;
  total: string;
}

/** Um fechamento do histórico do grupo, como `GET /grupos/:id/fechamentos` devolve. */
interface FechamentoDoGrupo {
  id: string;
  periodo: string;
  fechadoEm: string | null;
  /** Falso quando só parte dos membros fechou: cada um quita o que é seu. */
  fechado: boolean;
  transferencias: PreviaDoFechamento['transferencias'];
}

/** "1 conta" / "3 contas": a contagem aparece em várias frases do fechamento. */
function contas(quantidade: number) {
  return `${quantidade} conta${quantidade === 1 ? '' : 's'}`;
}

/** O que fica para os outros ao fechar só a sua parte, com o plural certo ("A outra conta fica…"). */
function fraseDosOutros(quantidade: number) {
  return quantidade === 1
    ? 'A outra conta fica em aberto até quem está nela fechar a própria parte.'
    : `As outras ${contas(quantidade)} ficam em aberto até quem está nelas fechar a própria parte.`;
}

export function DetalheDoGrupo() {
  const { id = '' } = useParams();
  const clienteDeQuery = useQueryClient();
  const [painel, setPainel] = useState<'nenhum' | 'membro' | 'role'>('nenhum');
  const [periodo, setPeriodo] = useState(mesAtual());
  const [confirmandoFechamento, setConfirmandoFechamento] = useState(false);
  // O que o último fechamento fez. Fica na tela até trocar o mês: num fechamento parcial,
  // é o único lugar que diz que o mês continua aberto para os outros.
  const [resultado, setResultado] = useState<Fechamento | null>(null);
  const [erroDoMembro, setErroDoMembro] = useState<ErroDeFormulario | null>(null);
  const [erroDoRole, setErroDoRole] = useState<ErroDeFormulario | null>(null);
  // Colaborador e leitor não escrevem no grupo: a API recusa com 403, então nem oferecer.
  const { podeEditar } = usePapel();
  // Uma trava por ação: o `disabled` do botão chega um render atrasado, e o segundo clique
  // criava dois rolês ou fechava o mês duas vezes.
  const enviarMembroUmaVez = useEnvioUnico();
  const enviarRoleUmaVez = useEnvioUnico();
  const fecharUmaVez = useEnvioUnico();

  const membros = useQuery({
    queryKey: ['membros', id],
    queryFn: () => api.get<Membro[]>(`/grupos/${id}/membros`),
  });
  const eventos = useQuery({
    queryKey: ['roles', id],
    queryFn: () => api.get<Evento[]>(`/grupos/${id}/roles`),
  });
  const pessoas = useQuery({ queryKey: ['pessoas'], queryFn: () => api.get<Pessoa[]>('/pessoas') });

  // Apagar o campo Mês deixa o período vazio, e a API recusa com 400 — que aparecia como
  // "Não foi possível calcular", sem dizer o que fazer (INI-007, rodada 4).
  const periodoValido = /^\d{4}-\d{2}$/.test(periodo);

  const previa = useQuery({
    queryKey: ['fechamento', id, periodo],
    queryFn: () => api.get<PreviaDoFechamento>(`/grupos/${id}/fechamento?periodo=${periodo}`),
    enabled: periodoValido,
  });

  const historico = useQuery({
    queryKey: ['fechamentos-do-grupo', id],
    queryFn: () => api.get<FechamentoDoGrupo[]>(`/grupos/${id}/fechamentos`),
  });

  const invalidarTudo = async () => {
    await Promise.all([
      clienteDeQuery.invalidateQueries({ queryKey: ['fechamentos-do-grupo', id] }),
      clienteDeQuery.invalidateQueries({ queryKey: ['lancamentos'] }),
      clienteDeQuery.invalidateQueries({ queryKey: ['membros', id] }),
      clienteDeQuery.invalidateQueries({ queryKey: ['roles', id] }),
      clienteDeQuery.invalidateQueries({ queryKey: ['fechamento', id] }),
      clienteDeQuery.invalidateQueries({ queryKey: ['resumo'] }),
    ]);
  };

  const adicionarMembro = useMutation({
    mutationFn: (pessoaId: string) => api.post(`/grupos/${id}/membros`, { pessoaId }),
    onSuccess: async () => {
      setPainel('nenhum');
      await invalidarTudo();
    },
    onError: (falha) => setErroDoMembro(erroDaFalha(falha, 'Não foi possível adicionar')),
  });

  const criarRole = useMutation({
    mutationFn: (dados: { nome: string; data: string }) => api.post(`/grupos/${id}/roles`, dados),
    onSuccess: async () => {
      setPainel('nenhum');
      await invalidarTudo();
    },
    onError: (falha) => setErroDoRole(erroDaFalha(falha, 'Não foi possível criar o rolê')),
  });

  const abrirPainel = (qual: 'membro' | 'role') => {
    setErroDoMembro(null);
    setErroDoRole(null);
    setPainel(qual);
  };

  const fechar = useMutation({
    mutationFn: () => api.post<Fechamento>(`/grupos/${id}/fechamento`, { periodo }),
    onSuccess: async (feito) => {
      setConfirmandoFechamento(false);
      setResultado(feito);
      await invalidarTudo();
    },
    // Recusa de estado (409/422: outro membro fechou antes, o mês mudou) deixa a prévia
    // velha; recarregar mostra o que sobrou de fato.
    onError: () => invalidarTudo(),
  });

  const idsDosMembros = new Set(membros.data?.map((membro) => membro.pessoaId));
  const disponiveis = pessoas.data?.filter((pessoa) => !idsDosMembros.has(pessoa.id)) ?? [];

  return (
    <>
      {/* O destino é a lista de grupos: quem chega por link direto de um aviso não tem
          para onde o `history.back()` voltar dentro do app. */}
      <Link
        to="/app/grupos"
        className="flex min-h-11 w-fit items-center gap-1 text-sm text-texto-suave transition-colors hover:text-texto"
      >
        <ArrowLeft size={16} aria-hidden />
        Grupos
      </Link>

      <section className="flex flex-col gap-3">
        <TituloDaSecao
          titulo="Participantes"
          acao={
            podeEditar && (
              <Button variante="secundaria" tamanho="pequeno" onClick={() => abrirPainel('membro')}>
                <Plus size={16} aria-hidden />
                Adicionar
              </Button>
            )
          }
        />

        {membros.isLoading && <Carregando linhas={2} />}

        {membros.data && (
          <div className="flex flex-wrap gap-2">
            {membros.data.map((membro) => (
              <span
                key={membro.pessoaId}
                className="max-w-full rounded-full border border-borda px-3 py-1.5 text-sm text-texto wrap-anywhere"
              >
                {membro.nome}
              </span>
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <TituloDaSecao
          titulo="Rolês"
          acao={
            podeEditar && (
              <Button variante="secundaria" tamanho="pequeno" onClick={() => abrirPainel('role')}>
                <Plus size={16} aria-hidden />
                Novo rolê
              </Button>
            )
          }
        />

        {eventos.isLoading && <Carregando linhas={2} />}

        {eventos.data?.length === 0 && (
          <Vazio
            titulo="Nenhum rolê ainda"
            descricao={
              podeEditar
                ? 'Crie um rolê para lançar as despesas dele.'
                : 'Quando alguém criar um rolê, ele aparece aqui.'
            }
          />
        )}

        {eventos.data && eventos.data.length > 0 && (
          <ul className="flex flex-col gap-2">
            {eventos.data.map((evento) => (
              <li key={evento.id}>
                <Link to={`/app/roles/${evento.id}`}>
                  <Cartao className="flex min-h-14 items-center justify-between gap-3 p-4 transition-colors hover:bg-superficie-2">
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <p className="font-medium text-texto wrap-anywhere">{evento.nome}</p>
                      <p className="text-xs text-texto-suave">{formatarData(evento.data)}</p>
                    </div>
                    <Valor valor={evento.total} className="shrink-0" />
                  </Cartao>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <TituloDaSecao titulo="Fechamento do mês" descricao="Quem paga quem, já compensado." />

        <Cartao className="flex flex-col gap-4 p-4">
          <Campo rotulo="Mês">
            {(campoId) => (
              <Input
                id={campoId}
                type="month"
                value={periodo}
                onChange={(evento) => {
                  setPeriodo(evento.target.value);
                  setResultado(null);
                }}
              />
            )}
          </Campo>

          {!periodoValido && (
            <p role="alert" className="text-sm text-texto-suave">
              Escolha um mês para ver o fechamento.
            </p>
          )}
          {periodoValido && previa.isLoading && <Carregando linhas={2} />}
          {/* A frase da API, quando veio: "não foi possível" sozinho não diz o que fazer. */}
          {periodoValido && previa.isError && (
            <Erro
              mensagem={erroDaFalha(previa.error, 'Não foi possível calcular').mensagem}
              aoTentarDeNovo={() => previa.refetch()}
            />
          )}

          {previa.data && (
            <>
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium text-texto">Saldo de cada um</p>

                {previa.data.saldos.length === 0 && (
                  <p className="text-sm text-texto-suave">
                    Nenhuma despesa em {formatarMes(periodo)}.
                  </p>
                )}

                {previa.data.saldos.map((saldo) => (
                  <div key={saldo.pessoaId} className="flex items-center justify-between gap-3">
                    <span className="min-w-0 text-sm text-texto wrap-anywhere">{saldo.nome}</span>
                    {/* Sinal sempre visível: quem não distingue verde de vermelho precisa
                        do "+" e do "−" para ler a coluna. */}
                    <Valor valor={saldo.saldo} tom="automatico" className="shrink-0" />
                  </div>
                ))}
              </div>

              {previa.data.transferencias.length > 0 && (
                <div className="flex flex-col gap-2 border-t border-borda pt-4">
                  <p className="text-sm font-medium text-texto">Para acertar</p>

                  {previa.data.transferencias.map((transferencia, indice) => (
                    <div
                      key={`${transferencia.dePessoaId}-${transferencia.paraPessoaId}-${indice}`}
                      className="flex items-center justify-between gap-3"
                    >
                      <span className="min-w-0 text-sm text-texto wrap-anywhere">
                        {transferencia.de} paga {transferencia.para}
                      </span>
                      <Valor valor={transferencia.valor} className="shrink-0" />
                    </div>
                  ))}

                  <ResumoDoFechamento previa={previa.data} />

                  {/* Só com algo seu em aberto: quem já fechou a parte (acerto pendente
                      incluído) recebe `obrigacoesSuas` 0 e não vê o botão. */}
                  {podeEditar && previa.data.obrigacoesSuas > 0 && (
                    <Button
                      variante="secundaria"
                      largura="cheia"
                      onClick={() => {
                        fechar.reset();
                        setConfirmandoFechamento(true);
                      }}
                    >
                      {previa.data.obrigacoesSuas < previa.data.obrigacoesEmAberto
                        ? `Fechar a minha parte de ${formatarMes(periodo)}`
                        : `Fechar ${formatarMes(periodo)}`}
                    </Button>
                  )}
                </div>
              )}
            </>
          )}

          {resultado && (
            <p role="status" className="rounded-padrao bg-superficie-2 p-3 text-sm text-texto">
              {resultado.fechado
                ? `${comMaiuscula(formatarMes(resultado.periodo))} fechado: ${contas(resultado.obrigacoesQuitadas)} sua${resultado.obrigacoesQuitadas === 1 ? '' : 's'} quitada${resultado.obrigacoesQuitadas === 1 ? '' : 's'}, e não sobrou nada em aberto.`
                : `Sua parte foi quitada: ${contas(resultado.obrigacoesQuitadas)}. ${contas(resultado.obrigacoesEmAberto)} continua${resultado.obrigacoesEmAberto === 1 ? '' : 'm'} em aberto, à espera de quem está nela${resultado.obrigacoesEmAberto === 1 ? '' : 's'}; o mês fecha quando cada um fechar a sua parte.`}
            </p>
          )}
        </Cartao>
      </section>

      {historico.data && historico.data.length > 0 && (
        <section className="flex flex-col gap-3">
          <TituloDaSecao titulo="Fechamentos anteriores" />

          <ul className="flex flex-col gap-2">
            {historico.data.map((item) => (
              <li key={item.id}>
                <Cartao className="flex min-h-14 items-center justify-between gap-3 p-4">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="font-medium text-texto">
                      {comMaiuscula(formatarMes(item.periodo))}
                    </p>
                    <p className="text-xs text-texto-suave">
                      {item.fechado && item.fechadoEm
                        ? `Fechado em ${formatarMomento(item.fechadoEm)}`
                        : 'Falta a parte de outros participantes'}
                    </p>
                  </div>

                  {/* Rótulo por escrito, e não só a cor: "Parcial" diz que o mês não fechou. */}
                  <span
                    className={
                      item.fechado
                        ? 'shrink-0 rounded-full bg-positivo-suave px-2 py-0.5 text-xs text-positivo'
                        : 'shrink-0 rounded-full bg-atencao-suave px-2 py-0.5 text-xs text-atencao'
                    }
                  >
                    {item.fechado ? 'Fechado' : 'Parcial'}
                  </span>
                </Cartao>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Painel
        aberto={painel === 'membro'}
        aoFechar={() => setPainel('nenhum')}
        titulo="Adicionar participante"
        descricao={
          disponiveis.length === 0 ? 'Cadastre a pessoa antes, na tela Pessoas.' : undefined
        }
      >
        {disponiveis.length > 0 && (
          <form
            onSubmit={(evento: FormEvent<HTMLFormElement>) => {
              evento.preventDefault();
              const pessoaId = String(new FormData(evento.currentTarget).get('pessoaId'));
              setErroDoMembro(null);
              enviarMembroUmaVez(() => adicionarMembro.mutateAsync(pessoaId));
            }}
            className="flex flex-col gap-4"
          >
            <Campo rotulo="Pessoa" erro={erroDoCampo(erroDoMembro, 'pessoaId')}>
              {(campoId) => (
                <Select id={campoId} name="pessoaId" required>
                  {disponiveis.map((pessoa) => (
                    <option key={pessoa.id} value={pessoa.id}>
                      {pessoa.nome}
                    </option>
                  ))}
                </Select>
              )}
            </Campo>

            {erroGeral(erroDoMembro, 'pessoaId') && (
              <p role="alert" className="text-sm text-negativo wrap-anywhere">
                {erroGeral(erroDoMembro, 'pessoaId')}
              </p>
            )}

            <Button type="submit" largura="cheia" disabled={adicionarMembro.isPending}>
              {adicionarMembro.isPending ? 'Adicionando…' : 'Adicionar'}
            </Button>
          </form>
        )}
      </Painel>

      <Painel aberto={painel === 'role'} aoFechar={() => setPainel('nenhum')} titulo="Novo rolê">
        <form
          onSubmit={(evento: FormEvent<HTMLFormElement>) => {
            evento.preventDefault();
            const dados = new FormData(evento.currentTarget);
            const role = { nome: String(dados.get('nome')), data: String(dados.get('data')) };
            setErroDoRole(null);
            enviarRoleUmaVez(() => criarRole.mutateAsync(role));
          }}
          className="flex flex-col gap-4"
        >
          <Campo rotulo="Nome" erro={erroDoCampo(erroDoRole, 'nome')}>
            {(campoId) => (
              <Input
                id={campoId}
                name="nome"
                placeholder="Churrasco"
                maxLength={80}
                required
                autoFocus
              />
            )}
          </Campo>

          <Campo
            rotulo="Data"
            auxilio="É a data do rolê que define em que mês ele entra."
            erro={erroDoCampo(erroDoRole, 'data')}
          >
            {(campoId) => <Input id={campoId} name="data" type="date" required />}
          </Campo>

          {erroGeral(erroDoRole, 'nome', 'data') && (
            <p role="alert" className="text-sm text-negativo wrap-anywhere">
              {erroGeral(erroDoRole, 'nome', 'data')}
            </p>
          )}

          <Button type="submit" largura="cheia" disabled={criarRole.isPending}>
            {criarRole.isPending ? 'Criando…' : 'Criar'}
          </Button>
        </form>
      </Painel>

      <Painel
        aberto={confirmandoFechamento}
        aoFechar={() => setConfirmandoFechamento(false)}
        titulo={`Fechar ${formatarMes(periodo)}?`}
        // Dizer o que vai acontecer antes, não depois — e só com o que é seu: cada um quita
        // o que é seu, e o resto do mês continua aberto para quem está nas outras despesas.
        descricao={
          previa.data && previa.data.obrigacoesSuas < previa.data.obrigacoesEmAberto
            ? `Quita ${contas(previa.data.obrigacoesSuas)} sua${previa.data.obrigacoesSuas === 1 ? '' : 's'} de ${formatarMes(periodo)}, cada uma com um pagamento de acerto. ${fraseDosOutros(previa.data.obrigacoesEmAberto - previa.data.obrigacoesSuas)}`
            : `Quita as contas do mês pelo plano de pagamentos acima, cada uma com um pagamento de acerto.`
        }
        rodape={
          <>
            <Button variante="secundaria" onClick={() => setConfirmandoFechamento(false)}>
              Cancelar
            </Button>
            <Button
              onClick={() => fecharUmaVez(() => fechar.mutateAsync())}
              disabled={fechar.isPending}
            >
              {fechar.isPending ? 'Fechando…' : 'Fechar mês'}
            </Button>
          </>
        }
      >
        {fechar.isError && (
          <p role="alert" className="text-sm text-negativo wrap-anywhere">
            {/* A mensagem da API, como veio (409/422 inclusive): "você não tem nada em aberto
                neste período" diz o que fazer, e um genérico não diria. */}
            {erroDaFalha(fechar.error, 'Não foi possível fechar').mensagem}
          </p>
        )}
      </Painel>
    </>
  );
}

/** Quantas contas o fechamento quita agora (as suas) e quantas ficam para os outros. */
function ResumoDoFechamento({ previa }: { previa: PreviaDoFechamento }) {
  const { obrigacoesSuas: suas, obrigacoesEmAberto: abertas } = previa;
  const dosOutros = abertas - suas;

  if (abertas === 0) return null;

  return (
    <p className="text-xs text-texto-suave">
      {suas === 0
        ? `Nada seu em aberto neste mês. ${contas(abertas)} ainda espera${abertas === 1 ? '' : 'm'} quem está nela${abertas === 1 ? '' : 's'}: cada um quita o que é seu.`
        : dosOutros === 0
          ? `Fechar quita ${contas(suas)}, todas suas, e o mês fica fechado.`
          : `Fechar quita só as ${contas(suas)} suas. ${contas(dosOutros)} de outros participantes fica${dosOutros === 1 ? '' : 'm'} em aberto até cada um fechar a sua parte.`}
    </p>
  );
}
