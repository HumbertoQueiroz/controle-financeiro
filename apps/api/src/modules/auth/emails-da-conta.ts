import { createHash, randomBytes } from 'node:crypto';
import type { EmailTokenKind, PrismaClient } from '@prisma/client';
import { env } from '../../env.js';
import { enviarEmail, montarMensagem } from '../../lib/envio-de-email.js';

/**
 * Links de uso único mandados por e-mail: confirmar a conta e redefinir a senha.
 *
 * O token tem 32 bytes aleatórios e só o hash vai para o banco. A validade é curta na
 * redefinição (1 hora), porque o link troca a senha de quem o tiver; a confirmação dura um
 * dia, porque quem se cadastra nem sempre abre o e-mail na hora.
 */
export const VALIDADE_EM_MINUTOS: Record<EmailTokenKind, number> = {
  CONFIRMACAO: 24 * 60,
  REDEFINICAO: 60,
};

export interface Registro {
  info: (dados: object, texto: string) => void;
  error: (dados: object, texto: string) => void;
}

export function hashDoToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

async function emitirToken(prisma: PrismaClient, userId: string, tipo: EmailTokenKind) {
  const token = randomBytes(32).toString('base64url');

  // Um link novo invalida os anteriores do mesmo tipo. Sem isso, pedir a redefinição três
  // vezes deixaria três links capazes de trocar a senha soltos em caixas de entrada.
  await prisma.$transaction([
    prisma.emailToken.updateMany({
      where: { userId, kind: tipo, usedAt: null },
      data: { usedAt: new Date() },
    }),
    prisma.emailToken.create({
      data: {
        userId,
        kind: tipo,
        tokenHash: hashDoToken(token),
        expiresAt: new Date(Date.now() + VALIDADE_EM_MINUTOS[tipo] * 60_000),
      },
    }),
  ]);

  return token;
}

const TEXTOS: Record<
  EmailTokenKind,
  {
    assunto: string;
    frase: string;
    rotulo: string;
    caminho: string;
    validade: string;
    rodape: string;
  }
> = {
  CONFIRMACAO: {
    assunto: 'Confirme seu e-mail',
    frase: 'Falta só confirmar que este e-mail é seu para começar a usar o Peculium.',
    rotulo: 'Confirmar e-mail',
    caminho: '/confirmar-email',
    validade: '24 horas',
    rodape: 'Se você não criou uma conta no Peculium, ignore este e-mail.',
  },
  REDEFINICAO: {
    assunto: 'Redefinir senha',
    frase: 'Recebemos um pedido para trocar a senha da sua conta no Peculium.',
    rotulo: 'Criar nova senha',
    caminho: '/redefinir-senha',
    validade: '1 hora',
    rodape: 'Se não foi você, ignore este e-mail: sua senha continua a mesma.',
  },
};

/**
 * Emite o link e manda o e-mail, sem segurar a resposta.
 *
 * Não espera o envio terminar por dois motivos. O tempo de resposta do "esqueci a senha"
 * não pode depender de a conta existir, ou a demora denunciaria quem tem cadastro. E uma
 * falha do Resend não pode desfazer um cadastro que já foi gravado: a pessoa pede o link
 * de novo. A falha vai para o log.
 */
export function enviarLink(
  prisma: PrismaClient,
  usuario: { id: string; name: string; email: string },
  tipo: EmailTokenKind,
  log: Registro,
): Promise<void> {
  const texto = TEXTOS[tipo];

  return emitirToken(prisma, usuario.id, tipo)
    .then((token) =>
      enviarEmail(
        {
          // A suíte nunca manda e-mail de verdade, nem com a chave no .env de quem a roda.
          chave: env.NODE_ENV === 'test' ? undefined : env.RESEND_API_KEY,
          remetente: env.EMAIL_DE,
          producao: env.NODE_ENV === 'production',
        },
        montarMensagem({
          para: usuario.email,
          nome: usuario.name,
          assunto: texto.assunto,
          frase: texto.frase,
          rotuloDoBotao: texto.rotulo,
          link: `${env.APP_URL}${texto.caminho}/${token}`,
          validade: texto.validade,
          rodape: texto.rodape,
        }),
        log,
      ),
    )
    .catch((erro: unknown) => {
      log.error({ err: erro, tipo }, 'falha ao enviar o link por e-mail');
    });
}

/**
 * Consome um link: confere hash, tipo, validade e uso, e marca como usado na mesma
 * operação. O `updateMany` com a condição `usedAt: null` é o que impede dois cliques
 * simultâneos de usarem o mesmo link duas vezes: só um deles encontra a linha ainda livre.
 */
export async function consumirToken(
  prisma: PrismaClient,
  token: string,
  tipo: EmailTokenKind,
): Promise<string | null> {
  const registro = await prisma.emailToken.findUnique({
    where: { tokenHash: hashDoToken(token) },
    select: { id: true, userId: true, kind: true, expiresAt: true, usedAt: true },
  });

  if (!registro || registro.kind !== tipo || registro.usedAt || registro.expiresAt <= new Date()) {
    return null;
  }

  const { count } = await prisma.emailToken.updateMany({
    where: { id: registro.id, usedAt: null },
    data: { usedAt: new Date() },
  });

  return count === 1 ? registro.userId : null;
}
