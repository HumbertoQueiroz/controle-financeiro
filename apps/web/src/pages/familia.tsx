import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, PencilSimple, Trash, WhatsappLogo } from '@phosphor-icons/react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  criarEspacoSchema,
  DESCRICAO_DO_PAPEL,
  ROTULO_DO_PAPEL,
  type ConviteDeEspacoCriado,
  type Familia as DadosDaFamilia,
  type LiberacoesDeVisao,
  type MembroDoEspaco,
  type PapelNoEspaco,
  type Pessoa,
} from '@controle/shared';
import { api } from '@/lib/api';
import {
  erroDaFalha,
  erroDoCampo,
  erroGeral,
  recusaDoSchema,
  useEnvioUnico,
  type ErroDeFormulario,
} from '@/lib/erros';
import { formatarMomento } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Campo, Input, InputDeTelefone, Select } from '@/components/ui/campo';
import { Cartao, TituloDaSecao } from '@/components/ui/cartao';
import { Carregando, Erro } from '@/components/ui/estados';
import { Painel } from '@/components/ui/painel';
import { PainelDeConfirmacao } from '@/components/ui/painel-de-confirmacao';
import { Switch } from '@/components/ui/switch';
import { useEspacos, useTrocarEspaco } from '@/features/espaco/use-espaco';

const PAPEIS: PapelNoEspaco[] = ['OWNER', 'EDITOR', 'COLLABORATOR', 'VIEWER'];

function mensagem(falha: unknown, padrao = 'Não foi possível') {
  return erroDaFalha(falha, padrao).mensagem;
}

/** A regra do nome da casa, a mesma da API: conferida antes de enviar. */
const NOME_DA_CASA = criarEspacoSchema.shape.nome;

/**
 * A casa: quem participa, com que papel, quem foi convidado e quem vê o quê.
 *
 * O papel diz o que cada um pode **fazer**; a visão diz o que cada um **vê**. As duas coisas
 * moram na mesma tela, mas em seções separadas, porque confundi-las é o erro mais provável
 * de quem configura: achar que tornar alguém dono faz essa pessoa ver os seus lançamentos.
 */
export function Familia() {
  const clienteDeQuery = useQueryClient();
  const [erro, setErro] = useState<string | null>(null);
  const [renomeando, setRenomeando] = useState(false);
  const [removendo, setRemovendo] = useState<MembroDoEspaco | null>(null);
  const [conviteCriado, setConviteCriado] = useState<ConviteDeEspacoCriado | null>(null);

  const familia = useQuery({
    queryKey: ['familia'],
    queryFn: () => api.get<DadosDaFamilia>('/familia'),
  });

  const visao = useQuery({
    queryKey: ['familia', 'visao'],
    queryFn: () => api.get<LiberacoesDeVisao>('/familia/visao'),
  });

  const recarregar = async () => {
    setErro(null);
    await clienteDeQuery.invalidateQueries({ queryKey: ['familia'] });
    await clienteDeQuery.invalidateQueries({ queryKey: ['espacos'] });
  };

  const alterarPapel = useMutation({
    mutationFn: ({ usuarioId, papel }: { usuarioId: string; papel: PapelNoEspaco }) =>
      api.patch(`/familia/membros/${usuarioId}`, { papel }),
    onSuccess: recarregar,
    onError: (falha) => setErro(mensagem(falha)),
  });

  const remover = useMutation({
    mutationFn: (membro: MembroDoEspaco) => api.delete(`/familia/membros/${membro.usuarioId}`),
    onSuccess: async (_resposta, membro) => {
      setRemovendo(null);

      // Quem saiu não tem mais o que ver aqui: volta para a própria casa.
      if (membro.eu) {
        clienteDeQuery.clear();
        window.location.assign('/app');

        return;
      }

      await recarregar();
    },
    onError: (falha) => setErro(mensagem(falha)),
  });

  const alternarVisao = useMutation({
    mutationFn: ({ usuarioId, liberar }: { usuarioId: string; liberar: boolean }) =>
      liberar
        ? api.post('/familia/visao', { usuarioId })
        : api.delete(`/familia/visao/${usuarioId}`),
    onSuccess: () => clienteDeQuery.invalidateQueries({ queryKey: ['familia', 'visao'] }),
    onError: (falha) => setErro(mensagem(falha)),
  });

  const revogarConvite = useMutation({
    mutationFn: (id: string) => api.delete(`/familia/convites/${id}`),
    onSuccess: recarregar,
    onError: (falha) => setErro(mensagem(falha)),
  });

  if (familia.isLoading) return <Carregando />;

  if (familia.isError || !familia.data) {
    return (
      <Erro
        mensagem="Não foi possível carregar a família"
        aoTentarDeNovo={() => familia.refetch()}
      />
    );
  }

  const dados = familia.data;
  const souDono = dados.meuPapel === 'OWNER';
  const outros = dados.membros.filter((membro) => !membro.eu);
  const liberadosPorMim = new Set(visao.data?.concedidas.map((item) => item.usuarioId));

  return (
    <>
      <TituloDaSecao
        titulo={dados.nome}
        descricao={`Você é ${ROTULO_DO_PAPEL[dados.meuPapel].toLowerCase()} nesta casa.`}
        voltar={{ para: '/app/mais', rotulo: 'Mais' }}
      />

      {souDono && (
        <div className="flex">
          <Button variante="secundaria" tamanho="pequeno" onClick={() => setRenomeando(true)}>
            <PencilSimple size={16} aria-hidden />
            Renomear
          </Button>
        </div>
      )}

      {erro && (
        <p role="alert" className="text-sm text-negativo">
          {erro}
        </p>
      )}

      {/* ------------------------------------------------------------ membros */}
      <section className="flex flex-col gap-3">
        <TituloDaSecao
          titulo="Quem participa"
          descricao="O papel define o que cada um pode fazer."
        />

        <ul className="flex flex-col gap-2">
          {dados.membros.map((membro) => (
            <li key={membro.usuarioId}>
              <Cartao className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <p className="truncate font-medium text-texto">
                    {membro.nome}
                    {membro.eu && <span className="text-texto-suave"> (você)</span>}
                  </p>
                  <p className="truncate text-xs text-texto-suave">{membro.email}</p>
                  <p className="text-xs text-texto-suave">Desde {formatarMomento(membro.desde)}</p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {souDono ? (
                    <Select
                      aria-label={`Papel de ${membro.nome}`}
                      value={membro.papel}
                      disabled={alterarPapel.isPending}
                      onChange={(evento) =>
                        alterarPapel.mutate({
                          usuarioId: membro.usuarioId,
                          papel: evento.target.value as PapelNoEspaco,
                        })
                      }
                      className="w-40"
                    >
                      {PAPEIS.map((papel) => (
                        <option key={papel} value={papel}>
                          {ROTULO_DO_PAPEL[papel]}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <span className="rounded-full bg-superficie-2 px-3 py-1 text-xs text-texto">
                      {ROTULO_DO_PAPEL[membro.papel]}
                    </span>
                  )}

                  {(souDono || membro.eu) && (
                    <Button
                      variante="fantasma"
                      tamanho="icone"
                      aria-label={membro.eu ? 'Sair desta casa' : `Tirar ${membro.nome} da casa`}
                      onClick={() => setRemovendo(membro)}
                    >
                      <Trash size={18} aria-hidden />
                    </Button>
                  )}
                </div>
              </Cartao>
            </li>
          ))}
        </ul>

        <ul className="flex flex-col gap-1 text-xs text-texto-suave">
          {PAPEIS.map((papel) => (
            <li key={papel}>
              <strong className="text-texto">{ROTULO_DO_PAPEL[papel]}:</strong>{' '}
              {DESCRICAO_DO_PAPEL[papel]}
            </li>
          ))}
        </ul>
      </section>

      {/* ------------------------------------------------------------ convites */}
      {souDono && (
        <FormularioDeConvite
          aoCriar={async (criado) => {
            await navigator.clipboard?.writeText(criado.urlDoConvite).catch(() => undefined);
            setConviteCriado(criado);
            await recarregar();
          }}
        />
      )}

      {souDono && dados.convites.length > 0 && (
        <section className="flex flex-col gap-3">
          <TituloDaSecao titulo="Convites pendentes" />
          <ul className="flex flex-col gap-2">
            {dados.convites.map((convite) => (
              <li key={convite.id}>
                <Cartao className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="truncate font-medium text-texto">{convite.email}</p>
                    <p className="text-xs text-texto-suave">
                      {ROTULO_DO_PAPEL[convite.papel]} · expira {formatarMomento(convite.expiraEm)}
                    </p>
                  </div>
                  <Button
                    variante="fantasma"
                    tamanho="icone"
                    aria-label={`Cancelar convite de ${convite.email}`}
                    disabled={revogarConvite.isPending}
                    onClick={() => revogarConvite.mutate(convite.id)}
                  >
                    <Trash size={18} aria-hidden />
                  </Button>
                </Cartao>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ------------------------------------------------------------ visão */}
      <section className="flex flex-col gap-3">
        <TituloDaSecao
          titulo="Quem vê os meus lançamentos"
          descricao="Por padrão, cada um vê o que lançou e aquilo de que participa. Nem o dono vê o resto. Libere a visão total para quem você quiser — e desfaça quando quiser."
        />

        {outros.length === 0 ? (
          <p className="text-sm text-texto-suave">Ninguém mais participa desta casa ainda.</p>
        ) : (
          <Cartao className="flex flex-col gap-1 p-4">
            {outros.map((membro) => (
              <Switch
                key={membro.usuarioId}
                rotulo={membro.nome}
                auxilio={
                  liberadosPorMim.has(membro.usuarioId)
                    ? 'Vê todos os seus lançamentos'
                    : 'Vê só o que tem a ver com ele ou ela'
                }
                ligado={liberadosPorMim.has(membro.usuarioId)}
                aoAlternar={(liberar) =>
                  alternarVisao.mutate({ usuarioId: membro.usuarioId, liberar })
                }
              />
            ))}
          </Cartao>
        )}

        {visao.data && visao.data.recebidas.length > 0 && (
          <p className="text-sm text-texto-suave wrap-anywhere">
            Você vê todos os lançamentos de:{' '}
            <strong className="text-texto">
              {visao.data.recebidas.map((item) => item.nome).join(', ')}
            </strong>
          </p>
        )}
      </section>

      <OutrasCasas />

      <PainelDeConfirmacao
        aberto={removendo !== null}
        aoFechar={() => setRemovendo(null)}
        titulo={removendo?.eu ? 'Sair desta casa' : 'Tirar da casa'}
        descricao="Os lançamentos continuam; o que sai é o acesso."
        rotuloDeConfirmar={removendo?.eu ? 'Sair' : 'Tirar'}
        rotuloEmAndamento="Saindo…"
        emAndamento={remover.isPending}
        erro={remover.isError ? mensagem(remover.error) : null}
        aoConfirmar={() => remover.mutate(removendo!)}
      >
        <p className="text-sm text-texto wrap-anywhere">
          {removendo?.eu ? (
            <>Você deixa de ver esta casa. Para voltar, alguém precisa convidar você de novo.</>
          ) : (
            <>
              <strong>{removendo?.nome}</strong> deixa de ver esta casa. A ficha dela e os
              lançamentos em que aparece continuam aqui.
            </>
          )}
        </p>
      </PainelDeConfirmacao>

      <PainelDeRenomear
        aberto={renomeando}
        nomeAtual={dados.nome}
        aoFechar={() => setRenomeando(false)}
        aoSalvar={recarregar}
      />

      <DialogoDoConvite convite={conviteCriado} aoFechar={() => setConviteCriado(null)} />
    </>
  );
}

/** Os campos do convite, pelo nome que a API usa para apontar o erro. */
const CAMPOS_DO_CONVITE = ['email', 'papel', 'telefone', 'pessoaId'];

function FormularioDeConvite({ aoCriar }: { aoCriar: (criado: ConviteDeEspacoCriado) => void }) {
  const [erro, setErro] = useState<ErroDeFormulario | null>(null);
  const enviarUmaVez = useEnvioUnico();
  const pessoas = useQuery({ queryKey: ['pessoas'], queryFn: () => api.get<Pessoa[]>('/pessoas') });
  const pessoasSemConta = pessoas.data?.filter((pessoa) => !pessoa.usuarioId) ?? [];

  const convidar = useMutation({
    mutationFn: (dados: Record<string, string>) =>
      api.post<ConviteDeEspacoCriado>('/familia/convites', dados),
    onSuccess: (criado) => {
      setErro(null);
      aoCriar(criado);
    },
    onError: (falha) => setErro(erroDaFalha(falha)),
  });

  const aoEnviar = (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    const formulario = evento.currentTarget;
    const dados = new FormData(formulario);
    const telefone = String(dados.get('telefone') ?? '').trim();
    const pessoaId = String(dados.get('pessoaId') ?? '').trim();

    enviarUmaVez(() =>
      convidar.mutateAsync(
        {
          email: String(dados.get('email')),
          papel: String(dados.get('papel')),
          ...(telefone ? { telefone } : {}),
          ...(pessoaId ? { pessoaId } : {}),
        },
        { onSuccess: () => formulario.reset() },
      ),
    );
  };

  return (
    <section className="flex flex-col gap-3">
      <TituloDaSecao titulo="Convidar para a casa" />
      <Cartao className="p-5">
        <form onSubmit={aoEnviar} className="flex flex-col gap-4">
          <Campo rotulo="E-mail da pessoa" erro={erroDoCampo(erro, 'email')}>
            {(id) => (
              <Input id={id} name="email" type="email" inputMode="email" maxLength={254} required />
            )}
          </Campo>

          {/* Só o nome do papel na opção: com a descrição junto, o texto escolhido aparecia
              cortado no celular. O que cada papel faz está na lista de "Quem participa". */}
          <Campo
            rotulo="Papel"
            auxilio="O que cada papel pode fazer está na lista de quem participa, acima."
            erro={erroDoCampo(erro, 'papel')}
          >
            {(id) => (
              <Select id={id} name="papel" defaultValue="EDITOR">
                {PAPEIS.map((papel) => (
                  <option key={papel} value={papel}>
                    {ROTULO_DO_PAPEL[papel]}
                  </option>
                ))}
              </Select>
            )}
          </Campo>

          <Campo
            rotulo="WhatsApp (opcional)"
            auxilio="Só números, com DDD. Sem isso, você escolhe o contato no app."
            erro={erroDoCampo(erro, 'telefone')}
          >
            {(id) => <InputDeTelefone id={id} name="telefone" />}
          </Campo>

          <Campo
            rotulo="Já está na lista de pessoas? (opcional)"
            auxilio="Ao aceitar, a pessoa passa a ver o que já foi lançado no nome dela."
            erro={erroDoCampo(erro, 'pessoaId')}
          >
            {(id) => (
              <Select id={id} name="pessoaId" defaultValue="">
                <option value="">Não vincular a ninguém</option>
                {pessoasSemConta.map((pessoa) => (
                  <option key={pessoa.id} value={pessoa.id}>
                    {pessoa.nome}
                  </option>
                ))}
              </Select>
            )}
          </Campo>

          {erroGeral(erro, ...CAMPOS_DO_CONVITE) && (
            <p role="alert" className="text-sm text-negativo">
              {erroGeral(erro, ...CAMPOS_DO_CONVITE)}
            </p>
          )}

          <Button type="submit" largura="cheia" disabled={convidar.isPending}>
            {convidar.isPending ? 'Gerando convite…' : 'Gerar convite'}
          </Button>
        </form>
      </Cartao>
    </section>
  );
}

/** As outras casas da pessoa: qual abre por padrão, e criar mais uma. */
function OutrasCasas() {
  const clienteDeQuery = useQueryClient();
  const espacos = useEspacos();
  const trocar = useTrocarEspaco();
  const [erro, setErro] = useState<string | null>(null);
  // O erro de criar fica junto do campo "Nova casa"; o de tornar padrão, no topo da seção.
  const [erroAoCriar, setErroAoCriar] = useState<ErroDeFormulario | null>(null);
  const enviarUmaVez = useEnvioUnico();

  const tornarPadrao = useMutation({
    mutationFn: (espacoId: string) => api.put('/espacos/padrao', { espacoId }),
    onSuccess: () => clienteDeQuery.invalidateQueries({ queryKey: ['espacos'] }),
    onError: (falha) => setErro(mensagem(falha)),
  });

  const criar = useMutation({
    mutationFn: (nome: string) => api.post<{ id: string }>('/espacos', { nome }),
    onSuccess: (criado) => trocar(criado.id),
    onError: (falha) => setErroAoCriar(erroDaFalha(falha)),
  });

  const aoCriar = (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    const nome = String(new FormData(evento.currentTarget).get('nome') ?? '');
    const recusa = recusaDoSchema(NOME_DA_CASA, nome);

    if (recusa) {
      setErroAoCriar({ mensagem: recusa, campo: 'nome' });

      return;
    }

    setErroAoCriar(null);
    enviarUmaVez(() => criar.mutateAsync(nome));
  };

  return (
    <section className="flex flex-col gap-3">
      <TituloDaSecao
        titulo="Minhas casas"
        descricao="Cada casa tem as próprias pessoas, cartões e categorias. A padrão é a que abre ao entrar."
      />

      {erro && (
        <p role="alert" className="text-sm text-negativo">
          {erro}
        </p>
      )}

      <ul className="flex flex-col gap-2">
        {espacos.data?.map((espaco) => (
          <li key={espaco.id}>
            <Cartao className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="truncate font-medium text-texto" title={espaco.nome}>
                  {espaco.nome}
                </p>
                <p className="text-xs text-texto-suave">
                  {ROTULO_DO_PAPEL[espaco.papel]} · {espaco.membros}{' '}
                  {espaco.membros === 1 ? 'pessoa' : 'pessoas'}
                  {espaco.padrao && ' · abre ao entrar'}
                </p>
              </div>

              <div className="flex shrink-0 gap-2">
                {!espaco.padrao && (
                  <Button
                    variante="secundaria"
                    tamanho="pequeno"
                    disabled={tornarPadrao.isPending}
                    onClick={() => tornarPadrao.mutate(espaco.id)}
                  >
                    Tornar padrão
                  </Button>
                )}
                <Button variante="fantasma" tamanho="pequeno" onClick={() => trocar(espaco.id)}>
                  Abrir
                </Button>
              </div>
            </Cartao>
          </li>
        ))}
      </ul>

      <Cartao className="p-5">
        <form onSubmit={aoCriar} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <Campo
              rotulo="Nova casa"
              auxilio="Ex.: Casa dos pais, República. Até 60 caracteres."
              erro={erroAoCriar?.mensagem}
            >
              {(id) => (
                <Input
                  id={id}
                  name="nome"
                  required
                  minLength={2}
                  maxLength={60}
                  aria-invalid={erroAoCriar ? true : undefined}
                  onInput={() => setErroAoCriar(null)}
                />
              )}
            </Campo>
          </div>
          <Button type="submit" disabled={criar.isPending}>
            {criar.isPending ? 'Criando…' : 'Criar casa'}
          </Button>
        </form>
      </Cartao>
    </section>
  );
}

function PainelDeRenomear({
  aberto,
  nomeAtual,
  aoFechar,
  aoSalvar,
}: {
  aberto: boolean;
  nomeAtual: string;
  aoFechar: () => void;
  aoSalvar: () => Promise<void>;
}) {
  const [erro, setErro] = useState<string | null>(null);
  const enviarUmaVez = useEnvioUnico();
  const salvar = useMutation({
    mutationFn: (nome: string) => api.patch('/familia', { nome }),
    onSuccess: async () => {
      await aoSalvar();
      aoFechar();
    },
    onError: (falha) => setErro(mensagem(falha)),
  });

  // Reabrir o painel começa limpo: o erro de uma tentativa anterior, já fechada, não diz
  // nada sobre o nome que está no campo agora.
  useEffect(() => {
    if (aberto) setErro(null);
  }, [aberto]);

  return (
    <Painel aberto={aberto} aoFechar={aoFechar} titulo="Renomear casa">
      <form
        onSubmit={(evento) => {
          evento.preventDefault();
          const nome = String(new FormData(evento.currentTarget).get('nome') ?? '');
          const recusa = recusaDoSchema(NOME_DA_CASA, nome);

          if (recusa) {
            setErro(recusa);

            return;
          }

          enviarUmaVez(() => salvar.mutateAsync(nome));
        }}
        className="flex flex-col gap-4"
      >
        <Campo rotulo="Nome" auxilio="Até 60 caracteres." erro={erro ?? undefined}>
          {(id) => (
            <Input
              id={id}
              name="nome"
              defaultValue={nomeAtual}
              required
              minLength={2}
              maxLength={60}
              aria-invalid={erro ? true : undefined}
              onInput={() => setErro(null)}
            />
          )}
        </Campo>
        <Button type="submit" largura="cheia" disabled={salvar.isPending}>
          {salvar.isPending ? 'Salvando…' : 'Salvar'}
        </Button>
      </form>
    </Painel>
  );
}

/**
 * O convite recém-criado. O sistema não envia nada: o link é copiado e a entrega fica com o
 * dono, pelo canal que ele já usa.
 */
function DialogoDoConvite({
  convite,
  aoFechar,
}: {
  convite: ConviteDeEspacoCriado | null;
  aoFechar: () => void;
}) {
  const [copiado, setCopiado] = useState(false);

  const copiar = async () => {
    await navigator.clipboard?.writeText(convite?.urlDoConvite ?? '');
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  };

  return (
    <Painel
      aberto={Boolean(convite)}
      aoFechar={aoFechar}
      titulo="Link copiado"
      descricao={`Envie para ${convite?.email}. O link vale uma vez só e expira em 7 dias.`}
      rodape={
        <>
          <Button variante="secundaria" onClick={aoFechar}>
            Sair
          </Button>
          <a
            href={convite?.urlDoWhatsApp}
            target="_blank"
            rel="noreferrer"
            onClick={aoFechar}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-padrao bg-destaque px-4 text-sm font-medium text-destaque-texto transition-opacity hover:opacity-90 active:opacity-80"
          >
            <WhatsappLogo size={20} weight="fill" aria-hidden />
            Enviar por WhatsApp
          </a>
        </>
      }
    >
      <div className="flex flex-col gap-2">
        <label htmlFor="link-do-convite-familia" className="text-sm font-medium text-texto">
          Link do convite
        </label>
        <div className="flex items-center gap-2">
          <input
            id="link-do-convite-familia"
            readOnly
            value={convite?.urlDoConvite ?? ''}
            onFocus={(evento) => evento.currentTarget.select()}
            className="min-h-11 min-w-0 flex-1 rounded-padrao border border-borda bg-superficie-2 px-3 text-sm text-texto"
          />
          <Button variante="secundaria" tamanho="icone" aria-label="Copiar link" onClick={copiar}>
            {copiado ? <Check size={18} aria-hidden /> : <Copy size={18} aria-hidden />}
          </Button>
        </div>
        <p className="text-xs text-texto-suave">
          Trate o link como uma senha: quem o receber entra na casa com o papel escolhido.
        </p>
      </div>
    </Painel>
  );
}
