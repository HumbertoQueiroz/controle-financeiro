import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAutenticacao } from '@/auth/auth-context';
import { ApiError } from '@/lib/api';
import { AvisoDeConfirmacao } from './acesso-por-email';
import { Button } from '@/components/ui/button';
import { Campo, Input } from '@/components/ui/campo';
import { Cartao } from '@/components/ui/cartao';
import { Marca } from '@/components/ui/marca';

export function Entrar() {
  const { usuario, entrar } = useAutenticacao();
  const navegar = useNavigate();
  const local = useLocation();
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  /** E-mail da conta que ainda não confirmou: troca a mensagem de erro pelo reenvio. */
  const [semConfirmacao, setSemConfirmacao] = useState<string | null>(null);

  if (usuario) {
    return <Navigate to="/app" replace />;
  }

  const aoEnviar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    setErro(null);
    setSemConfirmacao(null);
    setEnviando(true);

    const dados = new FormData(evento.currentTarget);

    try {
      await entrar(String(dados.get('email')), String(dados.get('senha')));
      const destino = (local.state as { destino?: string } | null)?.destino;
      navegar(destino ?? '/app', { replace: true });
    } catch (falha) {
      if (falha instanceof ApiError && falha.corpo.codigo === 'EMAIL_NAO_CONFIRMADO') {
        setSemConfirmacao(String(dados.get('email')).trim());
        return;
      }
      setErro(falha instanceof Error ? falha.message : 'Não foi possível entrar');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-fundo p-4">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex flex-col gap-1 text-center">
          <h1 className="flex justify-center">
            <Marca tamanho={40} className="text-xl" />
          </h1>
          <p className="text-sm text-texto-suave">Entre para ver suas contas</p>
        </div>

        <Cartao className="p-5">
          <form onSubmit={aoEnviar} className="flex flex-col gap-4">
            <Campo rotulo="E-mail">
              {(id) => (
                <Input
                  id={id}
                  name="email"
                  type="email"
                  autoComplete="email"
                  // inputMode e autoComplete corretos poupam digitação no celular, que é
                  // onde a maioria dos logins acontece.
                  inputMode="email"
                  required
                  autoFocus
                />
              )}
            </Campo>

            <Campo rotulo="Senha">
              {(id) => (
                <Input
                  id={id}
                  name="senha"
                  type="password"
                  autoComplete="current-password"
                  required
                />
              )}
            </Campo>

            {erro && (
              <p role="alert" className="text-sm text-negativo">
                {erro}
              </p>
            )}

            {semConfirmacao && (
              <div role="alert" className="flex flex-col gap-3 rounded-lg bg-superficie-2 p-3">
                <p className="text-sm font-medium text-texto">Falta confirmar seu e-mail.</p>
                <AvisoDeConfirmacao email={semConfirmacao} />
              </div>
            )}

            <Button type="submit" largura="cheia" disabled={enviando}>
              {enviando ? 'Entrando…' : 'Entrar'}
            </Button>
            <Link
              to="/esqueci-senha"
              className="inline-flex min-h-11 items-center justify-center text-sm font-medium text-destaque underline transition-opacity hover:opacity-80"
            >
              Esqueci minha senha
            </Link>
          </form>
        </Cartao>

        <p className="text-center text-sm text-texto-suave">
          Não tem conta?{' '}
          <Link
            to="/cadastro"
            className="font-medium text-destaque underline transition-opacity hover:opacity-80"
          >
            Cadastre-se
          </Link>
        </p>
      </div>
    </main>
  );
}
