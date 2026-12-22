import { z } from 'zod';
import { nomeLimpo } from '../texto.js';
import { senhaSchema } from './senha.js';

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('E-mail inválido')
  .max(254, 'E-mail longo demais');

export const credenciaisSchema = z.object({
  email: emailSchema,
  // No login não se valida força de senha: a senha ou confere com o hash ou não. Aplicar
  // a regra aqui só ajudaria um atacante a descartar tentativas antes de enviá-las.
  senha: z.string().min(1, 'Informe a senha'),
});

export const aceiteDeTermosSchema = z.object({
  aceitaTermos: z.literal(true, {
    errorMap: () => ({ message: 'É preciso aceitar os Termos de Uso' }),
  }),
  aceitaPrivacidade: z.literal(true, {
    errorMap: () => ({ message: 'É preciso aceitar a Política de Privacidade' }),
  }),
});

export const cadastroSchema = z
  .object({
    nome: nomeLimpo(z.string().min(2, 'Informe o nome').max(80, 'Use até 80 caracteres')),
    email: emailSchema,
    senha: senhaSchema,
  })
  .merge(aceiteDeTermosSchema);

export const trocaDeSenhaSchema = z.object({
  senhaAtual: z.string().min(1, 'Informe a senha atual'),
  novaSenha: senhaSchema,
});

/** Pedido de link por e-mail: nova confirmação de conta ou redefinição de senha. */
export const pedidoDeLinkSchema = z.object({ email: emailSchema });

// O token tem 43 caracteres (32 bytes em base64url). O teto folgado só barra lixo.
const tokenDoLinkSchema = z.string().trim().min(20, 'Link inválido').max(200, 'Link inválido');

export const confirmacaoDeEmailSchema = z.object({ token: tokenDoLinkSchema });

export const redefinicaoDeSenhaSchema = z.object({
  token: tokenDoLinkSchema,
  novaSenha: senhaSchema,
});

/** Resposta do cadastro: a conta existe, mas só entra depois de confirmar o e-mail. */
export const cadastroPendenteSchema = z.object({
  confirmacaoPendente: z.literal(true),
  email: z.string(),
});

export const usuarioAutenticadoSchema = z.object({
  id: z.string().uuid(),
  nome: z.string(),
  email: z.string(),
  papel: z.enum(['ADMIN', 'USER']),
  precisaTrocarSenha: z.boolean(),
  precisaAceitarTermos: z.boolean(),
  /** A cor da pessoa que é você, para reconhecê-lo na fatura e no rateio. */
  cor: z.string().nullable(),
  /**
   * Os espaços (casas) de que o usuário é membro, com o papel dele em cada um. `padrao`
   * marca o que abre quando a requisição não manda o cabeçalho `x-espaco`.
   */
  espacos: z.array(
    z.object({
      id: z.string().uuid(),
      nome: z.string(),
      papel: z.enum(['OWNER', 'EDITOR', 'COLLABORATOR', 'VIEWER']),
      padrao: z.boolean(),
    }),
  ),
  /**
   * O espaço em que esta resposta foi montada: o do cabeçalho `x-espaco`, quando veio, ou o
   * padrão. Nulo só numa conta sem espaço nenhum, que ganha um na primeira requisição autenticada.
   */
  espacoAtivoId: z.string().uuid().nullable(),
});

export type Credenciais = z.infer<typeof credenciaisSchema>;
export type Cadastro = z.infer<typeof cadastroSchema>;
export type TrocaDeSenha = z.infer<typeof trocaDeSenhaSchema>;
export type PedidoDeLink = z.infer<typeof pedidoDeLinkSchema>;
export type RedefinicaoDeSenha = z.infer<typeof redefinicaoDeSenhaSchema>;
export type CadastroPendente = z.infer<typeof cadastroPendenteSchema>;
export type UsuarioAutenticado = z.infer<typeof usuarioAutenticadoSchema>;
