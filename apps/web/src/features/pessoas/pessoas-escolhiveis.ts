import type { Pessoa } from '@controle/shared';

/**
 * As pessoas que um seletor de "para quem" oferece: todas da casa, menos a minha ficha.
 *
 * A minha ficha fica de fora porque já é a opção vazia ("Eu", ou o apelido que escolhi).
 * O filtro **não** usa `editavel`: ele diz se posso editar o cadastro da pessoa, e a ficha de
 * um membro da casa não é editável por ninguém além dele — mas continua escolhível, porque
 * "não fui eu, foi o fulano" é o caso mais comum numa família.
 */
export function pessoasEscolhiveis(
  pessoas: readonly Pessoa[] | undefined,
  usuarioId: string | null | undefined,
): Pessoa[] {
  return (pessoas ?? []).filter((pessoa) => !usuarioId || pessoa.usuarioId !== usuarioId);
}
