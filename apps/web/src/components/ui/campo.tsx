import type { ChangeEvent, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import { forwardRef, useId } from 'react';
import { CODIGO_DO_PAIS, DIGITOS_DO_TELEFONE } from '@controle/shared';
import { cn } from '@/lib/utils';
import { paraValorCanonico } from '@/lib/valor';

/**
 * Campo de formulário também reage ao ponteiro.
 *
 * Sem hover, um `select` parece texto até ser clicado — e numa tela de classificação com
 * dezenas deles, é o hover que diz onde dá para mexer.
 *
 * **16px no celular, 14px a partir de `md:`.** O Safari do iOS dá zoom na página ao focar um
 * campo com fonte menor que 16px, e o zoom não volta sozinho quando o teclado fecha.
 */
export const baseDoControle =
  'min-h-11 w-full rounded-padrao border border-borda bg-superficie px-3 text-base text-texto md:text-sm transition-colors placeholder:text-texto-suave hover:border-texto-suave disabled:pointer-events-none disabled:opacity-60';

interface CampoProps {
  rotulo: string;
  erro?: string;
  auxilio?: ReactNode;
  children: (id: string) => ReactNode;
}

/**
 * Rótulo, controle, ajuda e erro numa coluna.
 *
 * O erro é anunciado por `role="alert"` e ligado ao controle por `aria-describedby`: quem
 * usa leitor de tela precisa ouvir o motivo da recusa, não só descobrir que o formulário
 * não enviou.
 */
export function Campo({ rotulo, erro, auxilio, children }: CampoProps) {
  const id = useId();

  return (
    // `min-w-0` e `wrap-anywhere`: a ajuda e o erro às vezes repetem o que a pessoa digitou
    // ("Hoje é …"), e um nome comprido sem espaço passaria da borda do painel no celular.
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-texto">
        {rotulo}
      </label>

      {children(id)}

      {auxilio && !erro && <p className="text-xs text-texto-suave wrap-anywhere">{auxilio}</p>}
      {erro && (
        <p role="alert" className="text-xs text-negativo wrap-anywhere">
          {erro}
        </p>
      )}
    </div>
  );
}

/**
 * Escreve no campo como se a pessoa tivesse digitado, para o `onChange` do React disparar.
 *
 * Atribuir `campo.value` direto funciona no campo não-controlado, mas o controlado (o valor
 * pago da baixa, as cotas do rateio) guarda o texto num estado e voltaria a mostrar o texto
 * antigo no render seguinte. O setter nativo mais o evento `input` é o caminho que o React
 * escuta.
 */
function escreverNoCampo(campo: HTMLInputElement, valor: string) {
  if (campo.value === valor) return;

  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(campo, valor);
  campo.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Campo de texto. Com `type="number"` e `step="0.01"`, vira o campo de dinheiro.
 *
 * **O campo de dinheiro é de texto, e não `number`.** O `number` nativo faz o próprio parse
 * antes de qualquer código nosso ver o campo, e erra justo no formato brasileiro: `1.000,50`
 * digitado ou `R$ 1.909,26` colado viravam 1,00 e 1,90, sem sinal na tela (INI-006, rodada
 * 4). Como texto com `inputMode="decimal"`, o teclado do celular continua o numérico, a
 * pessoa escreve como escreveria num papel, e {@link paraValorCanonico} traduz ao sair do
 * campo, ao apertar Enter e ao colar — antes de o formulário ler o valor.
 *
 * O `number` que sobra (dia do mês, parcelas) mantém as correções de sempre: a roda do
 * mouse não altera o valor, as setinhas somem e `e`, `E` e `+` (notação científica) não
 * entram.
 */
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input(
    { className, type, step, min, onWheel, onKeyDown, onBlur, onPaste, ...props },
    referencia,
  ) {
    const dinheiro = type === 'number' && String(step) === '0.01';
    const numerico = type === 'number' && !dinheiro;

    if (dinheiro) {
      const normalizar = (campo: HTMLInputElement) => {
        const valor = paraValorCanonico(campo.value);
        if (valor !== null) escreverNoCampo(campo, valor);
      };

      return (
        <input
          ref={referencia}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          // O que sobra depois da tradução: número com até duas casas. Texto sem número
          // nenhum fica como a pessoa deixou, e o navegador recusa no envio.
          pattern={Number(min) >= 0 ? '\\d+(\\.\\d{1,2})?' : '-?\\d+(\\.\\d{1,2})?'}
          title="Use só números, como 1.234,56"
          className={cn(baseDoControle, 'tabular-nums', className)}
          onKeyDown={(evento) => {
            // O Enter envia o formulário antes do blur: traduz aqui para o envio já ler certo.
            if (evento.key === 'Enter') normalizar(evento.currentTarget);
            onKeyDown?.(evento);
          }}
          onBlur={(evento) => {
            normalizar(evento.currentTarget);
            onBlur?.(evento);
          }}
          onPaste={(evento) => {
            const valor = paraValorCanonico(evento.clipboardData.getData('text'));

            // Colar substitui o campo inteiro: quem cola um valor copiado quer aquele valor,
            // e não ele grudado no que já estava escrito. Texto sem número nenhum não entra
            // — e o que já estava escrito fica, em vez de ser limpo por um engano.
            evento.preventDefault();
            if (valor !== null) escreverNoCampo(evento.currentTarget, valor);

            onPaste?.(evento);
          }}
          onWheel={onWheel}
          {...props}
        />
      );
    }

    return (
      <input
        ref={referencia}
        type={type}
        step={step}
        min={min}
        className={cn(baseDoControle, numerico && 'sem-setinhas tabular-nums', className)}
        onWheel={
          numerico
            ? (evento) => {
                // Tirar o foco é o que impede a alteração — `preventDefault` no wheel só
                // travaria a rolagem da página, e o valor mudaria do mesmo jeito.
                if (document.activeElement === evento.currentTarget) evento.currentTarget.blur();
                onWheel?.(evento);
              }
            : onWheel
        }
        onKeyDown={
          numerico
            ? (evento) => {
                if (['e', 'E', '+'].includes(evento.key)) evento.preventDefault();
                onKeyDown?.(evento);
              }
            : onKeyDown
        }
        onBlur={onBlur}
        onPaste={onPaste}
        {...props}
      />
    );
  },
);

/**
 * Campo de WhatsApp mascarado, que higieniza tudo que entra.
 *
 * O usuário digita ou cola do jeito que tem em mãos — `(65) 99645-2787`,
 * `+55 (66) 9.9999-9999`, um contato copiado da agenda com nome no meio — e o campo mostra
 * `(65) 99645-2787`. Deixar a limpeza só para o backend faria o campo aceitar em silêncio um
 * texto que vira convite quebrado lá na frente, quando ninguém mais está olhando o formulário.
 *
 * A máscara é só aparência: o `telefoneSchema` descarta os separadores de novo do outro lado,
 * e o banco guarda dígitos. Formatar aqui e limpar lá é redundância de propósito — quem cola
 * um número quer vê-lo legível, e quem monta o link do WhatsApp precisa dele cru.
 *
 * O corte em {@link DIGITOS_DO_TELEFONE} acontece na digitação, e não na validação, para o
 * excedente nunca chegar a existir no valor enviado.
 */
export function InputDeTelefone({
  className,
  defaultValue,
  onChange,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  const aoMudar = (evento: ChangeEvent<HTMLInputElement>) => {
    const campo = evento.target;
    // Quantos dígitos existem antes do cursor. É o que sobrevive à reformatação: contar
    // caracteres levaria o cursor a pular quando a máscara insere um `(` ou um `-` atrás dele.
    const digitosAntesDoCursor = contarDigitos(campo.value.slice(0, campo.selectionStart ?? 0));

    // Escrever de volta no próprio elemento, em vez de guardar em estado, mantém o campo
    // não-controlado: `form.reset()` continua limpando, como nos outros campos da tela.
    campo.value = formatarTelefone(campo.value);

    const cursor = posicaoDepoisDoDigito(campo.value, digitosAntesDoCursor);
    campo.setSelectionRange(cursor, cursor);

    onChange?.(evento);
  };

  return (
    <Input
      type="tel"
      inputMode="tel"
      autoComplete="tel-national"
      // Cabe a máscara cheia — `(65) 99645-2787` são 15 caracteres. O limite de verdade é o
      // de dígitos, aplicado em `formatarTelefone`; este é só o teto do texto formatado.
      maxLength={16}
      placeholder="(11) 90000-0000"
      className={cn('tabular-nums', className)}
      defaultValue={defaultValue === undefined ? undefined : formatarTelefone(String(defaultValue))}
      onChange={aoMudar}
      {...props}
    />
  );
}

function contarDigitos(texto: string): number {
  return texto.replace(/\D/g, '').length;
}

/** Onde o cursor precisa ficar para estar logo depois do n-ésimo dígito do texto formatado. */
function posicaoDepoisDoDigito(formatado: string, quantosDigitos: number): number {
  if (quantosDigitos === 0) return 0;

  let vistos = 0;

  for (let posicao = 0; posicao < formatado.length; posicao += 1) {
    if (/\d/.test(formatado[posicao]!)) {
      vistos += 1;

      if (vistos === quantosDigitos) return posicao + 1;
    }
  }

  return formatado.length;
}

/** Os dígitos do número, sem o código do país e sem o que passar de um celular. */
function limparTelefone(valor: string): string {
  const digitos = valor.replace(/\D/g, '');

  // Colar um número com o código do país é comum — a agenda do celular guarda assim. Cortar
  // os 11 primeiros dígitos de `5565996452787` daria `55659964527`, um número que não é o
  // da pessoa e ainda assim passaria pela validação. Descartar o `55` preserva o número.
  const semPais =
    digitos.length > DIGITOS_DO_TELEFONE && digitos.startsWith(CODIGO_DO_PAIS)
      ? digitos.slice(CODIGO_DO_PAIS.length)
      : digitos;

  return semPais.slice(0, DIGITOS_DO_TELEFONE);
}

/**
 * `(65) 99645-2787`, formatado à medida que se digita.
 *
 * Progressiva: dois dígitos já ganham os parênteses, e o hífen só aparece quando há número
 * depois dele. Fechar o parêntese antes de o DDD estar completo, ou pendurar um hífen no fim,
 * faria o campo parecer que já tem mais número do que tem.
 */
function formatarTelefone(valor: string): string {
  const digitos = limparTelefone(valor);

  if (digitos.length === 0) return '';
  if (digitos.length <= 2) return `(${digitos}`;

  const ddd = digitos.slice(0, 2);
  const resto = digitos.slice(2);

  // O corte antes do hífen são os **últimos** quatro dígitos: assim o oito de um fixo
  // (`3333-4444`) e o nove de um celular (`99999-8888`) caem no lugar certo sem dois casos.
  if (resto.length <= 4) return `(${ddd}) ${resto}`;

  return `(${ddd}) ${resto.slice(0, resto.length - 4)}-${resto.slice(-4)}`;
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(baseDoControle, 'cursor-pointer pr-8', className)} {...props} />;
}
