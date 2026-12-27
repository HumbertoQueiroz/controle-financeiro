import { useCallback, useSyncExternalStore } from 'react';
import { useAutenticacao } from '@/auth/auth-context';

/** Cada pedaço do dashboard que pode ser ligado ou desligado. */
export const ITENS_DO_DASHBOARD = [
  {
    chave: 'saldo-realizado',
    grupo: 'cards',
    rotulo: 'Saldo realizado',
    explicacao:
      'Só o que já teve baixa no mês: entradas recebidas menos saídas pagas. É o caixa do mês.',
  },
  {
    chave: 'so-meu',
    grupo: 'cards',
    rotulo: 'Só meu',
    explicacao:
      'O previsto sem o que é de terceiros: a fatura entra sem as compras repassadas, e o que volta de outras pessoas (repasse, rateio) não conta como entrada.',
  },
  {
    chave: 'saldo-previsto',
    grupo: 'cards',
    rotulo: 'Saldo previsto',
    explicacao:
      'Tudo que vence no mês, pago ou não, contando do cartão só o que a fatura já confirmou.',
  },
  {
    chave: 'com-estimativas',
    grupo: 'cards',
    rotulo: 'Com estimativas',
    explicacao:
      'O saldo previsto somando as assinaturas projetadas nas faturas e ainda não cobradas. É o pior caso realista.',
  },
  {
    chave: 'atrasados',
    grupo: 'secoes',
    rotulo: 'Aviso de atrasados',
    explicacao: 'A faixa que conta os lançamentos vencidos sem baixa.',
  },
  {
    chave: 'a-pagar',
    grupo: 'secoes',
    rotulo: 'A pagar',
    explicacao: 'As contas do mês por forma de pagamento, com o baixado e o total.',
  },
  {
    chave: 'a-receber',
    grupo: 'secoes',
    rotulo: 'A receber',
    explicacao: 'O que entra no mês: o que é seu e o que outras pessoas devem a você.',
  },
  {
    chave: 'categorias',
    grupo: 'secoes',
    rotulo: 'Por categoria',
    explicacao: 'Despesas e entradas do mês somadas por categoria.',
  },
  {
    chave: 'participantes',
    grupo: 'secoes',
    rotulo: 'Participantes',
    explicacao: 'Quanto cada pessoa deve a você e quanto você deve a cada uma no mês.',
  },
] as const;

export type ItemDoDashboard = (typeof ITENS_DO_DASHBOARD)[number]['chave'];

/**
 * O que a pessoa desligou, guardado no aparelho.
 *
 * Guarda-se o que foi **desligado**, e não o que está ligado: um item novo do dashboard
 * nasce ligado para todo mundo, sem precisar migrar a preferência de ninguém.
 */
const chaveDoArmazenamento = (usuarioId: string) => `peculium:dashboard-oculto:${usuarioId}`;
const ouvintes = new Set<() => void>();

function lerOcultos(usuarioId: string | undefined): string {
  if (!usuarioId) return '[]';
  try {
    return localStorage.getItem(chaveDoArmazenamento(usuarioId)) ?? '[]';
  } catch {
    return '[]';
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

export function usePreferenciasDoDashboard() {
  const { usuario } = useAutenticacao();
  const bruto = useSyncExternalStore(assinar, () => lerOcultos(usuario?.id));
  const ocultos = new Set<string>(JSON.parse(bruto) as string[]);

  const visivel = (chave: ItemDoDashboard) => !ocultos.has(chave);
  const ligados = ITENS_DO_DASHBOARD.filter((item) => !ocultos.has(item.chave)).length;

  const alternar = useCallback(
    (chave: ItemDoDashboard, ligar: boolean) => {
      if (!usuario) return;
      const atuais = new Set<string>(JSON.parse(lerOcultos(usuario.id)) as string[]);
      if (ligar) atuais.delete(chave);
      else {
        // Pelo menos um fica ligado: um dashboard vazio parece defeito, não escolha.
        const restariam = ITENS_DO_DASHBOARD.filter(
          (item) => item.chave !== chave && !atuais.has(item.chave),
        ).length;
        if (restariam === 0) return;
        atuais.add(chave);
      }
      localStorage.setItem(chaveDoArmazenamento(usuario.id), JSON.stringify([...atuais]));
      ouvintes.forEach((ouvinte) => ouvinte());
    },
    [usuario],
  );

  return {
    visivel,
    alternar,
    ultimoLigado: (chave: ItemDoDashboard) => ligados === 1 && visivel(chave),
  };
}
