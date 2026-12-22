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
export type UsuarioAutenticado = z.infer<typeof usuarioAutenticadoSchema>;
