import type { MouseEvent, ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CreditCard,
  Eye,
  FileArrowUp,
  HandCoins,
  ShieldCheck,
  UsersThree,
} from '@phosphor-icons/react';
import { Degrade, MolduraPublica, Secao } from './moldura-publica';

/**
 * Página inicial pública.
 *
 * É pré-renderizada para HTML no build e não depende de JavaScript para existir: SPA em
 * Vite entrega `<div id="root"></div>` vazio, e uma landing que só aparece depois do
 * bundle tem LCP ruim e conteúdo que o buscador precisa executar JS para ver.
 *
 * Por isso ela também não usa hook nenhum — é markup puro, determinístico. O carrossel
 * desliza com CSS (`scroll-snap`); as setas só existem para quem usa mouse, e funcionam
 * quando o JavaScript chega, sem que a página dependa dele.
 */
export function Landing() {
  return (
    <MolduraPublica atual="inicio">
      <section className="relative overflow-hidden px-5 pb-6 pt-12 sm:pt-20">
        {/* Brilho de fundo com as cores da marca. Decorativo, fora da árvore de acessibilidade. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 -top-40 mx-auto h-80 max-w-3xl rounded-full bg-gradient-to-r from-[#4338ca]/25 to-[#b923cc]/25 blur-3xl"
        />

        <div className="relative mx-auto flex w-full max-w-3xl flex-col items-center gap-6 text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-borda bg-superficie px-3 py-1 text-xs font-medium text-texto-suave">
            <ShieldCheck size={14} weight="bold" aria-hidden />
            Grátis, sem anúncio e sem acesso ao seu banco
          </span>

          <h1 className="text-4xl font-bold leading-tight tracking-tight text-texto sm:text-5xl">
            Suas contas, a fatura do cartão e o <Degrade>rateio do rolê</Degrade> no mesmo lugar
          </h1>

          <p className="max-w-2xl text-base leading-relaxed text-texto-suave sm:text-lg">
            O Peculium é um caderno financeiro para quem divide a vida com alguém: a família, o
            casal, a república, os amigos. Você anota o que paga e o que recebe, importa a fatura do
            cartão, marca o que foi de outra pessoa e, no fim do mês, sabe exatamente quem paga
            quem.
          </p>

          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <a
              href="/cadastro"
              className="inline-flex min-h-12 items-center justify-center rounded-padrao bg-gradient-to-r from-[#4338ca] to-[#b923cc] px-7 text-sm font-semibold text-white shadow-lg shadow-[#4338ca]/25 transition-opacity hover:opacity-90 active:opacity-80"
            >
              Criar conta grátis
            </a>
            <a
              href="/entrar"
              className="inline-flex min-h-12 items-center justify-center rounded-padrao border border-borda bg-superficie px-7 text-sm font-medium text-texto transition-colors hover:border-texto-suave hover:bg-superficie-2"
            >
              Já tenho conta
            </a>
          </div>
        </div>
      </section>

      <Carrossel />

      <Secao>
        <div className="flex flex-col gap-2 text-center">
          <h2 className="text-2xl font-bold text-texto sm:text-3xl">
            Feito para o dinheiro dividido
          </h2>
          <p className="mx-auto max-w-2xl text-texto-suave">
            Planilha resolve a conta de uma pessoa. O Peculium resolve a de várias: o gasto que você
            fez por alguém, a conta do rolê e a casa que mais de uma pessoa sustenta.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Card
            icone={<FileArrowUp size={24} weight="duotone" />}
            titulo="Fatura importada, sem duplicar"
          >
            Importe o CSV ou OFX do banco no meio do mês e de novo no fim. O sistema reconhece o que
            já entrou e acrescenta só o que é novo.
          </Card>
          <Card
            icone={<CreditCard size={24} weight="duotone" />}
            titulo="Gasto de outra pessoa vira a receber"
          >
            Marque o lançamento que foi de alguém. A dívida com o cartão continua sua, e o valor
            entra como a receber daquela pessoa.
          </Card>
          <Card
            icone={<UsersThree size={24} weight="duotone" />}
            titulo="Rateio do rolê até o centavo"
          >
            Lance quem pagou o quê e o Peculium divide, inclusive os centavos que não fecham. No fim
            do mês ele compensa tudo.
          </Card>
          <Card
            icone={<HandCoins size={24} weight="duotone" />}
            titulo="Quem deve a quem, num olhar"
          >
            A pagar, a receber e o saldo final de cada pessoa, no mês. Dinheiro, permuta, vale
            alimentação e cartão, cada um no seu lugar.
          </Card>
          <Card icone={<Eye size={24} weight="duotone" />} titulo="Você decide quem vê">
            Compartilhe só o que deve, só o que tem a receber, ou tudo. O acesso é seu para dar e
            para tirar a qualquer momento.
          </Card>
          <Card icone={<ShieldCheck size={24} weight="duotone" />} titulo="Seu banco fica de fora">
            Nada de senha do banco nem número do cartão: só os quatro últimos dígitos. Seus dados
            ficam com você, e dá para exportar ou apagar tudo.
          </Card>
        </div>
      </Secao>

      <Secao className="bg-superficie-2/50">
        <h2 className="text-center text-2xl font-bold text-texto sm:text-3xl">Como funciona</h2>
        <ol className="flex flex-col gap-4 sm:flex-row">
          <Passo numero={1} titulo="Crie a conta">
            Nome, e-mail e senha. Confirme o e-mail e pronto, sem cartão de crédito.
          </Passo>
          <Passo numero={2} titulo="Anote e importe">
            Lance as contas do mês, importe a fatura e cadastre quem divide com você.
          </Passo>
          <Passo numero={3} titulo="Feche o mês">
            Veja o saldo de cada pessoa e acerte só a diferença, sem planilha.
          </Passo>
        </ol>
      </Secao>

      <Secao>
        <div className="flex flex-col items-center gap-5 rounded-2xl bg-gradient-to-r from-[#4338ca] to-[#b923cc] px-6 py-12 text-center text-white">
          <h2 className="text-2xl font-bold sm:text-3xl">Comece o próximo mês organizado</h2>
          <p className="max-w-xl text-white/85">
            Leva um minuto para criar a conta. Se não gostar, exporte seus dados e apague tudo com
            dois toques.
          </p>
          <a
            href="/cadastro"
            className="inline-flex min-h-12 items-center justify-center rounded-padrao bg-white px-7 text-sm font-semibold text-[#4338ca] transition-opacity hover:opacity-90"
          >
            Criar conta grátis
          </a>
        </div>
      </Secao>
    </MolduraPublica>
  );
}

const TELAS = [
  {
    imagem: '/vitrine/role.jpg',
    titulo: 'Rateio do rolê',
    texto: 'Cada despesa dividida entre quem foi, com os centavos distribuídos sem sobrar.',
  },
  {
    imagem: '/vitrine/participantes.jpg',
    titulo: 'Quem deve a quem',
    texto: 'O saldo de cada pessoa no mês, já descontado o que você também deve a ela.',
  },
  {
    imagem: '/vitrine/a-receber.jpg',
    titulo: 'Contas a receber',
    texto: 'O que entra no mês, de quem e quando, com a baixa a um toque.',
  },
];

/** Rola o trilho do carrossel uma tela para o lado. */
function rolar(evento: MouseEvent<HTMLButtonElement>, sentido: 1 | -1) {
  const trilho = evento.currentTarget
    .closest('[data-carrossel]')
    ?.querySelector<HTMLElement>('[data-trilho]');
  const tela = trilho?.querySelector<HTMLElement>('li');

  if (trilho && tela)
    trilho.scrollBy({ left: sentido * (tela.offsetWidth + 24), behavior: 'smooth' });
}

function Carrossel() {
  return (
    <section aria-labelledby="titulo-das-telas" className="py-10" data-carrossel>
      <div className="mx-auto flex w-full max-w-5xl items-end justify-between gap-4 px-5">
        <div className="flex flex-col gap-1">
          <h2 id="titulo-das-telas" className="text-2xl font-bold text-texto">
            Veja por dentro
          </h2>
          <p className="text-sm text-texto-suave">
            Telas reais do Peculium no celular.{' '}
            <span className="sm:hidden">Arraste para o lado.</span>
          </p>
        </div>

        <div className="hidden gap-2 sm:flex">
          <BotaoDeSeta rotulo="Tela anterior" onClick={(evento) => rolar(evento, -1)}>
            <ArrowLeft size={18} weight="bold" aria-hidden />
          </BotaoDeSeta>
          <BotaoDeSeta rotulo="Próxima tela" onClick={(evento) => rolar(evento, 1)}>
            <ArrowRight size={18} weight="bold" aria-hidden />
          </BotaoDeSeta>
        </div>
      </div>

      <ul
        data-trilho
        className="mx-auto mt-6 flex max-w-5xl snap-x snap-mandatory gap-6 overflow-x-auto scroll-smooth px-5 pb-4 [scrollbar-width:thin]"
      >
        {TELAS.map((tela) => (
          <li
            key={tela.imagem}
            className="flex w-[78%] shrink-0 snap-center flex-col gap-4 sm:w-[calc((100%-3rem)/2.4)] lg:w-[calc((100%-3rem)/3)]"
          >
            <div className="overflow-hidden rounded-[2rem] border-8 border-texto/90 bg-texto/90 shadow-xl">
              <img
                src={tela.imagem}
                alt={`Tela do Peculium: ${tela.titulo.toLowerCase()}`}
                width={780}
                height={1560}
                loading="lazy"
                className="block h-auto w-full rounded-[1.4rem]"
              />
            </div>
            <div className="flex flex-col gap-1 px-1">
              <h3 className="font-semibold text-texto">{tela.titulo}</h3>
              <p className="text-sm text-texto-suave">{tela.texto}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function BotaoDeSeta({
  rotulo,
  onClick,
  children,
}: {
  rotulo: string;
  onClick: (evento: MouseEvent<HTMLButtonElement>) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={rotulo}
      onClick={onClick}
      className="inline-flex size-11 items-center justify-center rounded-full border border-borda bg-superficie text-texto transition-colors hover:bg-superficie-2"
    >
      {children}
    </button>
  );
}

function Card({
  icone,
  titulo,
  children,
}: {
  icone: ReactNode;
  titulo: string;
  children: ReactNode;
}) {
  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-borda bg-superficie p-6 transition-shadow hover:shadow-lg">
      <span
        aria-hidden
        className="inline-flex size-11 items-center justify-center rounded-xl bg-destaque-suave text-destaque"
      >
        {icone}
      </span>
      <h3 className="text-base font-semibold text-texto">{titulo}</h3>
      <p className="text-sm leading-relaxed text-texto-suave">{children}</p>
    </article>
  );
}

function Passo({
  numero,
  titulo,
  children,
}: {
  numero: number;
  titulo: string;
  children: ReactNode;
}) {
  return (
    <li className="flex flex-1 flex-col gap-2 rounded-2xl border border-borda bg-superficie p-6">
      <span className="inline-flex size-9 items-center justify-center rounded-full bg-gradient-to-r from-[#4338ca] to-[#b923cc] text-sm font-bold text-white">
        {numero}
      </span>
      <h3 className="font-semibold text-texto">{titulo}</h3>
      <p className="text-sm text-texto-suave">{children}</p>
    </li>
  );
}
