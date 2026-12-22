export interface Metadados {
  titulo: string;
  descricao: string;
  /** Rotas privadas não devem ser indexadas, e a meta tag é a garantia que o robots.txt só pede. */
  indexavel: boolean;
}

/**
 * Metadados por rota, sem depender de React.
 *
 * O arquivo é importado tanto pelo app no navegador quanto pelo script de
 * pré-renderização em Node — manter React fora daqui é o que permite isso.
 */
const PUBLICAS: Record<string, Metadados> = {
  '/': {
    titulo: 'Peculium — fatura de cartão, contas da família e divisão de contas',
    descricao:
      'Importe a fatura do cartão de crédito, marque o que foi de outra pessoa e divida as contas do rolê. Contas a pagar e a receber com saldo final.',
    indexavel: true,
  },
  '/quem-somos': {
    titulo: 'Quem somos — Peculium',
    descricao:
      'Por que o Peculium existe, no que acreditamos e quem faz: um caderno financeiro para quem divide as contas com outras pessoas.',
    indexavel: true,
  },
  '/suporte': {
    titulo: 'Suporte — Peculium',
    descricao:
      'Fale com o suporte do Peculium por e-mail e veja as respostas para as dúvidas mais comuns.',
    indexavel: true,
  },
  '/apoie': {
    titulo: 'Apoie — Peculium',
    descricao:
      'O Peculium é gratuito e sem anúncio. Apoie com um Pix de qualquer valor, por QR Code ou copia e cola.',
    indexavel: true,
  },
  '/termos': {
    titulo: 'Termos de Uso — Peculium',
    descricao: 'Condições de uso do Peculium.',
    indexavel: true,
  },
  '/privacidade': {
    titulo: 'Política de Privacidade — Peculium',
    descricao:
      'Como o Peculium trata seus dados: o que é coletado, para quê, e como exercer seus direitos.',
    indexavel: true,
  },
  '/entrar': {
    titulo: 'Entrar — Peculium',
    descricao: 'Acesse sua conta do Peculium.',
    indexavel: true,
  },
  '/cadastro': {
    titulo: 'Criar conta — Peculium',
    descricao: 'Crie sua conta gratuita no Peculium.',
    indexavel: true,
  },
};

const PRIVADO: Metadados = {
  titulo: 'Peculium',
  descricao: 'Suas contas a pagar e a receber.',
  indexavel: false,
};

export function metadadosDaRota(caminho: string): Metadados {
  return PUBLICAS[caminho] ?? PRIVADO;
}

export const ROTAS_PUBLICAS = Object.keys(PUBLICAS);
