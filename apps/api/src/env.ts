import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';

// O .env fica na raiz do monorepo, mas o processo roda com cwd em apps/api. Resolver
// pelo caminho do arquivo, e não pelo cwd, faz o carregamento funcionar igual quando
// a API é iniciada pelo turbo, pelo pnpm --filter ou direto pela pasta.
const raizDoMonorepo = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
config({ path: resolve(raizDoMonorepo, '.env'), quiet: true });

/**
 * Validação da configuração na subida do processo.
 *
 * Falhar aqui é de propósito: uma variável ausente vira erro de conexão obscuro no meio
 * de uma requisição horas depois, e a mensagem não aponta para a causa. Melhor não subir.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /**
   * Porta da API. O Railway (como a maioria das plataformas) injeta `PORT`, e não `API_PORT`;
   * o fallback abaixo, antes da validação, é o que faz a API subir lá sem configuração extra.
   */
  API_PORT: z.coerce.number().int().positive().default(3333),
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET precisa de pelo menos 32 caracteres'),
  COOKIE_SECRET: z.string().min(32, 'COOKIE_SECRET precisa de pelo menos 32 caracteres'),
  /** Validade da sessão. Sete dias por padrão — o suficiente para não deslogar no uso diário. */
  JWT_EXPIRACAO_SEGUNDOS: z.coerce
    .number()
    .int()
    .positive()
    .default(7 * 24 * 60 * 60),
  /**
   * Endereço do front. Sem a barra final: o CORS compara a origem como texto, e
   * `https://app.com/` nunca é igual a `https://app.com` — o navegador recusaria toda
   * chamada, com um erro que não aponta para a barra. O link do convite também depende dele.
   */
  APP_URL: z
    .string()
    .url()
    .default('http://localhost:5173')
    .transform((url) => url.replace(/\/+$/, '')),
  /**
   * `lax` quando front e API estão no mesmo site (app.dominio.com e api.dominio.com).
   * `none` só para front e API em domínios diferentes — por exemplo, os endereços gratuitos
   * da Vercel e do Railway —, e exige HTTPS. Veja `Docs/deploy.md` antes de escolher `none`.
   */
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  /**
   * Fuso em que o app decide qual é "hoje" (conta atrasada, avisos de vencimento). Os
   * vencimentos continuam gravados como data de calendário; só o "hoje" depende disto.
   */
  TZ_APP: z
    .string()
    .default('America/Sao_Paulo')
    .refine((fuso) => {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: fuso });
        return true;
      } catch {
        return false;
      }
    }, 'TZ_APP precisa ser um fuso IANA válido, como America/Sao_Paulo'),
  /**
   * Chave da API do Resend, para confirmação de conta e redefinição de senha. Opcional fora
   * de produção: sem ela o e-mail não sai, e o link vai para o log. Em produção, sem ela o
   * cadastro funciona mas ninguém recebe o link — o log acusa a falta a cada envio.
   */
  RESEND_API_KEY: z
    .string()
    .optional()
    // `RESEND_API_KEY=` vazio no .env é "sem chave", e não uma chave vazia que o Resend recusaria.
    .transform((chave) => chave?.trim() || undefined),
  /** Remetente. O domínio precisa estar verificado na conta do Resend dona da chave. */
  EMAIL_DE: z.string().min(3).default('Peculium <nao-responda@mail.devhumbertoqueiroz.com.br>'),
});

const parsed = envSchema.safeParse({
  ...process.env,
  API_PORT: process.env.API_PORT ?? process.env.PORT,
});

if (!parsed.success) {
  const detalhes = parsed.error.issues
    .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
    .join('\n');
  throw new Error(`Configuração inválida no .env:\n${detalhes}`);
}

export const env = parsed.data;
