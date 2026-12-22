import type { ReactNode } from 'react';
import { Feather, LockKey, UsersThree } from '@phosphor-icons/react';
import { Degrade, MolduraPublica, Secao } from './moldura-publica';
import { linkDeSuporte } from './contato';

/** "Quem somos". Pré-renderizada, como a página inicial: markup puro, sem hook. */
export function QuemSomos() {
  return (
    <MolduraPublica atual="quem-somos">
      <Secao className="pt-14 sm:pt-20">
        <div className="mx-auto flex max-w-3xl flex-col gap-5 text-center">
          <h1 className="text-4xl font-bold tracking-tight text-texto sm:text-5xl">
            O nome vem do <Degrade>pecúlio</Degrade>
          </h1>
          <p className="text-base leading-relaxed text-texto-suave sm:text-lg">
            No direito romano, <em>peculium</em> era o pequeno patrimônio que alguém administrava
            por conta própria dentro da casa da família. É a ideia do Peculium: cada um cuida do que
            é seu, mesmo quando a vida financeira é dividida com outras pessoas.
          </p>
        </div>
      </Secao>

      <Secao className="pt-0 sm:pt-0">
        <div className="mx-auto flex max-w-3xl flex-col gap-4 text-base leading-relaxed text-texto">
          <h2 className="text-2xl font-bold">Por que existe</h2>
          <p className="text-texto-suave">
            Quem divide a casa, o carro ou o rolê com alguém conhece a cena: a fatura chega com
            gastos de três pessoas, alguém pagou o churrasco, outro adiantou o mercado, e no fim do
            mês ninguém sabe ao certo quem deve quanto. A planilha resolve a conta de uma pessoa só,
            e o aplicativo do banco não sabe que aquela compra foi da sua irmã.
          </p>
          <p className="text-texto-suave">
            O Peculium nasceu para isso: anotar o que é de cada um, importar a fatura sem retrabalho
            e fechar o mês com o saldo de cada pessoa, compensado. Sem movimentar dinheiro e sem
            pedir a senha do seu banco.
          </p>
        </div>
      </Secao>

      <Secao className="bg-superficie-2/50">
        <h2 className="text-center text-2xl font-bold text-texto">No que a gente acredita</h2>
        <div className="flex flex-col gap-4 sm:flex-row">
          <Valor icone={<Feather size={24} weight="duotone" />} titulo="Simples de usar">
            Feito primeiro para o celular. Se uma tela precisa de manual para ser entendida, a tela
            está errada.
          </Valor>
          <Valor icone={<LockKey size={24} weight="duotone" />} titulo="Privacidade de verdade">
            Só o que é preciso para funcionar. Você exporta seus dados quando quiser e pode apagar a
            conta sozinho.
          </Valor>
          <Valor icone={<UsersThree size={24} weight="duotone" />} titulo="Feito para dividir">
            Família, casal, república ou amigos: cada pessoa vê só o que você decidiu compartilhar.
          </Valor>
        </div>
      </Secao>

      <Secao>
        <div className="mx-auto flex max-w-3xl flex-col gap-4 rounded-2xl border border-borda bg-superficie p-6 sm:p-8">
          <h2 className="text-2xl font-bold text-texto">Quem faz</h2>
          <p className="leading-relaxed text-texto-suave">
            O Peculium é um projeto independente, criado e mantido por{' '}
            <a
              href="https://devhumbertoqueiroz.com.br"
              className="font-medium text-destaque underline"
              rel="noopener"
            >
              Humberto Queiroz
            </a>
            , desenvolvedor de software. Cada sugestão e cada relato de problema é lido por quem
            escreve o código.
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <a
              href="/suporte"
              className="inline-flex min-h-11 items-center justify-center rounded-padrao bg-destaque px-5 text-sm font-medium text-destaque-texto transition-opacity hover:opacity-90"
            >
              Falar com o suporte
            </a>
            <a
              href={linkDeSuporte('Sugestão')}
              className="inline-flex min-h-11 items-center justify-center rounded-padrao border border-borda px-5 text-sm font-medium text-texto transition-colors hover:bg-superficie-2"
            >
              Mandar uma sugestão
            </a>
          </div>
        </div>
      </Secao>
    </MolduraPublica>
  );
}

function Valor({
  icone,
  titulo,
  children,
}: {
  icone: ReactNode;
  titulo: string;
  children: ReactNode;
}) {
  return (
    <article className="flex flex-1 flex-col gap-3 rounded-2xl border border-borda bg-superficie p-6">
      <span
        aria-hidden
        className="inline-flex size-11 items-center justify-center rounded-xl bg-destaque-suave text-destaque"
      >
        {icone}
      </span>
      <h3 className="font-semibold text-texto">{titulo}</h3>
      <p className="text-sm leading-relaxed text-texto-suave">{children}</p>
    </article>
  );
}
