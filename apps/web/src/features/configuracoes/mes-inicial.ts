import { useCallback, useSyncExternalStore } from 'react';
import { useAutenticacao } from '@/auth/auth-context';
import { deslocarMes, hoje } from '@/lib/utils';

/** Como as telas escolhem o mês em que abrem. */
export const MODOS_DO_MES = [
  {
    valor: 'AUTOMATICO',
    rotulo: 'Automático (mês de trabalho)',
    explicacao:
      'A pagar, a receber e as demais telas do mês abrem no mês seguinte depois do 5º dia útil (segunda a sexta; feriados não contam). Cada cartão abre na fatura seguinte depois do vencimento da dele.',
  },
  {
    valor: 'ATUAL',
    rotulo: 'Mês atual',
    explicacao: 'Todas as telas abrem no mês do calendário.',
  },
  {
    valor: 'PROXIMO',
    rotulo: 'Próximo mês',
    explicacao: 'Todas as telas abrem no mês seguinte ao do calendário.',
  },
] as const;

export type ModoDoMes = (typeof MODOS_DO_MES)[number]['valor'];

/** O dia do mês (1–31) do quinto dia útil, contando de segunda a sexta. */
export function quintoDiaUtil(mes: string): number {
  const [ano, numero] = mes.split('-').map(Number);
  let uteis = 0;

  for (let dia = 1; dia <= 31; dia++) {
    const semana = new Date(Date.UTC(ano!, numero! - 1, dia)).getUTCDay();
    if (semana !== 0 && semana !== 6) uteis++;
    if (uteis === 5) return dia;
  }

  return 7;
}

/** O mês das telas financeiras: a virada é **depois** do 5º dia útil. */
export function mesFinanceiro(modo: ModoDoMes, dataDeHoje = hoje()): string {
  const atual = dataDeHoje.slice(0, 7);
  if (modo === 'ATUAL') return atual;
  if (modo === 'PROXIMO') return deslocarMes(atual, 1);

  return Number(dataDeHoje.slice(8, 10)) > quintoDiaUtil(atual) ? deslocarMes(atual, 1) : atual;
}

/** O mês de um cartão: no automático, vira depois do dia de vencimento dele. */
export function mesDoCartao(modo: ModoDoMes, diaDeVencimento: number, dataDeHoje = hoje()): string {
  const atual = dataDeHoje.slice(0, 7);
  if (modo === 'ATUAL') return atual;
  if (modo === 'PROXIMO') return deslocarMes(atual, 1);

  return Number(dataDeHoje.slice(8, 10)) > diaDeVencimento ? deslocarMes(atual, 1) : atual;
}

const chave = (usuarioId: string) => `peculium:mes-inicial:${usuarioId}`;
const ouvintes = new Set<() => void>();

function ler(usuarioId: string | undefined): ModoDoMes {
  if (!usuarioId) return 'AUTOMATICO';
  try {
    const valor = localStorage.getItem(chave(usuarioId));
    return MODOS_DO_MES.some((modo) => modo.valor === valor) ? (valor as ModoDoMes) : 'AUTOMATICO';
  } catch {
    return 'AUTOMATICO';
  }
}

function assinar(aoMudar: () => void) {
  ouvintes.add(aoMudar);
  window.addEventListener('storage', aoMudar);
  return () => {
    ouvintes.delete(aoMudar);
    window.removeEventListener('storage', aoMudar);
  };
}

/**
 * A preferência, guardada no aparelho. O padrão é o automático, que é a regra que o app já
 * seguia (com o dia 5 fixo) antes de a escolha existir.
 */
export function useModoDoMes() {
  const { usuario } = useAutenticacao();
  const modo = useSyncExternalStore(assinar, () => ler(usuario?.id));

  const definir = useCallback(
    (novo: ModoDoMes) => {
      if (!usuario) return;
      localStorage.setItem(chave(usuario.id), novo);
      ouvintes.forEach((ouvinte) => ouvinte());
    },
    [usuario],
  );

  return [modo, definir] as const;
}

/** O mês em que uma tela financeira abre, segundo a preferência. */
export function useMesInicial(): string {
  const [modo] = useModoDoMes();
  return mesFinanceiro(modo);
}
