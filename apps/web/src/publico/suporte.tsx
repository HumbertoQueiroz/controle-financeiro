import type { ReactNode } from 'react';
import { CaretDown, EnvelopeSimple } from '@phosphor-icons/react';
import { Degrade, MolduraPublica, Secao } from './moldura-publica';
import { EMAIL_DE_SUPORTE, linkDeSuporte } from './contato';

/**
 * Suporte: o e-mail e as dúvidas mais comuns.
 *
 * As perguntas abrem com `<details>`, que é do próprio HTML: funciona na página
 * pré-renderizada sem JavaScript e o leitor de tela já anuncia aberto e fechado.
 */
export function Suporte() {
  return (
    <MolduraPublica atual="suporte">
      <Secao className="pt-14 sm:pt-20">
        <div className="mx-auto flex max-w-3xl flex-col gap-4 text-center">
          <h1 className="text-4xl font-bold tracking-tight text-texto sm:text-5xl">
            Como podemos <Degrade>ajudar?</Degrade>
          </h1>
          <p className="text-base text-texto-suave sm:text-lg">
            Dúvida, problema ou sugestão: escreva para o suporte. Antes, dê uma olhada nas perguntas
            frequentes abaixo, que talvez já tenham a resposta.
          </p>
        </div>

        <div className="mx-auto flex w-full max-w-3xl flex-col items-center gap-5 rounded-2xl bg-gradient-to-r from-[#4338ca] to-[#b923cc] p-6 text-center text-white sm:p-10">
          <EnvelopeSimple size={40} weight="duotone" aria-hidden />
          <div className="flex flex-col gap-1">
            <h2 className="text-xl font-bold">Fale com a gente por e-mail</h2>
            <p className="break-all text-white/90">{EMAIL_DE_SUPORTE}</p>
          </div>
          <a
            href={linkDeSuporte()}
            className="inline-flex min-h-12 items-center justify-center rounded-padrao bg-white px-7 text-sm font-semibold text-[#4338ca] transition-opacity hover:opacity-90"
          >
            Escrever e-mail
          </a>
          <p className="max-w-md text-sm text-white/85">
            Conte o que aconteceu, em qual tela e, se puder, mande um print. Nunca peça nem envie
            sua senha: o suporte não precisa dela.
          </p>
        </div>
      </Secao>

      <Secao className="pt-0 sm:pt-0">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
          <h2 className="text-2xl font-bold text-texto">Perguntas frequentes</h2>

          <Pergunta titulo="O e-mail de confirmação não chegou. E agora?">
            Confira o spam e a aba de promoções: o remetente é Peculium. Se não estiver lá, tente
            entrar com seu e-mail e senha; a tela oferece <strong>Reenviar o link</strong>. Só o
            link mais novo vale, e ele dura 24 horas.
          </Pergunta>
          <Pergunta titulo="Esqueci minha senha.">
            Na tela de entrar, toque em <a href="/esqueci-senha">Esqueci minha senha</a> e informe o
            e-mail da conta. O link para criar uma senha nova vale por 1 hora.
          </Pergunta>
          <Pergunta titulo="O login diz para esperar alguns minutos.">
            Depois de muitas tentativas erradas, a conta trava por 15 minutos, mesmo com a senha
            certa. É uma proteção contra quem tenta adivinhar senhas. Espere o tempo indicado ou
            redefina a senha.
          </Pergunta>
          <Pergunta titulo="O Peculium acessa minha conta do banco?">
            Não. O Peculium não pede a senha do banco, não movimenta dinheiro e não guarda o número
            do cartão, só os quatro últimos dígitos. A fatura entra porque você importa o arquivo
            que o próprio banco fornece.
          </Pergunta>
          <Pergunta titulo="Importei a mesma fatura duas vezes. Vai duplicar?">
            Não. Pode importar a fatura no meio do mês e de novo no fim: o que já entrou é
            reconhecido e só o que é novo é acrescentado.
          </Pergunta>
          <Pergunta titulo="Quanto custa?">Nada. O Peculium é gratuito e não tem anúncio.</Pergunta>
          <Pergunta titulo="Como exporto ou apago meus dados?">
            Dentro do app, em <strong>Mais → Minha conta</strong>, você baixa um arquivo com todos
            os seus dados ou exclui a conta. Detalhes na{' '}
            <a href="/privacidade">Política de Privacidade</a>.
          </Pergunta>
        </div>
      </Secao>
    </MolduraPublica>
  );
}

function Pergunta({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <details className="group rounded-2xl border border-borda bg-superficie">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-5 py-3 font-medium text-texto [&::-webkit-details-marker]:hidden">
        {titulo}
        <CaretDown
          size={18}
          aria-hidden
          className="shrink-0 text-texto-suave transition-transform group-open:rotate-180"
        />
      </summary>
      <p className="px-5 pb-5 text-sm leading-relaxed text-texto-suave [&_a]:font-medium [&_a]:text-destaque [&_a]:underline">
        {children}
      </p>
    </details>
  );
}
