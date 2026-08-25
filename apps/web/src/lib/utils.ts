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

export function formatarData(data: string | Date): string {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC' }).format(new Date(data));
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
 * Não é o mesmo que {@link mesAtual}, e a diferença é de propósito. Telas de consulta —
 * a pagar, categorias, participantes — respondem sobre o mês do calendário e abrem no mês
 * corrente. O dashboard e o mês da fatura na importação respondem "em que mês estou
 * mexendo", e passado o dia 5 esse mês é o seguinte: a fatura de agosto já venceu, e quem
 * baixa o CSV agora está importando a de setembro.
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
