import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { CadastroPendente } from '@controle/shared';
import { api } from '@/lib/api';
import { AceiteDeTermos } from '@/components/aceite-de-termos';
import { Button } from '@/components/ui/button';
import { Campo, Input } from '@/components/ui/campo';
import { ParDeSenhas } from '@/components/ui/par-de-senhas';
import { Cartao } from '@/components/ui/cartao';
import { AvisoDeConfirmacao } from './acesso-por-email';

export function Cadastro() {
  // A conta só entra depois de abrir o link do e-mail: o cadastro termina num aviso.
  const [pendente, setPendente] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const aoEnviar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    setErro(null);
    setEnviando(true);

    const dados = new FormData(evento.currentTarget);

    try {
      const resposta = await api.post<CadastroPendente>('/auth/cadastro', {
        nome: String(dados.get('nome')),
        email: String(dados.get('email')),
        senha: String(dados.get('senha')),
        aceitaTermos: dados.get('aceitaTermos') === 'on',
        aceitaPrivacidade: dados.get('aceitaPrivacidade') === 'on',
      });

      setPendente(resposta.email);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível criar a conta');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-fundo p-4">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <h1 className="text-center text-xl font-semibold text-texto">
          {pendente ? 'Confirme seu e-mail' : 'Criar conta'}
        </h1>

        <Cartao className="p-5">
          {pendente ? (
            <AvisoDeConfirmacao email={pendente} />
          ) : (
            <form onSubmit={aoEnviar} className="flex flex-col gap-4">
              <Campo rotulo="Nome">
                {(id) => (
                  <Input
                    id={id}
                    name="nome"
                    autoComplete="name"
                    maxLength={80}
                    required
                    autoFocus
                  />
                )}
              </Campo>

              <Campo rotulo="E-mail">
                {(id) => <Input id={id} name="email" type="email" autoComplete="email" required />}
              </Campo>

              <ParDeSenhas />

              <AceiteDeTermos />

              {erro && (
                <p role="alert" className="text-sm text-negativo">
                  {erro}
                </p>
              )}

              <Button type="submit" largura="cheia" disabled={enviando}>
                {enviando ? 'Criando…' : 'Criar conta'}
              </Button>
            </form>
          )}
        </Cartao>

        <p className="text-center text-sm text-texto-suave">
          Já tem conta?{' '}
          <Link
            to="/entrar"
            className="font-medium text-destaque underline transition-opacity hover:opacity-80"
          >
            Entrar
          </Link>
        </p>
      </div>
    </main>
  );
}
