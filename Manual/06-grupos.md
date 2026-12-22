# 6. Grupos e rateio

Para dividir as contas de um rolê: um paga a carne, outro as bebidas, e no fim do mês o
sistema resolve quem paga quem.

## Criar um grupo

Em **Mais → Grupos**, toque em **Novo grupo** e dê um nome (até 80 caracteres).

Criar e mexer em grupos, rolês e despesas é para quem **edita** a casa (dono ou editor).
Colaborador e leitor veem os grupos, os rolês, o saldo e os fechamentos, mas a tela não mostra
**Novo grupo**, **Adicionar**, **Novo rolê**, **Nova despesa**, a lixeira nem o botão de
fechar o mês.

**Você já entra no grupo automaticamente.** Um grupo sem quem o criou faria a sua despesa
não entrar no rateio, e o saldo fecharia errado na primeira conta.

## Adicionar participantes

Dentro do grupo, em **Participantes**, toque em **Adicionar** e escolha uma pessoa da sua
lista.

Se a pessoa ainda não estiver cadastrada, crie-a antes em **Mais → Pessoas**. Ela **não
precisa ter conta** no sistema para participar: o amigo do rolê entra na conta sem precisar
se cadastrar em lugar nenhum.

> Não é possível remover quem já participou de alguma despesa. A remoção apagaria a cota
> dela e o saldo de todo mundo mudaria retroativamente, sem ninguém ter pago nada.

## Criar um rolê

Um rolê é o evento onde as despesas aconteceram: o churrasco, a viagem, o aniversário.

| Campo    | Observação                                   |
| -------- | -------------------------------------------- |
| **Nome** | "Churrasco", "Praia" — até 80 caracteres     |
| **Data** | **É ela que define em que mês o rolê entra** |

Lançar hoje uma conta do mês passado é normal — coloque a data do rolê, e ele entra no mês
certo.

Se algo for recusado (nome curto demais, data inválida), o motivo aparece junto do campo e o
painel continua aberto. Tocar duas vezes em **Criar** cria um rolê só.

## Lançar uma despesa

Dentro do rolê, toque em **Nova despesa**.

| Campo                  | Observação                                    |
| ---------------------- | --------------------------------------------- |
| **Descrição**          | "Carne", "Bebidas" — até 120 caracteres       |
| **Valor**              | O total gasto                                 |
| **Quem pagou**         | Quem desembolsou na hora                      |
| **Forma de pagamento** | Dinheiro, permuta, vale alimentação ou cartão |

Sem informar mais nada, a despesa é dividida **entre todos os participantes** do grupo — o
caso mais comum. Cada um passa a dever a sua parte a quem pagou; quem pagou não deve nada a
si mesmo.

**Você precisa estar na despesa**: ter pago, ou estar entre quem divide. O grupo é da casa,
mas a dívida que a despesa cria vai para as contas de quem está nela — lançar uma despesa
só entre outras pessoas criaria uma dívida no nome de alguém que nem ficou sabendo. A
despesa paga por um amigo sem conta continua possível, desde que você esteja na divisão.

### Os centavos que não fecham

R$ 10,00 entre 3 pessoas vira **3,34 / 3,33 / 3,33**, e a soma volta a ser exatamente
10,00.

Se o sistema simplesmente arredondasse para baixo, daria 9,99 e o grupo ficaria devendo um
centavo a ninguém — para sempre, e crescendo a cada conta.

## Excluir uma despesa

Toque no ícone de lixeira. Só **quem lançou** a despesa a exclui, e só **antes** de algo
dela ter pagamento — inclusive o acerto pendente de quem já fechou a parte dele. Depois,
apagar sumiria com o registro de um dinheiro que já trocou de mãos; o sistema avisa para
**estornar o pagamento antes**.

As despesas lançadas antes de o sistema guardar quem lançou podem ser excluídas por quem está
nelas, desde que esteja também em todas as dívidas dela que envolvem outra pessoa com conta.

## Fechar o mês

Na seção **Fechamento do mês**, escolha o mês. Com o campo vazio, a tela pede **"Escolha um
mês para ver o fechamento"**; mês sem despesa diz **"Nenhuma despesa em …"**. A tela mostra,
**sem gravar nada**:

### O saldo de cada um

Quanto a pessoa desembolsou **menos** a soma das cotas dela.

Exemplo, com total de R$ 210,00 e cota de R$ 70,00 cada:

| Participante | Pagou  | Deveria | Saldo      |
| ------------ | ------ | ------- | ---------- |
| Ana          | 150,00 | 70,00   | **+80,00** |
| Bruno        | 60,00  | 70,00   | −10,00     |
| Carla        | 0,00   | 70,00   | −70,00     |

Quem pagou pelos outros tem a receber **a diferença**, não o valor cheio que colocou — é o
que o "abater" significa na prática.

### Para acertar

O plano de pagamentos, já compensado: **quem paga quem, e quanto**.

No exemplo acima, sem compensação seriam quatro cobranças; com ela são duas, ambas para a
Ana. Num grupo de cinco pessoas com contas cruzadas, a diferença é entre quatro pagamentos e
quatorze — e ninguém executa quatorze.

### Confirmar

Abaixo do plano, uma linha diz quantas contas fechar agora quita (as suas) e quantas ficam
para os outros participantes. Quando há contas de outros em aberto, o botão vira **Fechar a
minha parte de …**; quando tudo o que está aberto é seu, é só **Fechar …**. Se não houver nada
seu em aberto no mês, o botão não aparece.

O botão pede confirmação, dizendo o que vai acontecer: as **suas** dívidas do mês são
quitadas pelo plano acima. Tocar duas vezes em **Fechar mês** fecha uma vez só; se outro
membro fechou antes ou algo mudou no mês, a confirmação mostra o motivo e o saldo da tela é
recalculado.

**Cada um quita o que é seu.** Fechar quita só as contas do grupo em que você está — o que
você deve e o que tem a receber — e as dívidas entre amigos sem conta nas despesas que você
lançou. As contas entre outros membros da casa ficam abertas até cada um fechar a sua parte;
a tela diz quantas foram quitadas e quantas continuam em aberto. O mês fica **fechado** quando
não sobra nenhuma.

A quitação é registrada como um pagamento de **acerto** em cada conta: aparece em
**Pagamentos** e pode ser desfeita com **Estornar baixa**, como qualquer baixa. Se você
**deve** a outro membro com conta, o acerto fica pendente até ele confirmar (ou fechar a parte
dele, que confirma o que estava pendente).

Depois de quitadas, as dívidas individuais daquele mês saem das listas de abertas — foram
absorvidas pelas transferências. Mantê-las abertas cobraria duas vezes.

Depois de fechado por inteiro, o mês não fecha de novo — a não ser que volte a ter conta em
aberto: estornar um acerto ou lançar uma despesa nova num rolê daquele mês reabre o mês
(ele passa a aparecer como **Parcial**), e quem está na conta aberta fecha de novo. Se você
já fechou a sua parte e só espera o outro membro confirmar o acerto, o botão de fechar não
aparece para você; quando ele confirma o último acerto, o mês fica fechado.

### Fechamentos anteriores

Logo abaixo, a lista dos meses já fechados no grupo. Cada um tem o selo **Fechado** (com a
data) ou **Parcial**, quando alguém já fechou a própria parte e ainda falta a de outros
participantes.

## O que acontece com as contas do grupo

Cada cota vira uma conta normal: aparece nas suas telas de **a receber** e **a pagar**, e no
**orçamento do mês**, junto com o resto. Não há uma "carteira do grupo" separada — é o mesmo
dinheiro.
