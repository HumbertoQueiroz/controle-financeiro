import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  aceitarConviteSchema,
  DESCRICAO_DO_PAPEL,
  ROTULO_DO_PAPEL,
  type ConviteDeEspacoPublico,
  type UsuarioAutenticado,
} from '@controle/shared';
import { api, definirEspacoAtivo } from '@/lib/api';
import {
  erroDaFalha,
  erroDoCampo,
  erroGeral,
  recusaDoSchema,
  useEnvioUnico,
  type ErroDeFormulario,
} from '@/lib/erros';
import { useAutenticacao } from '@/auth/auth-context';
import { AceiteDeTermos } from '@/components/aceite-de-termos';
import { Button } from '@/components/ui/button';
import { Campo, Input } from '@/components/ui/campo';
import { ParDeSenhas } from '@/components/ui/par-de-senhas';
import { Cartao } from '@/components/ui/cartao';
import { Carregando, Erro } from '@/components/ui/estados';

/**
 * Página pública do convite para entrar numa família (espaço).
 *
 * Três caminhos, conforme quem abre o link:
 * - **sem conta**: cria a conta aqui e já entra na casa;
 * - **com conta e logado**: um botão, e entra;
 * - **com conta e deslogado**: vai entrar primeiro e volta para cá.
 *
 * Quem já tem conta não aceita digitando a senha aqui, como no convite de relatório: entrar
 * numa casa dá acesso a lançar em nome dela, e isso pede a sessão de verdade.
 */
export function ConviteFamilia() {
  const { token = '' } = useParams();
  const navegar = useNavigate();
  const clienteDeQuery = useQueryClient();
  const { usuario } = useAutenticacao();
  const [erro, setErro] = useState<ErroDeFormulario | null>(null);
  const enviarUmaVez = useEnvioUnico();

  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);

    return () => {
      document.head.removeChild(meta);
    };
  }, []);

  const convite = useQuery({
    queryKey: ['convite-familia', token],
    queryFn: () => api.get<ConviteDeEspacoPublico>(`/convite-familia/${token}`),
    retry: false,
  });

  // Navegar só depois que o contexto de autenticação **enxergar** a sessão. Quem acabou de
  // criar a conta abriu esta página deslogado: a `['sessao']` guardava `null`, e navegar no
  // mesmo instante do aceite fazia a rota protegida ler esse `null` e mandar para /entrar
  // uma pessoa que já tinha conta e cookie (INI-002, rodada 4). O React Query avisa a
  // mudança da sessão numa tarefa seguinte; o efeito abaixo espera por ela.
  const [entrou, setEntrou] = useState(false);

  useEffect(() => {
    if (entrou && usuario) navegar('/app/familia', { replace: true });
  }, [entrou, usuario, navegar]);

  const aoEntrar = (logado: UsuarioAutenticado | null) => {
    // A casa nova é onde a pessoa quer cair: a API já a fez padrão, e a escolha guardada
    // nesta aba não pode apontar para outra.
    definirEspacoAtivo(null);
    // Sai tudo do cache, menos a sessão, que é atualizada no lugar. O `clear()` tirava a
    // consulta de baixo do `useQuery` da sessão, que não ficava sabendo do dado novo.
    clienteDeQuery.removeQueries({ predicate: (consulta) => consulta.queryKey[0] !== 'sessao' });
    if (logado) clienteDeQuery.setQueryData(['sessao'], logado);
    setEntrou(true);
  };

  const criarConta = useMutation({
    mutationFn: (dados: Record<string, unknown>) =>
      api.post<UsuarioAutenticado>(`/convite-familia/${token}/aceitar`, dados),
    onSuccess: (criado) => aoEntrar(criado),
    onError: (falha) => setErro(erroDaFalha(falha)),
  });

  const entrarLogado = useMutation({
    mutationFn: () => api.post(`/convite-familia/${token}/entrar`),
    onSuccess: () => aoEntrar(usuario),
    onError: (falha) => setErro(erroDaFalha(falha)),
  });

  const aoEnviar = (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    const dados = new FormData(evento.currentTarget);
    const nome = String(dados.get('nome') ?? '');
    // O navegador aceita um nome só de espaços; a API, que apara, não. Conferir aqui põe o
    // aviso junto do campo em vez de devolver o formulário com um erro lá em cima.
    const recusa = recusaDoSchema(aceitarConviteSchema.shape.nome, nome);

    if (recusa) {
      setErro({ mensagem: recusa, campo: 'nome' });

      return;
    }

    setErro(null);
    enviarUmaVez(() =>
      criarConta.mutateAsync({
        nome,
        senha: String(dados.get('senha')),
        aceitaTermos: dados.get('aceitaTermos') === 'on',
        aceitaPrivacidade: dados.get('aceitaPrivacidade') === 'on',
      }),
    );
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-fundo p-4">
      <div className="flex w-full max-w-sm flex-col gap-6">
        {convite.isLoading && <Carregando linhas={2} />}

        {convite.isError && (
          <Erro mensagem="Este convite é inválido ou já expirou. Peça um link novo a quem convidou você." />
        )}

        {convite.data && (
          <>
            <div className="flex flex-col gap-2 text-center">
              <h1 className="text-xl font-semibold text-texto wrap-anywhere">
                {convite.data.convidadoPor} convidou você para {convite.data.espaco}
              </h1>
              {/* O papel aparece antes do aceite: entrar sem saber o que se poderá fazer não
                  é aceitar nada. */}
              <p className="text-sm text-texto-suave">
                Você entra como <strong>{ROTULO_DO_PAPEL[convite.data.papel].toLowerCase()}</strong>
                : {DESCRICAO_DO_PAPEL[convite.data.papel].toLowerCase()}
              </p>
              <p className="text-xs text-texto-suave">
                Cada pessoa vê o que lançou e aquilo de que participa. Ninguém vê os seus
                lançamentos sem você liberar.
              </p>
            </div>

            {usuario ? (
              <Cartao className="flex flex-col gap-4 p-5">
                <p className="text-sm text-texto">
                  Você está logado como <strong>{usuario.email}</strong>.
                </p>
                {usuario.email !== convite.data.email && (
                  <p className="text-sm text-negativo">
                    Este convite foi enviado para {convite.data.email}. Entre com essa conta para
                    aceitar.
                  </p>
                )}
                {erro && (
                  <p role="alert" className="text-sm text-negativo">
                    {erro.mensagem}
                  </p>
                )}
                <Button
                  largura="cheia"
                  disabled={entrarLogado.isPending || usuario.email !== convite.data.email}
                  onClick={() => enviarUmaVez(() => entrarLogado.mutateAsync())}
                >
                  {entrarLogado.isPending ? 'Entrando…' : 'Entrar na família'}
                </Button>
              </Cartao>
            ) : convite.data.jaTemConta ? (
              <Cartao className="flex flex-col gap-4 p-5">
                <p className="text-sm text-texto">
                  Já existe uma conta para <strong>{convite.data.email}</strong>. Entre nela para
                  aceitar o convite.
                </p>
                <Link
                  to="/entrar"
                  state={{ destino: `/convite-familia/${token}` }}
                  className="inline-flex min-h-11 items-center justify-center rounded-padrao bg-destaque px-4 text-sm font-medium text-destaque-texto transition-opacity hover:opacity-90"
                >
                  Entrar na minha conta
                </Link>
              </Cartao>
            ) : (
              <Cartao className="p-5">
                <form onSubmit={aoEnviar} className="flex flex-col gap-4">
                  <Campo rotulo="E-mail" auxilio="Definido pelo convite e não pode ser alterado.">
                    {(id) => <Input id={id} value={convite.data.email} readOnly disabled />}
                  </Campo>

                  <Campo rotulo="Seu nome" erro={erroDoCampo(erro, 'nome')}>
                    {(id) => (
                      <Input
                        id={id}
                        name="nome"
                        autoComplete="name"
                        required
                        minLength={2}
                        maxLength={80}
                        autoFocus
                        aria-invalid={erroDoCampo(erro, 'nome') ? true : undefined}
                        onInput={() => {
                          if (erro?.campo === 'nome') setErro(null);
                        }}
                      />
                    )}
                  </Campo>

                  <ParDeSenhas rotulo="Senha" />

                  <AceiteDeTermos />

                  {erroGeral(erro, 'nome') && (
                    <p role="alert" className="text-sm text-negativo">
                      {erroGeral(erro, 'nome')}
                    </p>
                  )}

                  <Button type="submit" largura="cheia" disabled={criarConta.isPending}>
                    {criarConta.isPending ? 'Criando conta…' : 'Criar conta e entrar'}
                  </Button>
                </form>
              </Cartao>
            )}
          </>
        )}
      </div>
    </main>
  );
}
