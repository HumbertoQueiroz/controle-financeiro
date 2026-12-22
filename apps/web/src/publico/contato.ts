/**
 * Canal de suporte do Peculium, num lugar só: o rodapé, a página de suporte e o "Quem somos"
 * leem daqui, para uma troca de endereço não deixar link velho em alguma página.
 */
export const EMAIL_DE_SUPORTE = 'devhumbertoqueiroz@gmail.com';

/** `mailto:` com o assunto preenchido, para a mensagem chegar já identificada como do Peculium. */
export function linkDeSuporte(assunto = 'Suporte'): string {
  return `mailto:${EMAIL_DE_SUPORTE}?subject=${encodeURIComponent(`[Peculium] ${assunto}`)}`;
}
