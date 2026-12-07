import type { ChangeEvent, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import { forwardRef, useId } from 'react';
import { CODIGO_DO_PAIS, DIGITOS_DO_TELEFONE } from '@controle/shared';
import { cn } from '@/lib/utils';

/**
 * Campo de formulário também reage ao ponteiro.
 *
 * Sem hover, um `select` parece texto até ser clicado — e numa tela de classificação com
 * dezenas deles, é o hover que diz onde dá para mexer.
 */
export const baseDoControle =
  'min-h-11 w-full rounded-padrao border border-borda bg-superficie px-3 text-sm text-texto transition-colors placeholder:text-texto-suave hover:border-texto-suave disabled:pointer-events-none disabled:opacity-60';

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
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-texto">
        {rotulo}
      </label>

      {children(id)}

      {auxilio && !erro && <p className="text-xs text-texto-suave">{auxilio}</p>}
      {erro && (
        <p role="alert" className="text-xs text-negativo">
          {erro}
        </p>
      )}
    </div>
  );
}

/** Duas casas é o que existe em dinheiro; o resto é ruído que o backend arredondaria. */
const CASAS_DECIMAIS = 2;

/**
 * O texto colado, virado no número que o campo entende: ponto decimal, sem milhar.
 *
 * Aceita o que se copia por aí — `R$ 1.909,26`, `1.909,26`, `1909,26`, `1909.26`, `1 909,26`
 * — porque quem cola um valor pegou de um extrato, de uma mensagem ou de outra tela, e
 * nenhuma delas escreve no formato do `input[type=number]`.
 *
 * **A ambiguidade do ponto** é o miolo disto. `1.909` são mil novecentos e nove, e `1909.26`
 * são mil novecentos e nove e vinte e seis centavos — o mesmo caractere nos dois papéis. A
 * regra que desempata: havendo vírgula, ela é o decimal e todo ponto é milhar; não havendo,
 * um último grupo de exatamente três dígitos é milhar, e qualquer outro tamanho é decimal.
 *
 * Devolve `null` quando não sobra número nenhum, para o `paste` cair no comportamento
 * nativo em vez de limpar o campo de quem colou um texto qualquer por engano.
 */
function paraValorCanonico(texto: string): string | null {
  const limpo = texto.replace(/[^\d.,]/g, '');

  if (!/\d/.test(limpo)) return null;

  let inteiro: string;
  let decimais: string;

  if (limpo.includes(',')) {
    // A vírgula manda: o que vem depois dela é centavo, e todo ponto antes é milhar.
    const [antes, ...depois] = limpo.split(',');
    inteiro = antes!.replace(/\./g, '');
    decimais = depois.join('').replace(/\./g, '');
  } else {
    const partes = limpo.split('.');
    const ultima = partes.length > 1 ? partes[partes.length - 1]! : '';

    // Três dígitos no último grupo é milhar (`1.909`); uma ou duas casas é centavo
    // (`1909.26`). Um grupo de quatro ou mais não é nem um nem outro — junta tudo.
    if (partes.length > 1 && ultima.length !== 3 && ultima.length <= CASAS_DECIMAIS) {
      inteiro = partes.slice(0, -1).join('');
      decimais = ultima;
    } else {
      inteiro = partes.join('');
      decimais = '';
    }
  }

  const parteInteira = inteiro.replace(/\D/g, '') || '0';
  const centavos = decimais.replace(/\D/g, '').slice(0, CASAS_DECIMAIS);

  return centavos ? `${parteInteira}.${centavos}` : parteInteira;
}

/**
 * Campo de texto, com as correções que todo `type="number"` precisa.
 *
 * O `number` nativo tem três defeitos que aparecem justo em tela de dinheiro:
 *
 * - **A roda do mouse altera o valor.** Basta o campo estar com foco e a pessoa rolar a
 *   página: o valor muda sem ninguém digitar nada, e ela só descobre ao conferir o extrato.
 *   É o pior dos três, porque não deixa rastro.
 * - **As setinhas** ocupam a lateral do campo e convidam a um clique que ninguém quer numa
 *   tela em que se digita o valor.
 * - **`e`, `E`, `+` e `-` passam**, porque o `number` aceita notação científica. "1e5" é um
 *   valor válido para o navegador e lixo para quem preencheu.
 */
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input(
    { className, type, step, onWheel, onKeyDown, onChange, onPaste, ...props },
    referencia,
  ) {
    const numerico = type === 'number';
    const dinheiro = numerico && String(step) === '0.01';

    return (
      <input
        ref={referencia}
        type={type}
        step={step}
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
        onChange={
          dinheiro
            ? (evento) => {
                const [inteiro, decimais] = evento.target.value.split('.');

                // Escrever de volta no elemento, e não guardar em estado: os formulários
                // daqui são não-controlados, e um `useState` quebraria o `form.reset()`.
                if (decimais && decimais.length > CASAS_DECIMAIS) {
                  evento.target.value = `${inteiro}.${decimais.slice(0, CASAS_DECIMAIS)}`;
                }

                onChange?.(evento);
              }
            : onChange
        }
        /*
         * Colar um valor copiado de outro lugar, no formato em que ele vive por aqui.
         *
         * Precisa ser no `paste`, e não no `change`: com `type="number"`, o navegador já
         * fez o próprio parse antes de qualquer código nosso ver o campo, e o que chega no
         * `change` é o estrago pronto. Em pt-BR, `R$ 1.909,26` colado vira **1,90** — ele lê
         * o ponto de milhar como separador decimal e para na vírgula. O valor entra errado
         * por duas ordens de grandeza, e o campo não mostra sinal de que algo se perdeu.
         */
        onPaste={
          dinheiro
            ? (evento) => {
                const colado = evento.clipboardData.getData('text');
                const valor = paraValorCanonico(colado);

                if (valor !== null) {
                  evento.preventDefault();
                  evento.currentTarget.value = valor;
                }

                onPaste?.(evento);
              }
            : onPaste
        }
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
