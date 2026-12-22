import type { MouseEvent, ReactNode } from 'react';
import { Coffee, Copy, Heart, Lightning, QrCode } from '@phosphor-icons/react';
import { Degrade, MolduraPublica, Secao } from './moldura-publica';
import { CHAVE_PIX, PIX_COPIA_E_COLA } from './pix';

/**
 * Apoie: Pix com valor livre, por QR Code ou copia e cola.
 *
 * Pré-renderizada como as outras páginas públicas: o QR Code é uma imagem estática
 * (`public/apoie/qr-pix.svg`) e o código fica selecionável no HTML, então dá para apoiar
 * mesmo antes de o JavaScript carregar. O botão "Copiar" só facilita, depois que ele chega.
 */
export function Apoie() {
  return (
    <MolduraPublica atual="apoie">
      <Secao className="pt-14 sm:pt-20">
        <div className="mx-auto flex max-w-3xl flex-col items-center gap-4 text-center">
          <span
            aria-hidden
            className="inline-flex size-14 items-center justify-center rounded-2xl bg-gradient-to-r from-[#4338ca] to-[#b923cc] text-white"
          >
            <Heart size={28} weight="fill" />
          </span>
          <h1 className="text-4xl font-bold tracking-tight text-texto sm:text-5xl">
            Apoie o <Degrade>Peculium</Degrade>
          </h1>
          <p className="text-base leading-relaxed text-texto-suave sm:text-lg">
            O Peculium é gratuito, sem anúncio, e é mantido por uma pessoa só. Se ele te ajuda a
            organizar as contas, um Pix de qualquer valor paga o servidor e o tempo das próximas
            melhorias.
          </p>
        </div>
      </Secao>

      <Secao className="pt-0 sm:pt-0">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 rounded-2xl border border-borda bg-superficie p-6 sm:flex-row sm:items-center sm:p-8">
          <div className="flex flex-col items-center gap-3">
            {/* Fundo branco fixo, inclusive no tema escuro: é o que o leitor de QR espera. */}
            <img
              src="/apoie/qr-pix.svg"
              alt="QR Code do Pix para apoiar o Peculium"
              width={240}
              height={240}
              className="size-60 rounded-xl bg-white p-2"
            />
            <p className="flex items-center gap-1.5 text-xs text-texto-suave">
              <QrCode size={14} aria-hidden />
              Aponte a câmera do app do banco
            </p>
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <div className="flex flex-col gap-1">
              <h2 className="text-xl font-bold text-texto">Pix com valor livre</h2>
              <p className="text-sm text-texto-suave">
                Você escolhe quanto mandar no app do banco. Antes de confirmar, ele mostra o nome do
                recebedor: Humberto Queiroz.
              </p>
            </div>

            <CampoCopiavel rotulo="Pix copia e cola" valor={PIX_COPIA_E_COLA} />
            {/* Um botão só: o copia e cola já leva a chave. Ela fica à vista para quem
                prefere digitar no app do banco. */}
            <p className="text-xs text-texto-suave">
              Prefere digitar? Chave aleatória:{' '}
              <span className="select-all break-all font-mono text-texto">{CHAVE_PIX}</span>
            </p>
          </div>
        </div>
      </Secao>

      <Secao className="bg-superficie-2/50">
        <h2 className="text-center text-2xl font-bold text-texto">Para onde vai o apoio</h2>
        <div className="flex flex-col gap-4 sm:flex-row">
          <Destino icone={<Lightning size={24} weight="duotone" />} titulo="Servidor no ar">
            Banco de dados, hospedagem e envio de e-mail custam todo mês, use quem usar.
          </Destino>
          <Destino icone={<Coffee size={24} weight="duotone" />} titulo="Tempo de desenvolvimento">
            Cada recurso novo e cada correção são horas de trabalho fora do expediente.
          </Destino>
          <Destino icone={<Heart size={24} weight="duotone" />} titulo="Grátis para todo mundo">
            Com apoio, o Peculium continua sem anúncio e sem plano pago para o essencial.
          </Destino>
        </div>
        <p className="text-center text-sm text-texto-suave">
          Apoiar é opcional e não muda nada na sua conta. Obrigado por considerar!
        </p>
      </Secao>
    </MolduraPublica>
  );
}

/** Copia o texto do campo e troca o rótulo do botão por um instante. */
function copiar(evento: MouseEvent<HTMLButtonElement>, valor: string) {
  const botao = evento.currentTarget;
  const rotulo = botao.querySelector('[data-rotulo]');

  void navigator.clipboard?.writeText(valor).then(() => {
    if (!rotulo) return;
    rotulo.textContent = 'Copiado!';
    setTimeout(() => (rotulo.textContent = 'Copiar'), 2000);
  });
}

function CampoCopiavel({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-texto-suave">{rotulo}</span>
      <div className="flex flex-col gap-2 sm:flex-row">
        <code className="min-w-0 flex-1 select-all break-all rounded-padrao border border-borda bg-superficie-2 px-3 py-2.5 font-mono text-xs leading-relaxed text-texto">
          {valor}
        </code>
        <button
          type="button"
          onClick={(evento) => copiar(evento, valor)}
          aria-label={`Copiar ${rotulo.toLowerCase()}`}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 self-stretch rounded-padrao bg-destaque sm:self-center px-4 text-sm font-medium text-destaque-texto transition-opacity hover:opacity-90 active:opacity-80"
        >
          <Copy size={16} aria-hidden />
          <span data-rotulo aria-live="polite">
            Copiar
          </span>
        </button>
      </div>
    </div>
  );
}

function Destino({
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
