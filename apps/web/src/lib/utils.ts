import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Junta classes deixando a última vencer em caso de conflito.
 *
 * Sem o merge, `cn('p-2', 'p-4')` deixaria as duas no HTML e o resultado dependeria da
 * ordem em que o Tailwind gerou o CSS — que não é a ordem em que foram escritas.
 */
export function cn(...classes: ClassValue[]): string {
  return twMerge(clsx(classes));
}

/**
 * Uma data de **calendário** (vencimento, data do rolê, data da compra) em DD/MM/AAAA.
 *
 * A API guarda essas datas à meia-noite UTC, então a leitura é em UTC: no fuso local, a
 * meia-noite UTC de 21/12 é a noite de 20/12 e a tela mostraria o dia anterior. `AAAA-MM-DD`
 * puro é montado do próprio texto, sem passar por `Date`, pelo mesmo motivo.
 *
 * Para um **momento** (quando algo foi pedido, fechado, criado), use {@link formatarMomento}.
 */
export function formatarData(data: string | Date): string {
  if (typeof data === 'string') {
    const pura = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data);
    if (pura) return `${pura[3]}/${pura[2]}/${pura[1]}`;
  }

  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC' }).format(new Date(data));
}

/**
 * O dia de um **momento** (carimbo de data e hora: "pediu em", "fechado em") no fuso de quem
 * olha. Em UTC, um pedido feito às 22h de 21/12 em UTC-3 aparecia como 22/12.
 */
export function formatarMomento(momento: string | Date): string {
  return new Intl.DateTimeFormat('pt-BR').format(new Date(momento));
}

export function formatarMes(mes: string): string {
  const [ano, numero] = mes.split('-');
  const nomes = [
    'janeiro',
    'fevereiro',
    'março',
    'abril',
    'maio',
    'junho',
    'julho',
    'agosto',
    'setembro',
    'outubro',
    'novembro',
    'dezembro',
  ];

  return `${nomes[Number(numero) - 1] ?? mes} de ${ano}`;
}

/**
 * Primeira letra maiúscula, o resto como está: "dezembro de 2026" vira "Dezembro de 2026".
 *
 * A classe `capitalize` do CSS age palavra a palavra e sai "Dezembro De 2026".
 */
export function comMaiuscula(texto: string): string {
  return texto.charAt(0).toLocaleUpperCase('pt-BR') + texto.slice(1);
}

/** Só o nome do mês, sem o ano. Para quando o ano já está dito ao lado. */
export function nomeDoMes(mes: string): string {
  return formatarMes(mes).split(' de ')[0] ?? mes;
}

/**
 * Em que mês **fecha** a fatura de um mês de referência.
 *
 * O mês de referência é o mês em que a fatura **vence** — é como o banco a chama e como se
 * fala dela. O fechamento vem antes: com o dia de fechamento depois do de vencimento
 * (`fecha 30, vence 6`, o arranjo mais comum), ele cai no mês anterior. A fatura de setembro
 * fecha em 30/08 e é paga em 06/09.
 *
 * Repete a regra da API de propósito, e os dois lados têm teste. A alternativa seria a tela
 * não saber nomear a fatura **antes de ela existir** — e é justamente aí, na hora de escolher
 * o mês da importação, que a pessoa mais precisa saber de qual fatura se trata.
 */
export function mesDoFechamento(
  mesDeReferencia: string,
  diaDeFechamento: number,
  diaDeVencimento: number,
): string {
  return diaDeFechamento < diaDeVencimento ? mesDeReferencia : deslocarMes(mesDeReferencia, -1);
}

/**
 * Como uma fatura se chama: o mês em que ela vence e o mês a que se refere.
 *
 * Só um mês não bastava. "Fatura de setembro" é ambíguo entre quem pensa no mês das compras e
 * quem pensa no mês de pagar, e as duas leituras aparecem no mesmo app — o extrato fecha num
 * mês e o dinheiro sai no outro.
 */
export function rotuloDaFatura(
  mesDeReferencia: string,
  diaDeVencimento: number,
  diaDeFechamento: number,
): string {
  const fechamento = mesDoFechamento(mesDeReferencia, diaDeFechamento, diaDeVencimento);

  // Sempre as duas, mesmo fechando e vencendo no mesmo mês: o rótulo que às vezes traz
  // "Venc." e às vezes não obriga a adivinhar qual leitura o texto está usando.
  return `Venc. ${nomeDoMes(mesDeReferencia)} · ref. ${formatarMes(fechamento)}`;
}

/** Mês corrente em AAAA-MM, o formato que a API usa. */
export function mesAtual(): string {
  const agora = new Date();

  return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * A partir de que dia o mês corrente deixa de ser o mês em que se trabalha.
 *
 * É o dia em que a fatura vence e o salário já entrou: dali em diante, quem abre o app está
 * planejando o mês que vem, não conferindo o que acabou.
 */
export const DIA_DA_VIRADA = 5;

/**
 * O mês que a tela deve abrir: o corrente até o dia {@link DIA_DA_VIRADA}, o seguinte depois
 * dele.
 *
 * Não é o mesmo que {@link mesAtual}, e a diferença é de propósito. Telas que respondem
 * "em que mês estou mexendo" — dashboard, contas a pagar e a receber, mês da fatura na
 * importação — abrem aqui: passado o dia 5, a fatura de agosto já venceu, e quem baixa o CSV
 * ou abre as contas agora está tratando de setembro. As de consulta pura sobre o calendário
 * — categorias, participantes — seguem em {@link mesAtual}.
 *
 * Sem isto, todo dia 6 em diante começava com dois toques na seta de avançar antes de
 * qualquer coisa — e quem esquecesse importaria a fatura para o mês errado.
 */
export function mesDeTrabalho(): string {
  const agora = new Date();
  const passo = agora.getDate() > DIA_DA_VIRADA ? 1 : 0;

  return deslocarMes(mesAtual(), passo);
}

/** Hoje em AAAA-MM-DD, para preencher campo de data. */
export function hoje(): string {
  const agora = new Date();

  return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}`;
}

/** Vai para o mês anterior ou seguinte, em AAAA-MM. */
export function deslocarMes(mes: string, passos: number): string {
  const [ano, numero] = mes.split('-').map(Number);
  const data = new Date(Date.UTC(ano!, numero! - 1 + passos, 1));

  return `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(2, '0')}`;
}
