import { z } from 'zod';

/**
 * Caracteres que não aparecem na tela: espaço de largura zero, a marca de ordem de
 * bytes e o hífen condicional. `trim()` não os remove, e um nome feito só deles passava como
 * se tivesse letras — a casa sem nome no seletor, a mensagem "em branco" para o dono.
 *
 * Entram também os "brancos" que o Unicode classifica como letra ou símbolo e por isso
 * passam por qualquer teste de letra: o preenchimento do hangul (`\u3164`, `\u115F`,
 * `\u1160`, `\uFFA0`), o braille em branco (`\u2800`), o separador de vogal mongol
 * (`\u180E`), o junçor de grafema (`\u034F`) e os operadores invisíveis (`\u2061`–`\u2064`).
 * E as marcas de direção (`\u200E`, `\u200F`, `\u202A`–`\u202E`, `\u2066`–`\u2069`): além de
 * invisíveis, a de sobrescrita (`\u202E`) inverte o texto que vem depois dela na tela.
 */
const INVISIVEIS =
  /[\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u00AD\u115F\u1160\u180E\u2800\u3164\uFFA0]/g;

/**
 * As junções (`\u200C`, ZWNJ, e `\u200D`, ZWJ) ficam de fora da classe acima de propósito
 * (EXP-020). Entre dois caracteres visíveis elas são ortografia: o ZWJ compõe o emoji de
 * família (👨‍👩‍👧), de tom de pele e de profissão; o ZWNJ é obrigatório no persa e nas línguas
 * indianas. Removê-las gravava três emojis soltos e uma palavra persa errada.
 *
 * Só a junção **solta** some: nas pontas do texto, encostada em espaço ou em outra junção. Um
 * texto feito só delas continua vazio, porque nada nele é visível.
 */
const JUNCAO_SOLTA = /(^|[\s\u200C\u200D])[\u200C\u200D]+|[\u200C\u200D]+(?=[\s\u200C\u200D]|$)/gu;

/** Algo que se vê: letra, número, pontuação ou símbolo (o emoji é símbolo). */
const VISIVEL = /[\p{L}\p{N}\p{P}\p{S}]/u;

/** Letra ou número: o mínimo para um nome ser um nome. */
const LETRA_OU_NUMERO = /[\p{L}\p{N}]/u;

/**
 * Caracteres de controle, menos tabulação e quebra de linha. O `\u0000` é o que importa: o
 * PostgreSQL recusa o byte nulo num `text`, e a gravação estourava como erro interno. Chega
 * por colagem de texto copiado de PDF, e removê-lo não muda nada do que a pessoa vê.
 */
// eslint-disable-next-line no-control-regex
const CONTROLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/**
 * Limpa um texto digitado antes de validá-lo: tira controle e invisíveis, troca o espaço
 * inquebrável por um espaço comum (no meio do nome ele separa palavras; nas pontas, o `trim`
 * o leva) e apara as pontas.
 */
export function limparTexto(valor: string): string {
  const limpo = valor
    .replace(CONTROLE, '')
    .replace(INVISIVEIS, '')
    // O junçor de grafema fica fora da classe acima: o ESLint recusa marca combinante nela.
    .replace(/\u034F/g, '')
    .replace(/\u00A0/g, ' ')
    .trim()
    .replace(JUNCAO_SOLTA, '$1')
    .trim();

  // O que sobra sem nada visível (só marcas de acento soltas, só espaços exóticos no meio)
  // é tão vazio quanto o campo em branco, e é recusado com a mesma mensagem.
  return VISIVEL.test(limpo) ? limpo : '';
}

/**
 * Texto digitado pela pessoa: limpa com {@link limparTexto} e só então aplica as regras.
 *
 * As regras recebem o texto já limpo, então `min(2)` conta letras visíveis — `"\u200B\u200B"`
 * vira `""` e é recusado com a mesma mensagem de um campo vazio.
 *
 * @example textoLimpo(z.string().min(2, 'Informe o nome').max(80, 'Use até 80 caracteres'))
 */
export function textoLimpo<T extends z.ZodTypeAny>(regras: T) {
  return z.string().transform(limparTexto).pipe(regras);
}

/**
 * Nome de pessoa, de casa, de conta: {@link textoLimpo} e, além das regras, ao menos uma
 * letra ou um número. Um nome só de pontuação ou de emoji não identifica ninguém no seletor.
 *
 * @example nomeLimpo(z.string().min(2, 'Informe o nome').max(80, 'Use até 80 caracteres'))
 */
export function nomeLimpo<T extends z.ZodType<string>>(regras: T, mensagem = 'Informe o nome') {
  return textoLimpo(regras).refine((texto: string) => LETRA_OU_NUMERO.test(texto), mensagem);
}

/** O intervalo de anos aceito. Fora dele é engano de digitação, e não uma data que se usa. */
export const ANO_MINIMO = 1900;
export const ANO_MAXIMO = 2100;

/**
 * Mês no formato `AAAA-MM`, no mesmo intervalo de anos de {@link dataSchema} (EXP-021).
 *
 * Sem o intervalo, `?mes=2101-01` gerava parcela com vencimento que o formulário não consegue
 * reenviar, e a recorrência `0001-01` nascia em 1901 (o `Date.UTC` lê 0–99 como 1900+).
 */
export function mesNoIntervalo(mensagem: string) {
  return z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, mensagem)
    .refine((mes) => {
      const ano = Number(mes.slice(0, 4));

      return ano >= ANO_MINIMO && ano <= ANO_MAXIMO;
    }, `Use um ano entre ${ANO_MINIMO} e ${ANO_MAXIMO}`);
}

/** `AAAA-MM-DD`, com a hora ISO opcional depois (o que `toISOString` produz). */
const FORMATO_DE_DATA =
  /^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/**
 * Data de calendário que existe, entre {@link ANO_MINIMO} e {@link ANO_MAXIMO}.
 *
 * `z.coerce.date()` sozinho aceita `2026-02-31` e o JavaScript a transforma em 3 de março sem
 * aviso: o vencimento mudava de mês em silêncio. Aceitava também qualquer texto que o
 * `Date` do JavaScript entendesse — `"1"` virava 1º de janeiro de 2001 —, e anos que o
 * PostgreSQL não grava (`+275760-09-13`), que estouravam como erro interno.
 *
 * Por isso o texto precisa ser exatamente `AAAA-MM-DD` (as pontas aparadas), com a hora ISO
 * opcional, e ser um dia real do calendário no intervalo de anos.
 */
export const dataSchema = z.union([z.date(), z.string()]).transform((valor, contexto) => {
  const invalida = () => {
    contexto.addIssue({ code: z.ZodIssueCode.custom, message: 'Data inválida' });
    return z.NEVER;
  };

  if (valor instanceof Date) {
    const ano = valor.getUTCFullYear();

    return Number.isNaN(valor.getTime()) || ano < ANO_MINIMO || ano > ANO_MAXIMO
      ? invalida()
      : valor;
  }

  const texto = valor.trim();
  const partes = FORMATO_DE_DATA.exec(texto);

  if (!partes) return invalida();

  const [ano, mes, dia] = [Number(partes[1]), Number(partes[2]), Number(partes[3])];
  const noCalendario = new Date(Date.UTC(ano, mes - 1, dia));
  const data = new Date(texto);

  const existe =
    noCalendario.getUTCFullYear() === ano &&
    noCalendario.getUTCMonth() === mes - 1 &&
    noCalendario.getUTCDate() === dia;

  if (!existe || ano < ANO_MINIMO || ano > ANO_MAXIMO || Number.isNaN(data.getTime())) {
    return invalida();
  }

  return data;
});

/**
 * Mensagens em português para o que o schema não nomeou.
 *
 * O padrão do Zod é inglês e, em alguns casos, repete o valor recebido ("received 'x'"). A
 * mensagem do primeiro problema agora chega à tela, então ela precisa ser legível e não
 * pode ecoar o que foi enviado. As mensagens escritas no próprio schema continuam valendo.
 */
export const mapaDeErrosEmPortugues: z.ZodErrorMap = (problema) => {
  switch (problema.code) {
    case z.ZodIssueCode.invalid_type:
      return {
        message: problema.received === 'undefined' ? 'Campo obrigatório' : 'Formato inválido',
      };
    case z.ZodIssueCode.invalid_enum_value:
    case z.ZodIssueCode.invalid_literal:
    case z.ZodIssueCode.invalid_union:
    case z.ZodIssueCode.invalid_union_discriminator:
      return { message: 'Opção inválida' };
    case z.ZodIssueCode.invalid_string:
      if (problema.validation === 'email') return { message: 'E-mail inválido' };
      if (problema.validation === 'uuid') return { message: 'Identificador inválido' };
      if (problema.validation === 'url') return { message: 'Endereço inválido' };
      return { message: 'Formato inválido' };
    case z.ZodIssueCode.invalid_date:
      return { message: 'Data inválida' };
    case z.ZodIssueCode.too_small:
      if (problema.type === 'string') {
        return {
          message:
            Number(problema.minimum) <= 1
              ? 'Campo obrigatório'
              : `Use ao menos ${problema.minimum} caracteres`,
        };
      }
      if (problema.type === 'array') return { message: `Escolha ao menos ${problema.minimum}` };
      return { message: `Use um valor a partir de ${problema.minimum}` };
    case z.ZodIssueCode.too_big:
      if (problema.type === 'string') return { message: `Use até ${problema.maximum} caracteres` };
      if (problema.type === 'array') return { message: `Escolha até ${problema.maximum}` };
      return { message: `Use um valor até ${problema.maximum}` };
    case z.ZodIssueCode.unrecognized_keys:
      return { message: 'Campo não reconhecido' };
    default:
      return { message: 'Valor inválido' };
  }
};

/** Liga as mensagens em português no Zod do processo. Chamar uma vez, na subida. */
export function usarMensagensEmPortugues() {
  z.setErrorMap(mapaDeErrosEmPortugues);
}
