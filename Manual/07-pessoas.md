# 7. Pessoas

Em **Mais → Pessoas**. É a lista de quem participa das contas da casa: o amigo do rolê, a
pessoa a quem você repassou um gasto do cartão.

A lista é **da casa**, e não só sua: quem participa da mesma casa (veja
[Família](15-familia.md)) vê e usa as mesmas pessoas. A ficha de quem é membro da casa não
pode ser excluída nem desvinculada por outra pessoa — ela é a identidade daquele membro ali.

Numa casa com mais gente, **só o dono** liga uma pessoa da lista a uma conta (ou desfaz a
ligação): quem ganha a ligação passa a ver todos os lançamentos em que aquela pessoa aparece,
inclusive os que outros membros lançaram com ela.

## Elas não precisam ter conta

Este é o ponto da tela. Você registra a despesa do amigo sem obrigá-lo a se cadastrar em
lugar nenhum — se ele nunca criar conta, o sistema continua funcionando normalmente para
você.

Quando ele **criar** conta (por um convite seu), a ficha dele pode ser ligada a essa conta,
e a partir daí ele enxerga o que deve. Veja
[Compartilhar relatórios](08-compartilhar.md).

## Cadastrar

Toque em **Nova pessoa**.

| Campo        | Observação                                                                    |
| ------------ | ----------------------------------------------------------------------------- |
| **Nome**     | Obrigatório                                                                   |
| **E-mail**   | Opcional. Serve para convidá-la depois                                        |
| **WhatsApp** | Opcional. Serve para montar o link do convite. **11 dígitos**: DDD e o número |

O campo de WhatsApp **aplica a máscara sozinho** e aceita colar do jeito que você tem em mãos
— `(65) 99645-2787`, `+55 (66) 9.9999-9999`, um contato copiado da agenda com pontuação no
meio. Ele higieniza o que entra e mostra `(65) 99645-2787`, sempre no mesmo formato.

O banco guarda só os números, já sem o `55`; o código do país é acrescentado sozinho na hora
de montar o link. Corrigir um dígito no meio funciona: o cursor fica onde você digitou, e não
salta para o fim.

Não é possível ter duas pessoas com o mesmo e-mail na sua lista: ficaria indefinido a qual
delas uma dívida pertence, e o convite não saberia qual vincular.

## Acertar as contas

O botão **Fechamento**, ao lado de cada pessoa, abre o acerto de contas com ela: tudo em
aberto entre vocês dois, o saldo, a quitação em lote e o papel para imprimir. Veja
[Fechamento com um participante](13-fechamento.md).

## Seu apelido e sua cor

Ao criar conta, você entra na própria lista como participante, com o apelido **Eu**. É a sua
identidade nas contas — é essa ficha que aparece como devedora ou credora quando você
participa de um rateio.

"Eu" é só para você. Numa casa compartilhada, os outros membros (e quem vê de fora uma dívida
com você) enxergam essa ficha com o **nome da sua conta**, para ninguém ler "Eu" como si mesmo.
Se você trocar o apelido, todos passam a ver o apelido novo.

Toque no **lápis** para trocar **apelido**, **WhatsApp** e **cor**. O apelido é o que aparece
onde antes se lia "Meu": na coluna Rateio da fatura, no "Quem paga" da importação, nos
seletores de pessoa. Quem prefere ver o próprio nome, ou "Casa", ou "Mim", escreve ali.

**O e-mail não é editável**: ele é o seu login, e mostrado só como texto. Trocá-lo aqui
deixaria a ficha divergente da conta.

A ficha também **não pode ser excluída** — apagá-la deixaria você sem contraparte e
quebraria os saldos onde você aparece. E não tem botão de **Fechamento**: acertar contas
consigo mesmo não é uma operação que exista.

## Excluir

Pede confirmação, e o aviso já diz qual dos dois casos abaixo é o seu.

O comportamento depende do que existe:

| Situação                                        | O que acontece                                                  |
| ----------------------------------------------- | --------------------------------------------------------------- |
| A pessoa **não tem** nenhuma conta ligada a ela | É apagada de verdade                                            |
| A pessoa **já aparece** em alguma dívida        | É anonimizada: o nome vira "Pessoa excluída" e os valores ficam |

A anonimização parece meio-termo, mas é o único caminho correto. Apagar de verdade quem
aparece num saldo faria você deixar de ter aquele valor a receber **sem ninguém ter pago** —
o sistema estaria mudando o seu saldo para esconder um nome.

## Quem vê essas pessoas

Só você. Sua lista é sua, e ninguém mais tem acesso a ela.

> **Responsabilidade:** ao cadastrar terceiros, você está guardando dados pessoais de alguém
> que não aceitou os termos deste sistema. Cadastre apenas pessoas com quem você de fato
> tem contas, e informe-as se elas perguntarem. Os detalhes estão na
> [Política de Privacidade](../Docs/legal/privacidade-v1.md).

## A cor de cada pessoa

Toda pessoa recebe uma cor ao ser cadastrada, e ela aparece como um ponto ao lado do nome —
na lista de pessoas, na fatura, no rateio, nos participantes e nos seletores da importação.

Serve para reconhecer quem é quem **sem ler**: numa fatura de trinta linhas, a cor responde
"de quem é isso?" antes de o olho chegar no nome.

A cor é escolhida pelo sistema, girando uma paleta de 24 pela ordem de cadastro — duas
pessoas cadastradas em seguida nunca saem com a mesma. O campo é opcional de propósito:
registrar alguém não deveria exigir decidir uma cor.

### Trocar a cor depois

Toque no **lápis** ao lado da pessoa. Além da cor, dá para corrigir nome, e-mail e WhatsApp —
na sua própria ficha, apelido, WhatsApp e cor, e o e-mail só como texto. Na ficha de **outro
membro da casa**, só a cor: nome e WhatsApp são da conta dele.

Você escolhe entre as 24 cores da paleta ou usa o **seletor de cor livre**, ao lado da
paleta, para qualquer cor. Mexer no seletor já escolhe — não precisa clicar em mais nada.

A cor nova aparece na hora em toda parte: fatura, rateio, participantes e importação.
