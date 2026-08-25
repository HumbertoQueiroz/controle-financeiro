# 2. Dashboard e orçamento do mês

## Dashboard

É a tela inicial, e responde a pergunta que se faz ao abrir o app: **como está este mês?**

Ela reúne, em uma tela:

| Seção              | O que mostra                                                  |
| ------------------ | ------------------------------------------------------------- |
| **Os dois saldos** | Realizado (o que já se moveu) e previsto (se tudo acontecer)  |
| **A pagar**        | O que falta pagar, um bloco por forma de pagamento            |
| **A receber**      | O que falta entrar, separando o que depende de cobrar alguém  |
| **Por categoria**  | Em que **você** gastou, e de onde veio o que entrou           |
| **Participantes**  | Quem deve a você e a quem você deve, com a cor de cada pessoa |

Cada bloco tem um **ver na lista** no rodapé, e ele leva o mês e o recorte junto: a lista
que abre soma exatamente o número que estava no bloco. Se os dois não batessem, um dos dois
estaria mentindo.

### Realizado e previsto em cada bloco

Além do total em aberto, cada bloco de a pagar e de a receber mostra dois números menores:
**realizado** (o que já se moveu) e **previsto** (tudo que vence no mês).

Eles existem porque parte do mês pode ser **estimativa**: uma assinatura de streaming
lançada como recorrente do cartão já aparece no previsto antes de a fatura chegar. Um número
só faria você ler como cobrança confirmada o que ainda é previsão — e é justamente essa
diferença que decide se dá para contar com o dinheiro.

### A seção de a receber

Vem depois de a pagar, com o total no título e dois blocos dentro:

- **A receber** — o que não depende de ninguém: salário, reembolso, venda.
- **A receber por participante** — o que depende de cobrar alguém.

Separados porque são coisas diferentes de fazer. Cobrar de um amigo é uma conversa; o salário
cai sozinho. Num número só, você não saberia quanto do mês está na mão de terceiros.

### Por categoria mostra só o seu gasto

A compra do cartão que você rateou conta aqui **apenas a sua parte**. Os R$ 100 de mercado
que foram metade do Bruno pesam R$ 50 na sua categoria de mercado.

É o que a pergunta pede: "em que **eu** gastei". Contar a compra inteira inflaria a categoria
com a feira de outra pessoa, e seu limite de mercado estouraria por um gasto que não é seu.

Para ver o movimento completo do cartão, use o controle na
[tela de categorias](14-categorias-e-contas.md).

### Participantes com a cor de cada um

A seção de participantes mostra o ponto colorido de cada pessoa, a mesma cor que ela tem na
fatura, no rateio e na lista de pessoas. É o que permite reconhecer quem é quem sem ler.

> **Cada forma de pagamento tem seu bloco**, e eles não se sobrepõem: dinheiro, vale
> alimentação, cartão de crédito e permuta. Somados, dão o total da seção — nada contado
> duas vezes, nada de fora.
>
> São separados porque cada um sai de um bolso diferente: o vale só paga o que ele aceita, a
> permuta não move dinheiro nenhum e o cartão só vira dinheiro quando a fatura vence.
> Juntá-los num único "caixa" diria que saiu da sua conta um valor que nunca saiu.

### O mês que abre

Até o dia **5**, o dashboard abre no mês corrente. **A partir do dia 6, ele abre no mês
seguinte** — e o mesmo vale para o mês da fatura na tela de importação.

É o ponto do mês em que a fatura já venceu e o salário já entrou: dali em diante você está
planejando o mês que vem, não conferindo o que acabou. As setas continuam levando a qualquer
mês.

> As outras telas — a pagar, a receber, categorias, participantes — continuam abrindo no mês
> do calendário. Elas respondem sobre um mês específico, não sobre "o mês em que estou
> mexendo".

## Orçamento do mês

Em **Mais → Orçamento do mês**. É onde se confere, lançamento por lançamento, de onde os
números do dashboard vieram.

## Navegar entre os meses

As setas no topo levam ao mês anterior e ao seguinte. O mês corrente é o que abre.

## Os dois saldos

| Saldo         | O que considera                    | Para que serve                            |
| ------------- | ---------------------------------- | ----------------------------------------- |
| **Previsto**  | Tudo que vence no mês, pago ou não | "Quanto vou ter no fim do mês?"           |
| **Realizado** | Só o que já teve baixa             | "Quanto de fato entrou e saiu até agora?" |

Os dois aparecem lado a lado de propósito. Mostrar só um esconderia metade da resposta:
o previsto sozinho não diz o que já aconteceu, e o realizado sozinho não diz o que ainda
vem.

O sinal acompanha a cor sempre — **+** para positivo e **−** para negativo — para quem não
distingue verde de vermelho não depender da cor para entender.

## O aviso de atraso

Se houver contas vencidas e ainda sem baixa, aparece uma faixa no topo com a quantidade.
Tocar nela leva direto para as contas a pagar.

É o número que merece destaque, porque é o único que exige ação hoje.

## Entradas e saídas

Cada bloco mostra três números:

| Número           | O que é               |
| ---------------- | --------------------- |
| **Previsto**     | Tudo que vence no mês |
| **Já realizado** | O que já teve baixa   |
| **Em aberto**    | O que falta acontecer |

Abaixo vem a lista dos lançamentos, com as mesmas ações das telas de contas: **dar baixa**,
**estornar** e **excluir**. Você não precisa sair daqui para acertar uma conta.

O link **Ver todas** leva à tela completa daquele lado, onde há filtros e o botão de lançar.

## Qual mês uma conta pertence

Pelo **vencimento**, não pela baixa.

Uma conta que venceu em agosto e você pagou em setembro continua no orçamento de agosto —
foi ali que ela foi assumida. O que ela faz em setembro é entrar no **saldo realizado**
daquele mês, porque foi quando o dinheiro se moveu.

Se você procurar uma conta paga e não a encontrar no mês em que pagou, procure no mês em
que ela venceu.

## De onde vêm os lançamentos

O orçamento reúne tudo, independentemente de onde veio:

| Origem         | Como chegou aqui                                              |
| -------------- | ------------------------------------------------------------- |
| **Avulso**     | Você lançou à mão                                             |
| **Recorrente** | Gerado por um cadastro que se repete todo mês, como o salário |
| **Fatura**     | A fatura do cartão, com o total daquele mês                   |
| **Repasse**    | Um gasto do cartão que você marcou como de outra pessoa       |
| **Rateio**     | Sua parte numa despesa de grupo                               |

Os recorrentes são criados automaticamente ao abrir o mês. Você não precisa lançar o
salário todo mês — basta cadastrá-lo uma vez.
