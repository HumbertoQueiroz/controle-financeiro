import type { Prisma } from '@prisma/client';

/**
 * Cria o espaço próprio de um usuário recém-criado, com ele como dono e a ficha espelho.
 *
 * Todo usuário nasce com uma casa só dele: é o que faz quem usa o sistema sozinho nem
 * perceber que espaços existem, e o que dá a quem é convidado para uma família um lugar
 * para onde voltar se sair dela.
 *
 * A ficha nasce "Eu", e não com o nome de cadastro: é o apelido que aparece no rateio e na
 * fatura do próprio dono, e ele pode trocá-lo depois em Pessoas.
 */
export async function criarEspacoPessoal(
  tx: Prisma.TransactionClient,
  usuario: { id: string; name: string; email: string },
  nomeDaFicha = 'Eu',
) {
  const espaco = await tx.space.create({
    data: {
      name: `Casa de ${usuario.name.trim().split(/\s+/)[0]}`,
      members: { create: { userId: usuario.id, role: 'OWNER' } },
    },
  });

  await tx.user.update({ where: { id: usuario.id }, data: { defaultSpaceId: espaco.id } });

  const ficha = await tx.person.create({
    data: {
      name: nomeDaFicha,
      email: usuario.email,
      ownerId: usuario.id,
      userId: usuario.id,
      spaceId: espaco.id,
    },
  });

  return { espaco, ficha };
}
