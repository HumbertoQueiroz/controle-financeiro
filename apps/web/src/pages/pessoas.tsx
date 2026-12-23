import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PencilSimple, Plus, Receipt, Trash } from '@phosphor-icons/react';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Pessoa } from '@controle/shared';
import { api } from '@/lib/api';
import { useAutenticacao } from '@/auth/auth-context';
import { Button } from '@/components/ui/button';
import { Campo, Input, InputDeTelefone } from '@/components/ui/campo';
import { PontoDeCor } from '@/components/ui/ponto-de-cor';
import { SeletorDeCor } from '@/components/ui/seletor-de-cor';
import { Cartao, TituloDaSecao } from '@/components/ui/cartao';
import { Carregando, Erro, Vazio } from '@/components/ui/estados';
import { Painel } from '@/components/ui/painel';
import { PainelDeConfirmacao } from '@/components/ui/painel-de-confirmacao';

export function Pessoas() {
  const navegar = useNavigate();
  const clienteDeQuery = useQueryClient();
  const { usuario } = useAutenticacao();
  const [aberto, setAberto] = useState(false);
  const [editando, setEditando] = useState<Pessoa | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  // Guarda a pessoa inteira, e não só o id: a confirmação cita o nome, e com o id ela
  // teria de reencontrar a pessoa na lista para escrever a frase.
  const [confirmando, setConfirmando] = useState<Pessoa | null>(null);
  const [erroDaExclusao, setErroDaExclusao] = useState<string | null>(null);
  const podeEditarASePropia = (pessoa: Pessoa) => pessoa.usuarioId === usuario?.id;
  // Outro membro da casa: a ficha dele não se apaga nem se renomeia daqui, mas a cor é de
  // quem olha a tela — sem ela, ele aparecia cinza no rateio e na fatura, sem como mudar.
  const soCor = (pessoa: Pessoa) => !pessoa.editavel && !podeEditarASePropia(pessoa);

  const lista = useQuery({ queryKey: ['pessoas'], queryFn: () => api.get<Pessoa[]>('/pessoas') });

  const criar = useMutation({
    mutationFn: (dados: Record<string, unknown>) => api.post<Pessoa>('/pessoas', dados),
    onSuccess: async () => {
      setAberto(false);
      setErro(null);
      await clienteDeQuery.invalidateQueries({ queryKey: ['pessoas'] });
    },
    onError: (falha) => setErro(falha instanceof Error ? falha.message : 'Não foi possível'),
  });

  const atualizar = useMutation({
    mutationFn: ({ id, dados }: { id: string; dados: Record<string, unknown> }) =>
      api.patch<Pessoa>(`/pessoas/${id}`, dados),
    onSuccess: async () => {
      setEditando(null);
      setErro(null);
      await Promise.all([
        clienteDeQuery.invalidateQueries({ queryKey: ['pessoas'] }),
        // A cor e o nome aparecem na fatura, no rateio e no saldo por participante: sem
        // invalidar, a lista de pessoas mostra o novo e o resto do app o antigo.
        clienteDeQuery.invalidateQueries({ queryKey: ['lancamentos'] }),
        clienteDeQuery.invalidateQueries({ queryKey: ['saldos-participantes'] }),
      ]);
    },
    onError: (falha) => setErro(falha instanceof Error ? falha.message : 'Não foi possível'),
  });

  const excluir = useMutation({
    mutationFn: (id: string) => api.delete<{ anonimizada: boolean }>(`/pessoas/${id}`),
    onSuccess: async () => {
      setConfirmando(null);
      setErroDaExclusao(null);
      await clienteDeQuery.invalidateQueries({ queryKey: ['pessoas'] });
    },
    onError: (falha) =>
      setErroDaExclusao(falha instanceof Error ? falha.message : 'Não foi possível excluir'),
  });

  const aoEnviar = (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    const dados = new FormData(evento.currentTarget);

    criar.mutate({
      nome: String(dados.get('nome')),
      email: String(dados.get('email') ?? '') || undefined,
      telefone: String(dados.get('telefone') ?? '') || undefined,
      // Ausente deixa o servidor girar a paleta pela ordem de cadastro. A escolha aqui é
      // opcional de propósito: cadastrar alguém não deve exigir decidir uma cor.
      cor: String(dados.get('cor') ?? '') || undefined,
    });
  };

  const aoEditar = (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    const dados = new FormData(evento.currentTarget);

    // Auto-edição: nome (apelido), telefone e cor livres. O e-mail é o login e nem aparece
    // como campo — servidor rejeita de qualquer forma se vier.
    const sePropia = podeEditarASePropia(editando!);

    // A ficha de outro membro da casa só troca a cor: nome e telefone são da conta dele.
    if (soCor(editando!)) {
      atualizar.mutate({
        id: editando!.id,
        dados: { cor: String(dados.get('cor') ?? '') || undefined },
      });
      return;
    }

    const corpo: Record<string, unknown> = {
      nome: String(dados.get('nome')),
      cor: String(dados.get('cor') ?? '') || undefined,
      telefone: String(dados.get('telefone') ?? '') || undefined,
    };

    if (!sePropia) {
      corpo.email = String(dados.get('email') ?? '');
    }

    atualizar.mutate({
      id: editando!.id,
      dados: corpo,
    });
  };

  return (
    <>
      <TituloDaSecao
        voltar={{ para: '/app/mais', rotulo: 'Mais' }}
        titulo="Pessoas"
        descricao="Quem participa das suas contas. Não precisam ter conta no sistema."
        acao={
          <Button onClick={() => setAberto(true)}>
            <Plus size={18} aria-hidden />
            Nova pessoa
          </Button>
        }
      />

      {lista.isLoading && <Carregando />}
      {lista.isError && (
        <Erro mensagem="Não foi possível carregar" aoTentarDeNovo={() => lista.refetch()} />
      )}

      {lista.data?.length === 0 && (
        <Vazio
          titulo="Nenhuma pessoa cadastrada"
          descricao="Cadastre quem participa dos seus rolês ou a quem você repassa gastos."
          acao={<Button onClick={() => setAberto(true)}>Cadastrar pessoa</Button>}
        />
      )}

      {lista.data && lista.data.length > 0 && (
        <ul className="flex flex-col gap-2">
          {lista.data.map((pessoa) => (
            <li key={pessoa.id}>
              <Cartao className="flex items-center justify-between gap-3 p-4">
                <PontoDeCor cor={pessoa.cor} />

                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <p className="truncate font-medium text-texto">{pessoa.nome}</p>
                  {pessoa.email && (
                    <p className="truncate text-xs text-texto-suave">{pessoa.email}</p>
                  )}
                  {pessoa.usuarioId && (
                    <span className="w-fit rounded-full bg-destaque-suave px-2 py-0.5 text-xs text-destaque">
                      Tem conta no sistema
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {/* Fechamento só para terceiros: acertar contas consigo mesmo não é
                      uma operação que exista. */}
                  {pessoa.editavel && (
                    <Button
                      variante="secundaria"
                      tamanho="pequeno"
                      onClick={() => navegar(`/app/pessoas/${pessoa.id}/fechamento`)}
                    >
                      <Receipt size={16} aria-hidden />
                      Fechamento
                    </Button>
                  )}

                  {/* Editar:
                      - A própria ficha do usuário: apelido, telefone e cor editáveis, e-mail
                        travado (é o login). Abre o mesmo painel dos demais, por simetria.
                      - Terceiros: editável se ainda não foram apagadas as restrições. */}
                  {soCor(pessoa) && (
                    <Button
                      variante="fantasma"
                      tamanho="icone"
                      aria-label={`Trocar a cor de ${pessoa.nome}`}
                      onClick={() => {
                        setErro(null);
                        setEditando(pessoa);
                      }}
                    >
                      <PencilSimple size={18} aria-hidden />
                    </Button>
                  )}

                  {(podeEditarASePropia(pessoa) || pessoa.editavel) && (
                    <>
                      <Button
                        variante="fantasma"
                        tamanho="icone"
                        aria-label={`Editar ${pessoa.nome}`}
                        onClick={() => {
                          setErro(null);
                          setEditando(pessoa);
                        }}
                      >
                        <PencilSimple size={18} aria-hidden />
                      </Button>

                      {/* Excluir é só para terceiros: você não pode se apagar da lista, porque
                          seria deixar a sua Person sem correspondência de usuário e quebrar tudo. */}
                      {pessoa.editavel && (
                        <Button
                          variante="fantasma"
                          tamanho="icone"
                          aria-label={`Excluir ${pessoa.nome}`}
                          onClick={() => {
                            setErroDaExclusao(null);
                            setConfirmando(pessoa);
                          }}
                        >
                          <Trash size={18} aria-hidden />
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </Cartao>
            </li>
          ))}
        </ul>
      )}

      <Painel
        aberto={aberto}
        aoFechar={() => setAberto(false)}
        titulo="Nova pessoa"
        descricao="O e-mail é opcional, e serve para convidá-la depois."
      >
        <form id="form-pessoa" onSubmit={aoEnviar} className="flex flex-col gap-4">
          <Campo rotulo="Nome">
            {(id) => <Input id={id} name="nome" maxLength={80} required autoFocus />}
          </Campo>

          <SeletorDeCor auxilio="Deixe em branco para o sistema escolher." />
          <Campo rotulo="E-mail (opcional)">
            {(id) => <Input id={id} name="email" type="email" />}
          </Campo>
          <Campo rotulo="WhatsApp (opcional)" auxilio="Só números, com DDD.">
            {(id) => <InputDeTelefone id={id} name="telefone" />}
          </Campo>

          {erro && (
            <p role="alert" className="text-sm text-negativo">
              {erro}
            </p>
          )}

          <Button type="submit" largura="cheia" disabled={criar.isPending}>
            {criar.isPending ? 'Salvando…' : 'Salvar'}
          </Button>
        </form>
      </Painel>

      <Painel
        aberto={editando !== null}
        aoFechar={() => setEditando(null)}
        titulo={editando && soCor(editando) ? `Cor de ${editando.nome}` : 'Editar pessoa'}
        descricao="A cor aparece na fatura, no rateio e no saldo por participante."
      >
        {/* A chave remonta o formulário ao trocar de pessoa: sem ela, os campos ficariam
            com os valores de quem foi editado antes. */}
        <form key={editando?.id} onSubmit={aoEditar} className="flex flex-col gap-4">
          {editando && soCor(editando) ? (
            <SeletorDeCor atual={editando.cor ?? null} />
          ) : (
            <>
              {/* Editar próprio: nome (apelido), telefone e cor livres. Só o e-mail é travado —
              é o login, e por isso nem aparece como campo de formulário. */}
              <Campo rotulo={editando && podeEditarASePropia(editando) ? 'Apelido' : 'Nome'}>
                {(id) => (
                  <Input
                    id={id}
                    name="nome"
                    defaultValue={editando?.nome}
                    maxLength={80}
                    required
                    autoFocus
                  />
                )}
              </Campo>

              <SeletorDeCor atual={editando?.cor ?? null} />

              {editando && podeEditarASePropia(editando) ? (
                editando.email && (
                  <Campo rotulo="E-mail" auxilio="É o seu login, e não muda por aqui.">
                    {/* Tom apagado de propósito: sem ele, o e-mail em texto normal fica igual ao
                    dos campos preenchidos ao lado e a pessoa tenta clicar para editar. O
                    apagado é a mesma pista visual que um campo desabilitado dá. */}
                    {() => <p className="text-sm text-texto-suave">{editando.email}</p>}
                  </Campo>
                )
              ) : (
                <Campo rotulo="E-mail (opcional)">
                  {(id) => (
                    <Input id={id} name="email" type="email" defaultValue={editando?.email ?? ''} />
                  )}
                </Campo>
              )}

              <Campo rotulo="WhatsApp (opcional)" auxilio="Só números, com DDD.">
                {(id) => (
                  <InputDeTelefone
                    id={id}
                    name="telefone"
                    defaultValue={editando?.telefone ?? ''}
                  />
                )}
              </Campo>
            </>
          )}

          {erro && (
            <p role="alert" className="text-sm text-negativo">
              {erro}
            </p>
          )}

          <Button type="submit" largura="cheia" disabled={atualizar.isPending}>
            {atualizar.isPending ? 'Salvando…' : 'Salvar'}
          </Button>
        </form>
      </Painel>

      {/* A exclusão tem dois desfechos no servidor, e a frase precisa cobrir os dois sem
          exigir que a pessoa saiba qual vai acontecer: quem já entrou em alguma dívida é
          anonimizada, para o outro lado não perder o valor a receber; quem não entrou em
          nenhuma sai do banco por inteiro. */}
      <PainelDeConfirmacao
        aberto={confirmando !== null}
        aoFechar={() => setConfirmando(null)}
        titulo={`Excluir ${confirmando?.nome ?? 'pessoa'}`}
        descricao="Ela sai da sua lista e não volta."
        emAndamento={excluir.isPending}
        erro={erroDaExclusao}
        aoConfirmar={() => excluir.mutate(confirmando!.id)}
      >
        <p className="text-sm text-texto">
          Se {confirmando?.nome} já participa de alguma dívida, os valores continuam como estão —
          some só quem ela era: o nome vira <strong>Pessoa excluída</strong> e o e-mail e o telefone
          são apagados. Se ela não participa de nenhuma, o cadastro some por inteiro.
        </p>
      </PainelDeConfirmacao>
    </>
  );
}
