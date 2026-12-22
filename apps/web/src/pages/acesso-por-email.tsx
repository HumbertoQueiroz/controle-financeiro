import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { UsuarioAutenticado } from '@controle/shared';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Campo, Input } from '@/components/ui/campo';
import { Cartao } from '@/components/ui/cartao';
import { Marca } from '@/components/ui/marca';
import { ParDeSenhas } from '@/components/ui/par-de-senhas';

/**
 * Telas que chegam ou partem de um e-mail: pedir o link de senha, criar a senha nova pelo
 * link e confirmar a conta pelo link. Mesmo molde da tela de entrar, para a pessoa que veio
 * do e-mail reconhecer onde está.
 */
function TelaDeAcesso({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-fundo p-4">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex flex-col items-center gap-2 text-center">
          <Marca tamanho={32} className="text-lg" />
          <h1 className="text-xl font-semibold text-texto">{titulo}</h1>
        </div>
        {children}
        <p className="text-center text-sm text-texto-suave">
          <Link
            to="/entrar"
            className="inline-flex min-h-11 items-center font-medium text-destaque underline transition-opacity hover:opacity-80"
          >
            Voltar para entrar
          </Link>
        </p>
      </div>
    </main>
  );
}

function mensagemDe(falha: unknown, padrao: string) {
  return falha instanceof Error ? falha.message : padrao;
}

/**
 * Aviso de "olhe sua caixa de entrada", com reenvio. Usado depois do cadastro e quando o
 * login recusa uma conta sem confirmação.
 */
export function AvisoDeConfirmacao({ email }: { email: string }) {
  const [estado, setEstado] = useState<'parado' | 'enviando' | 'enviado' | 'erro'>('parado');
  const [erro, setErro] = useState<string | null>(null);

  const reenviar = async () => {
    setEstado('enviando');
    setErro(null);
    try {
      await api.post('/auth/reenviar-confirmacao', { email });
      setEstado('enviado');
    } catch (falha) {
      setErro(mensagemDe(falha, 'Não foi possível reenviar agora'));
      setEstado('erro');
    }
  };

  return (
    <div className="flex flex-col gap-3 text-sm text-texto">
      <p>
        Enviamos um link de confirmação para <strong className="break-all">{email}</strong>. Abra o
        e-mail e toque no botão para começar a usar. O link vale por 24 horas.
      </p>
      <p className="text-texto-suave">
        Não chegou? Confira o spam e as promoções. O remetente é Peculium.
      </p>
      {estado === 'enviado' ? (
        <p role="status" className="font-medium text-positivo">
          ✓ Link reenviado. Só o mais novo vale.
        </p>
      ) : (
        <Button
          type="button"
          variante="secundaria"
          largura="cheia"
          onClick={reenviar}
          disabled={estado === 'enviando'}
        >
          {estado === 'enviando' ? 'Reenviando…' : 'Reenviar o link'}
        </Button>
      )}
      {erro && (
        <p role="alert" className="text-negativo">
          {erro}
        </p>
      )}
    </div>
  );
}

export function EsqueciSenha() {
  const [enviadoPara, setEnviadoPara] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const aoEnviar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    setErro(null);
    setEnviando(true);
    const email = String(new FormData(evento.currentTarget).get('email')).trim();

    try {
      await api.post('/auth/esqueci-senha', { email });
      setEnviadoPara(email);
    } catch (falha) {
      setErro(mensagemDe(falha, 'Não foi possível enviar agora'));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <TelaDeAcesso titulo="Esqueci minha senha">
      <Cartao className="p-5">
        {enviadoPara ? (
          // A mesma frase para todo endereço: a tela não pode dizer se há conta com ele.
          <div role="status" className="flex flex-col gap-3 text-sm text-texto">
            <p>
              Se houver uma conta com <strong className="break-all">{enviadoPara}</strong>, o link
              para criar uma senha nova chega em instantes. Ele vale por 1 hora.
            </p>
            <p className="text-texto-suave">Não chegou? Confira o spam e as promoções.</p>
          </div>
        ) : (
          <form onSubmit={aoEnviar} className="flex flex-col gap-4">
            <p className="text-sm text-texto-suave">
              Informe o e-mail da sua conta. Mandamos um link para você criar uma senha nova.
            </p>
            <Campo rotulo="E-mail">
              {(id) => (
                <Input
                  id={id}
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  required
                  autoFocus
                />
              )}
            </Campo>
            {erro && (
              <p role="alert" className="text-sm text-negativo">
                {erro}
              </p>
            )}
            <Button type="submit" largura="cheia" disabled={enviando}>
              {enviando ? 'Enviando…' : 'Enviar link'}
            </Button>
          </form>
        )}
      </Cartao>
    </TelaDeAcesso>
  );
}

export function RedefinirSenha() {
  const { token = '' } = useParams();
  const navegar = useNavigate();
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [pronto, setPronto] = useState(false);

  const aoEnviar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    setErro(null);
    setEnviando(true);
    const novaSenha = String(new FormData(evento.currentTarget).get('senha'));

    try {
      await api.post('/auth/redefinir-senha', { token, novaSenha });
      setPronto(true);
    } catch (falha) {
      setErro(mensagemDe(falha, 'Não foi possível trocar a senha'));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <TelaDeAcesso titulo="Criar nova senha">
      <Cartao className="p-5">
        {pronto ? (
          <div role="status" className="flex flex-col gap-4 text-sm text-texto">
            <p className="font-medium text-positivo">✓ Senha trocada.</p>
            <Button type="button" largura="cheia" onClick={() => navegar('/entrar')}>
              Entrar com a senha nova
            </Button>
          </div>
        ) : (
          <form onSubmit={aoEnviar} className="flex flex-col gap-4">
            <ParDeSenhas rotulo="Nova senha" autoFocus />
            {erro && (
              <div role="alert" className="flex flex-col gap-1 text-sm text-negativo">
                <p>{erro}</p>
                <Link to="/esqueci-senha" className="font-medium underline">
                  Pedir um link novo
                </Link>
              </div>
            )}
            <Button type="submit" largura="cheia" disabled={enviando}>
              {enviando ? 'Salvando…' : 'Salvar nova senha'}
            </Button>
          </form>
        )}
      </Cartao>
    </TelaDeAcesso>
  );
}

export function ConfirmarEmail() {
  const { token = '' } = useParams();
  const navegar = useNavigate();
  const clienteDeQuery = useQueryClient();
  const [erro, setErro] = useState<string | null>(null);
  // O StrictMode monta duas vezes em desenvolvimento; o link é de uso único, e a segunda
  // chamada recusaria o que a primeira acabou de aceitar.
  const jaEnviou = useRef(false);

  useEffect(() => {
    if (jaEnviou.current) return;
    jaEnviou.current = true;

    api
      .post<UsuarioAutenticado>('/auth/confirmar-email', { token })
      .then((usuario) => {
        clienteDeQuery.setQueryData(['sessao'], usuario);
        navegar('/app', { replace: true });
      })
      .catch((falha: unknown) => setErro(mensagemDe(falha, 'Não foi possível confirmar')));
  }, [token, navegar, clienteDeQuery]);

  return (
    <TelaDeAcesso titulo="Confirmar e-mail">
      <Cartao className="p-5">
        {erro ? (
          <div role="alert" className="flex flex-col gap-2 text-sm">
            <p className="text-negativo">{erro}</p>
            <p className="text-texto-suave">
              Se você já confirmou, é só entrar. Se não, entre com e-mail e senha e peça um link
              novo.
            </p>
          </div>
        ) : (
          <p role="status" className="text-sm text-texto-suave">
            Confirmando…
          </p>
        )}
      </Cartao>
    </TelaDeAcesso>
  );
}
