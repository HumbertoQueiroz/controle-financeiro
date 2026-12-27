# 2. Dashboard e orçamento do mês

## Dashboard

É a tela inicial, e responde a pergunta que se faz ao abrir o app: **como está este mês?**

Ela reúne, em uma tela:

| Seção                | O que mostra                                                  |
| -------------------- | ------------------------------------------------------------- |
| **Os quatro saldos** | Realizado, só meu, previsto e com estimativas                 |
| **A pagar**          | O que falta pagar, um bloco por forma de pagamento            |
| **A receber**        | O que falta entrar, separando o que depende de cobrar alguém  |
| **Por categoria**    | Em que **você** gastou, e de onde veio o que entrou           |
| **Participantes**    | Quem deve a você e a quem você deve, com a cor de cada pessoa |

Cada bloco tem um **ver na lista** no rodapé, e ele leva o mês e o recorte junto: a lista
que abre soma exatamente o número que estava no bloco. Se os dois não batessem, um dos dois
estaria mentindo.

### Baixado e total do mês em cada bloco

Além do total em aberto, cada bloco de a pagar e de a receber mostra dois números menores:
**baixado** (o que já se moveu) e **total do mês** (tudo que vence nele, pago ou não).

> Esses dois já se chamaram "realizado" e "previsto". O nome mudou porque as mesmas duas
> palavras significam **outra coisa na fatura**: lá, realizado é o que veio no extrato e
> previsto é a assinatura ainda não cobrada. Ver "Realizado R$ 0,00" no bloco de cartão fazia
> concluir que a fatura estava zerada, quando o que estava zerado era o pagamento dela.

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

Você escolhe em **Mais → Configurações**, aba **Datas**. Vale para o dashboard, a pagar, a
receber, orçamento, categorias, participantes, fechamento e cartões:

| Opção                            | Em que mês as telas abrem                                                                                                                                                                                                                              |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Automático (mês de trabalho)** | O padrão. As telas do mês abrem no mês seguinte **depois do 5º dia útil** (segunda a sexta; feriados não contam). Cada cartão vira para a fatura seguinte **depois do vencimento dele**, e o mês da importação segue o vencimento do cartão escolhido. |
| **Mês atual**                    | Sempre no mês do calendário.                                                                                                                                                                                                                           |
| **Próximo mês**                  | Sempre no mês seguinte ao do calendário.                                                                                                                                                                                                               |

O automático existe porque, passado o 5º dia útil, o salário já entrou e as contas do mês
já venceram: dali em diante você está planejando o mês que vem. As setas continuam levando a
qualquer mês; a opção só muda o ponto de partida. A escolha fica guardada neste aparelho.

### Escolher o que aparece

Em **Mais → Configurações**, aba **Dashboard**, cada card de saldo e cada seção (aviso de
atrasados, A pagar, A receber, Por categoria, Participantes) tem uma chave de liga/desliga.
Embaixo de cada chave, um texto curto diz o que entra no cálculo daquele item.

Tudo começa ligado. Pelo menos um item fica sempre ligado: com um só restando, a chave dele
não desliga, para o Dashboard nunca abrir vazio. A escolha fica guardada **neste aparelho**
— no celular e no computador você escolhe separadamente.

## Orçamento do mês

Em **Mais → Orçamento do mês**. É onde se confere, lançamento por lançamento, de onde os
números do dashboard vieram.

## Navegar entre os meses

As setas no topo levam ao mês anterior e ao seguinte. O mês corrente é o que abre.

## Os quatro saldos

| Saldo               | O que considera                                                | Para que serve                            |
| ------------------- | -------------------------------------------------------------- | ----------------------------------------- |
| **Realizado**       | Só o que já teve baixa                                         | "Quanto de fato entrou e saiu até agora?" |
| **Só meu**          | O mês sem o que é de terceiros, dos dois lados                 | "Quanto disso é meu de verdade?"          |
| **Previsto**        | Tudo que vence no mês, contando só o que o cartão já confirmou | "Com o que dá para contar?"               |
| **Com estimativas** | O mesmo, somando as assinaturas ainda não cobradas             | "E se tudo que está previsto acontecer?"  |

Eles aparecem lado a lado de propósito, do mais firme para o mais incerto, e **cada um muda
uma coisa só** em relação ao anterior. É isso que permite compará-los: um cartão que mudasse
dois eixos de uma vez viraria um número solto no meio dos outros.

### Só meu

Duas coisas saem da conta:

- **Nas saídas**, a fatura do cartão entra sem a parte que você rateou. O resto — aluguel,
  assinatura, o que você lançou à mão — continua inteiro, porque já é seu. Uma fatura de
  R$ 3.596,73 com R$ 700 repassados pesa R$ 2.896,73 aqui.
- **Nas entradas**, sai tudo que tem uma **pessoa** do outro lado: o repasse do cartão e o
  acerto do rolê. Não é dinheiro novo entrando, é dinheiro seu voltando. Sobra o salário, a
  venda, o reembolso da empresa.

Sem esse cartão, o mesmo dinheiro inflava os dois lados: a fatura inteira na saída e o
repasse na entrada.

> **A lista de contas a pagar continua mostrando a fatura pelo valor cheio**, com a sua parte
> em letra menor embaixo. É o valor cheio que o banco cobra e que a baixa registra — trocá-lo
> pela sua parte faria a tela prometer um número ao lado de um botão que paga outro.

### De onde vem cada número

**Toque em qualquer um dos quatro cards** para ver a lista dos lançamentos que o formam,
separada em entradas e saídas.

A lista mostra **quanto cada lançamento pesa naquele card**, e não o valor cheio dele. Uma
fatura de R$ 4.000,00 com R$ 2.800,00 repassados aparece como R$ 1.200,00 no **Só meu** — com
o valor cheio em letra menor embaixo, para o número não parecer errado.

Lançamento que não pesa nada naquele card não aparece: um salário não entra nas saídas, e uma
conta sem baixa não entra no **Saldo realizado**.

No rodapé há **Exportar para Excel**. O arquivo sai em `.csv`, que o Excel abre direto, com
uma coluna para o valor que entra na conta e outra para o valor cheio do título — dá para
somar e filtrar na planilha sem reformatar nada.

### Os dois previstos

Diferem em uma coisa só: a assinatura de cartão que ainda não apareceu em extrato. O primeiro
a ignora, o segundo a soma. Um número só obrigava a escolher qual das duas perguntas o app
responde — somada em silêncio, a estimativa vira cobrança confirmada aos seus olhos;
escondida, o mês parece mais folgado do que é.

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
