/**
 * O nome com que uma ficha aparece para quem está olhando (EXP-019).
 *
 * A ficha própria do dono nasce "Eu" — o apelido que ele vê no rateio e na fatura dele. Numa
 * casa compartilhada, essa mesma ficha é a contraparte dos outros membros e de quem está
 * fora: "Eu" na tela da Ana se lê como a própria Ana, e ela escolhia o dono no lugar de si.
 *
 * Por isso a ficha ligada a **outra** conta que ainda se chama "Eu" aparece com o nome da
 * conta. Quem é dono da ficha continua vendo "Eu"; a ficha renomeada aparece como foi
 * renomeada. Resolvido na saída, e não renomeando o dado: o "Eu" continua valendo para o dono.
 *
 * Só quando a conta é **membro da casa da ficha** (EXP-026). O nome da ficha é escolhido
 * livremente por quem a cria, e o vínculo por e-mail não pede aceite: sem esta condição,
 * criar uma ficha "Eu" e vinculá-la a um e-mail qualquer revelava o nome que aquela pessoa
 * deu à própria conta. Os membros da casa já se conhecem pelo nome; quem está fora dela não
 * tem o nome revelado, e a ficha aparece como "Pessoa sem nome" — "Eu" ali se leria como
 * quem está olhando.
 */
export const CAMPOS_DO_NOME = {
  name: true,
  userId: true,
  spaceId: true,
  user: { select: { name: true, memberships: { select: { spaceId: true } } } },
} as const;

export const ROTULO_NEUTRO = 'Pessoa sem nome';

export interface FichaComNome {
  name: string;
  userId?: string | null;
  /** A casa da ficha. Sem ela (ou sem `memberships`), o nome da conta nunca é revelado. */
  spaceId?: string;
  user?: { name: string; memberships?: { spaceId: string }[] } | null;
}

function ehEu(nome: string) {
  return nome.trim().toLocaleLowerCase('pt-BR') === 'eu';
}

export function nomeDaFicha(ficha: FichaComNome, eu: string): string;
export function nomeDaFicha(ficha: FichaComNome | null | undefined, eu: string): string | null;
export function nomeDaFicha(ficha: FichaComNome | null | undefined, eu: string): string | null {
  if (!ficha) return null;

  if (!ficha.userId || ficha.userId === eu || !ehEu(ficha.name)) {
    return ficha.name;
  }

  const membroDaCasa = Boolean(
    ficha.spaceId && ficha.user?.memberships?.some((membro) => membro.spaceId === ficha.spaceId),
  );

  return membroDaCasa && ficha.user?.name ? ficha.user.name : ROTULO_NEUTRO;
}
