/**
 * A paleta de cores de categoria e de pessoa.
 *
 * Uma só para as duas coisas, e não uma por domínio: as cores aparecem juntas na mesma linha
 * da fatura — o ponto da categoria e o ponto de quem paga —, e duas paletas diferentes se
 * pareceriam o suficiente para confundir qual ponto é qual.
 *
 * São 24, ordenadas pelo **matiz** e não por tom: vizinhas na grade são vizinhas no círculo
 * de cores, e é isso que faz a pessoa achar "um azul" sem varrer a lista inteira.
 *
 * Cada matiz aparece em duas intensidades — a viva e a escura. Vinte e quatro cores
 * distinguíveis não existem numa única faixa de luminosidade: passando de umas doze, os
 * matizes vizinhos ficam próximos demais. Variar a intensidade dobra a paleta mantendo cada
 * par distinguível, e as escuras seguem legíveis nos dois temas.
 *
 * A cor nunca é a única informação: o nome está sempre ao lado. Ela serve para reconhecer de
 * relance, não para identificar sozinha — daí ser aceitável que a 24ª e a 1ª sejam parecidas
 * para quem distingue pouco matiz.
 */
export const PALETA_DE_CORES = [
  // Vivas, do vermelho ao rosa, seguindo o círculo de cores.
  '#ef4444',
  '#f97316',
  '#f59e0b',
  '#eab308',
  '#84cc16',
  '#22c55e',
  '#10b981',
  '#14b8a6',
  '#06b6d4',
  '#0ea5e9',
  '#3b82f6',
  '#6366f1',
  '#8b5cf6',
  '#a855f7',
  '#d946ef',
  '#ec4899',
  '#f43f5e',
  '#78716c',
  // Escuras, na mesma ordem de matiz. Dão contraste contra as vivas sem repetir tom.
  '#b91c1c',
  '#c2410c',
  '#a16207',
  '#15803d',
  '#0f766e',
  '#1d4ed8',
] as const;

/**
 * A cor de quem entra agora, escolhida pela posição na fila.
 *
 * Girar a paleta em vez de sortear: com sorteio, duas pessoas cadastradas em seguida podem
 * sair com a mesma cor, e a cor existe justamente para distingui-las. Passando de 24 as cores
 * se repetem — mas aí o nome ao lado já é o que diferencia.
 */
export function corDaPaleta(indice: number): string {
  return PALETA_DE_CORES[indice % PALETA_DE_CORES.length]!;
}
