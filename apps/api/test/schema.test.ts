import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { limparBanco, prismaDeTeste as prisma } from './db.js';

/**
 * Estas garantias vivem no SQL da migration, não no schema.prisma — o Prisma não sabe
 * declarar índice parcial nem CHECK. Sem teste, elas somem numa migration futura e
 * ninguém percebe até o saldo de alguém fechar errado.
 */

async function criarUsuarioComPessoa(nome: string, email: string) {
  const usuario = await prisma.user.create({
    data: { name: nome, email, passwordHash: 'hash-irrelevante-para-este-teste' },
  });

  const espaco = await prisma.space.create({
    data: { name: `Casa de ${nome}`, members: { create: { userId: usuario.id, role: 'OWNER' } } },
  });

  const pessoa = await prisma.person.create({
    data: { name: nome, email, ownerId: usuario.id, userId: usuario.id, spaceId: espaco.id },
  });

  return { usuario, pessoa, espaco };
}

beforeEach(limparBanco);
afterAll(() => prisma.$disconnect());

describe('garantias do banco', () => {
  it('permite só um convite pendente por dono e e-mail, ignorando a caixa', async () => {
    const { usuario } = await criarUsuarioComPessoa('Dono', 'dono@exemplo.com');

    const base = {
      ownerId: usuario.id,
      scope: 'BOTH' as const,
      expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
    };

    await prisma.reportInvite.create({
      data: { ...base, email: 'convidado@exemplo.com', tokenHash: 'hash-1' },
    });

    // Dois cliques no botão convidar não podem virar dois convites válidos: revogar um
    // deixaria o outro de pé, e o dono acharia que tirou o acesso.
    await expect(
      prisma.reportInvite.create({
        data: { ...base, email: 'Convidado@Exemplo.com', tokenHash: 'hash-2' },
      }),
    ).rejects.toThrow();
  });

  it('libera novo convite depois que o anterior deixa de estar pendente', async () => {
    const { usuario } = await criarUsuarioComPessoa('Dono', 'dono@exemplo.com');

    const base = {
      ownerId: usuario.id,
      scope: 'BOTH' as const,
      expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      email: 'convidado@exemplo.com',
    };

    const primeiro = await prisma.reportInvite.create({ data: { ...base, tokenHash: 'hash-1' } });
    await prisma.reportInvite.update({
      where: { id: primeiro.id },
      data: { status: 'REVOKED', revokedAt: new Date() },
    });

    // O índice é PARCIAL justamente para isto: um unique comum impediria convidar de novo
    // quem já teve o convite revogado ou expirado.
    await expect(
      prisma.reportInvite.create({ data: { ...base, tokenHash: 'hash-2' } }),
    ).resolves.toBeDefined();
  });

  it('recusa obrigação com valor negativo', async () => {
    const { pessoa } = await criarUsuarioComPessoa('Devedor', 'devedor@exemplo.com');

    // "deve -50" é uma forma silenciosa de inverter credor e devedor.
    await expect(
      prisma.obligation.create({
        data: {
          debtorId: pessoa.id,
          description: 'valor negativo',
          amount: -50,
          dueDate: new Date(),
          paymentMethod: 'CASH',
          originType: 'MANUAL',
        },
      }),
    ).rejects.toThrow();
  });

  it('recusa liquidado maior que o valor da obrigação', async () => {
    const { pessoa } = await criarUsuarioComPessoa('Devedor', 'devedor@exemplo.com');

    await expect(
      prisma.obligation.create({
        data: {
          debtorId: pessoa.id,
          description: 'pagou mais do que devia',
          amount: 100,
          settledAmount: 150,
          dueDate: new Date(),
          paymentMethod: 'CASH',
          originType: 'MANUAL',
        },
      }),
    ).rejects.toThrow();
  });

  it('recusa obrigação de alguém consigo mesmo', async () => {
    const { pessoa } = await criarUsuarioComPessoa('Sozinho', 'sozinho@exemplo.com');

    // Sai de rateio mal montado e produz saldo que nunca zera no fechamento.
    await expect(
      prisma.obligation.create({
        data: {
          debtorId: pessoa.id,
          creditorId: pessoa.id,
          description: 'deve a si mesmo',
          amount: 10,
          dueDate: new Date(),
          paymentMethod: 'CASH',
          originType: 'GROUP_EXPENSE',
        },
      }),
    ).rejects.toThrow();
  });

  it('recusa mês de referência fora do formato YYYY-MM', async () => {
    const { usuario, espaco } = await criarUsuarioComPessoa('Dono', 'dono@exemplo.com');
    const cartao = await prisma.creditCard.create({
      data: {
        ownerUserId: usuario.id,
        spaceId: espaco.id,
        name: 'Cartão',
        closingDay: 5,
        dueDay: 12,
      },
    });

    await expect(
      prisma.invoice.create({
        data: {
          cardId: cartao.id,
          referenceMonth: '2026-13',
          closingDate: new Date(),
          dueDate: new Date(),
        },
      }),
    ).rejects.toThrow();

    await expect(
      prisma.invoice.create({
        data: {
          cardId: cartao.id,
          referenceMonth: '2026-08',
          closingDate: new Date(),
          dueDate: new Date(),
        },
      }),
    ).resolves.toBeDefined();
  });

  it('recusa dia de fechamento inexistente no calendário', async () => {
    const { usuario, espaco } = await criarUsuarioComPessoa('Dono', 'dono@exemplo.com');

    await expect(
      prisma.creditCard.create({
        data: {
          ownerUserId: usuario.id,
          spaceId: espaco.id,
          name: 'Cartão',
          closingDay: 45,
          dueDay: 12,
        },
      }),
    ).rejects.toThrow();
  });

  it('impede dois lançamentos idênticos na mesma fatura', async () => {
    const { usuario, espaco } = await criarUsuarioComPessoa('Dono', 'dono@exemplo.com');
    const cartao = await prisma.creditCard.create({
      data: {
        ownerUserId: usuario.id,
        spaceId: espaco.id,
        name: 'Cartão',
        closingDay: 5,
        dueDay: 12,
      },
    });
    const fatura = await prisma.invoice.create({
      data: {
        cardId: cartao.id,
        referenceMonth: '2026-08',
        closingDate: new Date(),
        dueDate: new Date(),
      },
    });

    const lancamento = {
      invoiceId: fatura.id,
      date: new Date('2026-08-03'),
      description: 'MERCADO',
      amount: 120.5,
      dedupeHash: 'hash-estavel-da-linha',
    };

    await prisma.invoiceEntry.create({ data: lancamento });

    // É esta restrição que sustenta a reimportação idempotente da fatura. Ela precisa
    // estar no banco: checar-antes-de-inserir no código tem race condition.
    await expect(prisma.invoiceEntry.create({ data: lancamento })).rejects.toThrow();
  });
});

describe('garantias do espaço', () => {
  it('não deixa a mesma conta entrar duas vezes no mesmo espaço', async () => {
    const { espaco } = await criarUsuarioComPessoa('Dono', 'dono@exemplo.com');
    const { usuario: outro } = await criarUsuarioComPessoa('Outro', 'outro@exemplo.com');

    await prisma.member.create({
      data: { spaceId: espaco.id, userId: outro.id, role: 'VIEWER' },
    });

    // Duas linhas de participação dariam dois papéis à mesma pessoa, e o guard leria um
    // qualquer: o leitor poderia virar editor por sorte da ordem.
    await expect(
      prisma.member.create({ data: { spaceId: espaco.id, userId: outro.id, role: 'EDITOR' } }),
    ).rejects.toThrow();
  });

  it('não deixa a mesma conta ter duas fichas no mesmo espaço, mas aceita em espaços diferentes', async () => {
    const { usuario: dono, espaco } = await criarUsuarioComPessoa('Dono', 'dono@exemplo.com');
    const { usuario: outro, espaco: outraCasa } = await criarUsuarioComPessoa(
      'Outro',
      'outro@exemplo.com',
    );

    await prisma.person.create({
      data: { name: 'Outro', ownerId: dono.id, userId: outro.id, spaceId: espaco.id },
    });

    // Duas fichas da mesma conta na mesma casa dividiriam a dívida dela em duas, e o saldo
    // de cada uma pareceria menor que o real.
    await expect(
      prisma.person.create({
        data: { name: 'Outro de novo', ownerId: outro.id, userId: outro.id, spaceId: espaco.id },
      }),
    ).rejects.toThrow();

    // Em outro espaço é outra casa: o mesmo amigo pode estar nas duas.
    await expect(
      prisma.person.create({
        data: { name: 'Dono', ownerId: outro.id, userId: dono.id, spaceId: outraCasa.id },
      }),
    ).resolves.toBeDefined();
  });

  it('aceita várias fichas sem conta no mesmo espaço', async () => {
    const { usuario, espaco } = await criarUsuarioComPessoa('Dono', 'dono@exemplo.com');

    // O unique é (espaço, conta), e NULL não colide com NULL: o filho e o avô, ambos sem
    // login, cabem na mesma casa.
    await prisma.person.create({
      data: { name: 'Filho', ownerId: usuario.id, spaceId: espaco.id },
    });
    await expect(
      prisma.person.create({ data: { name: 'Avô', ownerId: usuario.id, spaceId: espaco.id } }),
    ).resolves.toBeDefined();
  });

  it('nomes de categoria e conta são únicos por espaço, não por quem cadastrou', async () => {
    const { usuario: dono, espaco } = await criarUsuarioComPessoa('Dono', 'dono@exemplo.com');
    const { usuario: outro, espaco: outraCasa } = await criarUsuarioComPessoa(
      'Outro',
      'outro@exemplo.com',
    );

    await prisma.category.create({
      data: { ownerId: dono.id, spaceId: espaco.id, name: 'Mercado' },
    });
    await prisma.bankAccount.create({
      data: { ownerId: dono.id, spaceId: espaco.id, name: 'Nubank' },
    });

    // Outro membro da mesma casa cadastrando o mesmo nome criaria duas "Mercado" na lista
    // de todos.
    await expect(
      prisma.category.create({ data: { ownerId: outro.id, spaceId: espaco.id, name: 'Mercado' } }),
    ).rejects.toThrow();
    await expect(
      prisma.bankAccount.create({
        data: { ownerId: outro.id, spaceId: espaco.id, name: 'Nubank' },
      }),
    ).rejects.toThrow();

    await expect(
      prisma.category.create({
        data: { ownerId: outro.id, spaceId: outraCasa.id, name: 'Mercado' },
      }),
    ).resolves.toBeDefined();
  });
});
