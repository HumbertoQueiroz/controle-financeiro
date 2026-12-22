import type { MemberRole, PrismaClient, Role } from '@prisma/client';
import type {
  Cadastro,
  CadastroPendente,
  Credenciais,
  RedefinicaoDeSenha,
  TrocaDeSenha,
} from '@controle/shared';
import { hashPassword, verifyPassword } from '../../lib/hash.js';
import { normalizarEmail } from '../../lib/email.js';
import { VERSAO_PRIVACIDADE, VERSAO_TERMOS } from '../../lib/legal.js';
import { ErroDeAutenticacao, ErroDeConflito, ErroDeDominio, ErroDeRegra } from '../../lib/erros.js';
import { consumirToken, enviarLink, type Registro } from './emails-da-conta.js';
import { criarEspacoPessoal } from '../spaces/espaco-pessoal.js';

export interface DadosDaRequisicao {
  ip?: string;
  userAgent?: string;
}

export interface UsuarioDaSessao {
  id: string;
  nome: string;
  email: string;
  papel: Role;
  precisaTrocarSenha: boolean;
  precisaAceitarTermos: boolean;
  cor: string | null;
  espacos: { id: string; nome: string; papel: MemberRole; padrao: boolean }[];
  espacoAtivoId: string | null;
}

/**
 * Uma pessoa precisa reaceitar quando o documento vigente mudou de versão desde o último
 * aceite dela. É a regra que faz a versão em `legal.ts` ter efeito: subir o número lá é o
 * que dispara o pedido de aceite no próximo login.
 */
export async function precisaAceitarTermos(prisma: PrismaClient, userId: string) {
  const aceites = await prisma.termsAcceptance.findMany({
    where: {
      userId,
      OR: [
        { documentType: 'TERMS', version: VERSAO_TERMOS },
        { documentType: 'PRIVACY', version: VERSAO_PRIVACIDADE },
      ],
    },
    select: { documentType: true },
  });

  return aceites.length < 2;
}

/**
 * Monta a sessão no espaço indicado — o da requisição, já validado pelo `requireAuth` — ou,
 * sem indicação (login, cadastro, aceite de convite), no espaço padrão.
 *
 * A lista de espaços vem junto porque é o que a interface precisa para oferecer a troca de
 * casa, e o papel em cada um decide o que ela mostra. Ela não decide o que é permitido: quem
 * decide é o guard, relendo o papel do banco a cada requisição.
 */
async function montarSessao(
  prisma: PrismaClient,
  userId: string,
  espacoPedido?: string,
): Promise<UsuarioDaSessao> {
  const usuario = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      mustChangePassword: true,
      defaultSpaceId: true,
      memberships: {
        select: { role: true, space: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'asc' },
      },
    },
  });

  const espacos = usuario.memberships.map((membro) => ({
    id: membro.space.id,
    nome: membro.space.name,
    papel: membro.role,
    padrao: membro.space.id === usuario.defaultSpaceId,
  }));

  const espacoAtivoId =
    [espacoPedido, usuario.defaultSpaceId].find(
      (id) => id && espacos.some((espaco) => espaco.id === id),
    ) ??
    espacos[0]?.id ??
    null;

  // A cor da pessoa que é você: na fatura, rateios e grupo, você aparece com a mesma cor
  // do seu cadastro de participante. É a ficha do espaço ativo, porque cada casa tem a sua.
  const pessoa = await prisma.person.findFirst({
    where: { userId, ...(espacoAtivoId ? { spaceId: espacoAtivoId } : {}) },
    select: { color: true },
  });

  return {
    id: usuario.id,
    nome: usuario.name,
    email: usuario.email,
    papel: usuario.role,
    precisaTrocarSenha: usuario.mustChangePassword,
    precisaAceitarTermos: await precisaAceitarTermos(prisma, usuario.id),
    cor: pessoa?.color ?? null,
    espacos,
    espacoAtivoId,
  };
}

export async function autenticar(
  prisma: PrismaClient,
  credenciais: Credenciais,
): Promise<UsuarioDaSessao> {
  const email = normalizarEmail(credenciais.email);

  const usuario = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      passwordHash: true,
      active: true,
      anonymizedAt: true,
      emailVerifiedAt: true,
    },
  });

  // O compare roda mesmo sem usuário (verifyPassword trata hash nulo). Sair antes daria
  // uma resposta rápida demais para e-mail inexistente, e o tempo revelaria quem tem conta.
  const senhaConfere = await verifyPassword(credenciais.senha, usuario?.passwordHash ?? null);

  // Mensagem única para os três casos — não existe, está inativo, senha errada. Distinguir
  // transformaria a tela de login num verificador de cadastro.
  if (!usuario || !senhaConfere || !usuario.active || usuario.anonymizedAt) {
    throw new ErroDeAutenticacao('E-mail ou senha inválidos');
  }

  // Só depois de a senha conferir: dizer "e-mail não confirmado" antes disso revelaria,
  // a quem testasse endereços, quais têm cadastro pendente.
  if (!usuario.emailVerifiedAt) {
    throw new ErroDeDominio(
      'Confirme seu e-mail antes de entrar. O link foi enviado no cadastro.',
      403,
      'EMAIL_NAO_CONFIRMADO',
    );
  }

  return montarSessao(prisma, usuario.id);
}

/**
 * Cadastro aberto: a conta nasce sem e-mail confirmado e não entra até o link ser aberto.
 *
 * Sem a confirmação, qualquer um criaria conta com o e-mail de outra pessoa, e o convite,
 * o compartilhamento e o relatório que alguém mandasse para aquele endereço cairiam numa
 * conta que não é de quem o dono do e-mail.
 */
export async function cadastrar(
  prisma: PrismaClient,
  dados: Cadastro,
  requisicao: DadosDaRequisicao,
  log: Registro,
): Promise<CadastroPendente> {
  const email = normalizarEmail(dados.email);

  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    throw new ErroDeConflito('Já existe uma conta com este e-mail');
  }

  const passwordHash = await hashPassword(dados.senha);

  const usuario = await prisma.$transaction(async (tx) => {
    const criado = await tx.user.create({
      data: { name: dados.nome, email, passwordHash, role: 'USER', emailVerifiedAt: null },
    });

    // O espaço próprio e a Person espelho nascem junto: sem a ficha o usuário autenticaria
    // mas não poderia ser parte de uma obrigação, e sem o espaço não teria onde lançar.
    await criarEspacoPessoal(tx, criado);

    await registrarAceite(tx, criado.id, requisicao);

    return criado;
  });

  void enviarLink(prisma, usuario, 'CONFIRMACAO', log);

  return { confirmacaoPendente: true, email: usuario.email };
}

const LINK_INVALIDO =
  'Este link não vale mais: já foi usado, expirou ou foi trocado por um mais novo.';

/** Abre o link de confirmação: marca o e-mail como confirmado e já devolve a sessão. */
export async function confirmarEmail(
  prisma: PrismaClient,
  token: string,
): Promise<UsuarioDaSessao> {
  const userId = await consumirToken(prisma, token, 'CONFIRMACAO');

  if (!userId) throw new ErroDeDominio(LINK_INVALIDO, 400, 'LINK_INVALIDO');

  const usuario = await prisma.user.update({
    where: { id: userId },
    data: { emailVerifiedAt: new Date() },
    select: { id: true, active: true, anonymizedAt: true },
  });

  if (!usuario.active || usuario.anonymizedAt) {
    throw new ErroDeDominio(LINK_INVALIDO, 400, 'LINK_INVALIDO');
  }

  return montarSessao(prisma, usuario.id);
}

async function contaQueRecebeLink(prisma: PrismaClient, email: string) {
  const usuario = await prisma.user.findUnique({
    where: { email: normalizarEmail(email) },
    select: {
      id: true,
      name: true,
      email: true,
      active: true,
      anonymizedAt: true,
      emailVerifiedAt: true,
    },
  });

  return usuario?.active && !usuario.anonymizedAt ? usuario : null;
}

/**
 * Manda de novo o link de confirmação. A resposta é sempre a mesma, exista a conta ou não,
 * esteja confirmada ou não: o formulário não pode servir para descobrir quem tem cadastro.
 */
export async function reenviarConfirmacao(prisma: PrismaClient, email: string, log: Registro) {
  const usuario = await contaQueRecebeLink(prisma, email);

  if (usuario && !usuario.emailVerifiedAt) void enviarLink(prisma, usuario, 'CONFIRMACAO', log);
}

/** "Esqueci minha senha". Mesma resposta para todo endereço, pelo mesmo motivo. */
export async function pedirRedefinicao(prisma: PrismaClient, email: string, log: Registro) {
  const usuario = await contaQueRecebeLink(prisma, email);

  if (usuario) void enviarLink(prisma, usuario, 'REDEFINICAO', log);
}

/**
 * Troca a senha pelo link. Também confirma o e-mail, porque abrir o link prova o mesmo que
 * a confirmação, e tira a exigência de troca de quem tinha senha gerada pelo sistema.
 */
export async function redefinirSenha(prisma: PrismaClient, dados: RedefinicaoDeSenha) {
  const userId = await consumirToken(prisma, dados.token, 'REDEFINICAO');

  if (!userId) throw new ErroDeDominio(LINK_INVALIDO, 400, 'LINK_INVALIDO');

  const atual = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { emailVerifiedAt: true },
  });

  await prisma.user.update({
    where: { id: userId },
    data: {
      passwordHash: await hashPassword(dados.novaSenha),
      mustChangePassword: false,
      emailVerifiedAt: atual.emailVerifiedAt ?? new Date(),
    },
  });
}

type ClienteDeTransacao = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

/**
 * Grava o aceite das duas versões vigentes.
 *
 * `createMany` com `skipDuplicates` porque o unique é (usuário, documento, versão): quem
 * reaceita a mesma versão não gera linha nova, e quem aceita uma versão nova não apaga o
 * registro da anterior — o histórico é a evidência.
 */
export async function registrarAceite(
  tx: ClienteDeTransacao,
  userId: string,
  requisicao: DadosDaRequisicao,
) {
  await tx.termsAcceptance.createMany({
    data: [
      {
        userId,
        documentType: 'TERMS' as const,
        version: VERSAO_TERMOS,
        ipAddress: requisicao.ip,
        userAgent: requisicao.userAgent,
      },
      {
        userId,
        documentType: 'PRIVACY' as const,
        version: VERSAO_PRIVACIDADE,
        ipAddress: requisicao.ip,
        userAgent: requisicao.userAgent,
      },
    ],
    skipDuplicates: true,
  });
}

export async function aceitarTermos(
  prisma: PrismaClient,
  userId: string,
  requisicao: DadosDaRequisicao,
  espacoAtivoId?: string,
): Promise<UsuarioDaSessao> {
  await prisma.$transaction((tx) => registrarAceite(tx, userId, requisicao));
  return montarSessao(prisma, userId, espacoAtivoId);
}

/**
 * Edita a cor da própria pessoa.
 *
 * A pessoa não tem um endpoint de edição assim como tem — a edição fica na lista de pessoas,
 * onde ela aparece como inedita ble (a sua Person tem `userId`, o que a bloqueia). Mas a cor
 * é visual e vem junto da sessão, então o painel de pessoas não ofereceria a correção na hora.
 * Um endpoint de sessão resolve isso, e é o único campo que faz sentido editar de forma
 * independente — nome e e-mail não entram por aqui.
 */
export async function atualizarCor(
  prisma: PrismaClient,
  userId: string,
  cor: string | null,
  espacoAtivoId?: string,
): Promise<UsuarioDaSessao> {
  await prisma.person.updateMany({
    where: { userId },
    data: { color: cor },
  });

  return montarSessao(prisma, userId, espacoAtivoId);
}

export async function trocarSenha(
  prisma: PrismaClient,
  userId: string,
  dados: TrocaDeSenha,
): Promise<void> {
  const usuario = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { passwordHash: true },
  });

  if (!(await verifyPassword(dados.senhaAtual, usuario.passwordHash))) {
    throw new ErroDeAutenticacao('Senha atual incorreta');
  }

  if (await verifyPassword(dados.novaSenha, usuario.passwordHash)) {
    throw new ErroDeRegra('A nova senha precisa ser diferente da atual');
  }

  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: await hashPassword(dados.novaSenha), mustChangePassword: false },
  });
}

export async function obterSessao(
  prisma: PrismaClient,
  userId: string,
  espacoAtivoId?: string,
): Promise<UsuarioDaSessao> {
  return montarSessao(prisma, userId, espacoAtivoId);
}
