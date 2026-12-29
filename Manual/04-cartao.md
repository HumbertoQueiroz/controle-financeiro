# 4. Cartão de crédito

## Cadastrar um cartão

Em **Cartões**, toque em **Novo cartão**.

| Campo                    | Observação                                            |
| ------------------------ | ----------------------------------------------------- |
| **Nome**                 | Como você chama o cartão: "Nubank", "Cartão do banco" |
| **Bandeira**             | Opcional                                              |
| **4 últimos dígitos**    | Opcional, para diferenciar dois cartões parecidos     |
| **Dia de fechamento**    | O dia em que a fatura fecha                           |
| **Dia de vencimento**    | O dia em que a fatura vence                           |
| **Cor**                  | Opcional. Em branco, o sistema escolhe                |
| **Cartão compartilhado** | Marque se outras pessoas usam este cartão             |

A **cor** aparece como um ponto ao lado do cartão na lista e no dashboard. Serve ao mesmo que
a cor das pessoas: reconhecer qual cartão é qual sem ler o nome inteiro. O sistema gira uma
paleta de 24 pela ordem de cadastro, então dois cartões cadastrados em seguida nunca saem
iguais.

> **Segurança:** o sistema guarda **apenas os quatro últimos dígitos**. Número completo, CVV
> e validade não existem em campo nenhum, nem em log. Não há como um vazamento daqui virar
> fraude no seu cartão.

## Quanto ainda dá para gastar

No cadastro do cartão há um campo **Limite**, opcional. Preenchido, a lista de cartões e a tela
de cada um passam a mostrar:

- **Fatura atual** — o valor da fatura do mês, em destaque, sempre. É a conta que você vai
  pagar. Se houver assinatura projetada, ela aparece logo abaixo como "+ previsto". Se o
  cartão ainda não tem fatura importada para o mês, a fatura atual aparece **zerada**, com o
  aviso de que falta importar a fatura — a tela não mostra uma fatura de mês passado no lugar.
- **Em aberto** — o que ficou sem pagar de faturas **anteriores** à atual, com o mês da fatura
  quando é só uma. A linha só aparece quando há algo atrasado.
- **Em parcelas a vencer** — o que já está contratado e vai ser cobrado nos próximos meses.
- **Disponível** — o limite menos tudo o que o banco já cobrou e você não pagou, ou seja, a
  fatura atual mais o que está em aberto. A barra mostra quanto do limite isso representa.

Se a fatura do mês passado ficou sem baixa, ela aparece em "em aberto" e continua tomando
limite. Dar a baixa nela devolve o limite.

O limite total não é repetido nessas telas; ele está no cadastro do cartão.

O **gasto** conta o que o banco já cobrou e você ainda não pagou. Na fatura atual, as
parcelas do mês já entram: elas são parte da conta que você vai pagar.

As **parcelas a vencer** são as dos meses seguintes. Não são gasto deste mês, mas **tomam
limite**: o banco reserva a compra parcelada inteira e devolve o limite conforme cada parcela
é paga. Por isso o **disponível** é o limite menos o gasto **e** menos as parcelas a vencer —
a mesma conta do app do banco.

A barra tem duas cores: uma para o **gasto** e outra para as **parcelas a vencer**; o que sobra
do trilho é o disponível. No computador, passar o mouse sobre a barra mostra a legenda, com a
cor de cada parte e o valor. No celular, os mesmos números estão na linha logo abaixo.

A assinatura projetada (ainda não cobrada) não toma limite: o banco nem a cobrou.

Pagar a fatura devolve o limite. Estourar mostra **quanto passou**, em vermelho, em vez de
parar no zero.

Sem limite cadastrado o app simplesmente não fala de limite — cadastrar um cartão não precisa
de uma ida ao app do banco.

### De quem é o que está tomado

Num cartão compartilhado, abaixo do limite aparece **quanto é de cada pessoa — você inclusive**,
do maior para o menor, com a cor de cada uma. A sua linha vem em destaque. Na lista de cartões,
isso vira uma segunda linha compacta, com a bolinha colorida, o nome e o valor de cada um.

São duas perguntas diferentes: o limite diz quanto ainda dá para gastar, e a divisão diz de
quem é o que já foi. R$ 3.029,62 em faturas abertas das quais R$ 2.800 são de outra pessoa não
aperta o seu mês, e o número sozinho não conta isso.

Os valores são as **cotas** de cada um, os mesmos do fechamento dela. A fatura quitada sai da
divisão junto com o limite: paga, ela deixa de tomar crédito de todo mundo.

Cartão que ninguém dividiu não ganha lista — um item só para dizer que é todo seu é ruído.

## Editar um cartão

Toque no **lápis** ao lado do cartão na lista. Todos os campos do cadastro podem ser
corrigidos, mais um:

| Campo             | Observação                                                    |
| ----------------- | ------------------------------------------------------------- |
| **Cartão em uso** | Desmarque para aposentar o cartão sem perder o histórico dele |

Não há exclusão de cartão, e é de propósito: apagá-lo levaria junto as faturas, os
lançamentos e os parcelamentos. Um cartão fora de uso fica marcado como **Inativo** e sai da
frente, com tudo que passou por ele preservado.

> **Mudar o dia de fechamento ou o de vencimento reajusta as faturas ainda em aberto.** As
> fechadas e as pagas ficam como estão — a data delas é o que de fato aconteceu, e reescrever
> o passado para combinar com uma configuração de hoje falsificaria o histórico.

### Quem usa este cartão

Na edição do cartão aparece a lista das outras pessoas da casa. Quem tem compra repassada
no seu cartão vê só o nome dele e quanto gastou — nunca as compras dos outros. Para cada
pessoa, você decide se ela também vê:

- **Mostrar vencimento** — o dia em que a fatura vence. Sem ele, a pessoa vê só o mês;
- **Mostrar limite disponível** — quanto ainda dá para gastar no cartão.

Cada chave vale na hora, sem precisar tocar em Salvar, e só você, titular do cartão, vê e
muda essas liberações. Detalhes em [Família](15-familia.md#compras-no-cartão-de-outra-pessoa-da-casa).

### Por que o dia de fechamento importa

É ele que decide em qual fatura cada compra entra. **Compra feita depois do fechamento vai
para a fatura seguinte.**

Se seu cartão fecha dia 25, a compra do dia 28 de agosto aparece na fatura de **setembro**.
É a regra de todo cartão, e a que mais confunde quem confere o extrato — o sistema aplica
essa regra sozinho ao importar.

### O que muda num cartão compartilhado

Nada nas regras: qualquer gasto, em qualquer cartão, pode ser marcado como de outra pessoa.
A marca serve para você lembrar, e para a tela de classificação tratar a separação de
responsáveis como o caso comum daquele cartão.

## Ver as faturas

Toque no cartão. Cada fatura mostra o mês, a situação (**em aberto**, **fechada** ou
**paga**), a **data de fechamento**, a **data de vencimento** e o total.

Tocar numa fatura abre os lançamentos dela.

Cada fatura mostra **dois valores**: o **confirmado**, em destaque, e o **previsto** logo
abaixo, menor.

Confirmado é tudo com que você já pode contar: as compras que apareceram no extrato **e as
parcelas futuras dos parcelamentos**. A parcela 4/10 do sofá ainda não veio em extrato
nenhum, mas foi contratada — ela vai ser cobrada, naquele valor, e tratá-la como dúvida seria
subestimar a fatura do mês que vem.

Previsto é o que ainda é **aposta**: a assinatura recorrente projetada. O corte de cabelo do
mês que vem pode não acontecer, ou não ser pago no cartão — e é essa diferença que decide se
dá para contar com o dinheiro.

O previsto some quando não há nenhum.

### A ordem da lista

A **próxima fatura** vem sozinha no topo, em destaque. É a pergunta que traz alguém a esta
tela: quanto vou pagar agora.

Qual é ela depende de **Configurações → Datas**. No automático (o padrão), é a primeira
fatura que **ainda não venceu**: cada cartão vira para a seguinte no dia depois do
vencimento dele. Em "mês atual" ou "próximo mês", é a fatura daquele mês.

Abaixo dela, duas seções, cada uma dizendo quantas faturas guarda:

- **Próximas faturas** — os meses à frente, do mais próximo ao mais distante. Nasce fechada.
- **Faturas anteriores** — o histórico, da mais recente para trás. **Nasce aberta**: uma
  fatura que ainda aparece aqui em aberto é, quase sempre, a que ficou sem o pagamento
  importado, e isso é o oposto de detalhe a esconder.

Não havendo fatura no mês do destaque, ele fica com a mais próxima à frente; não havendo
nenhuma à frente, com a mais recente que existir.

## Importar a fatura

Toque em **Importar fatura**. A importação tem três etapas, e **nada é gravado antes de você
confirmar**.

### Etapa 1 — o arquivo

| Campo                 | Observação                                                                  |
| --------------------- | --------------------------------------------------------------------------- |
| **Cartão**            | Já vem selecionado. A opção **+ Cadastrar cartão…** cria um novo aqui mesmo |
| **Mês da fatura**     | **Todos** os lançamentos do arquivo entram nesta fatura                     |
| **Arquivo da fatura** | O arquivo baixado do seu banco, em **CSV** ou **OFX**                       |

O cadastro de cartão na hora existe para o caminho não travar: baixar a fatura, abrir a
importação e descobrir que precisa sair para cadastrar o cartão faria você recomeçar.

> **CSV ou OFX, tanto faz.** Os dois trazem os mesmos lançamentos, e o sistema os reconhece
> como iguais: dá para importar o OFX no meio do mês e o CSV no fim, ou o contrário, sem
> nada duplicar. Use o que o seu banco oferecer — alguns só exportam um dos dois.
>
> O OFX precisa ser o da **fatura do cartão**. O OFX da conta corrente é recusado, porque
> importado aqui cada Pix e cada salário entraria como gasto.

### Etapa 2 — conferir e classificar

O sistema lê o arquivo e mostra o que encontrou, separado em seções que abrem e fecham.

**O que precisa da sua decisão já vem aberto**; o que é só informação vem fechado, com a
quantidade e o total ao lado. Toque no título para abrir.

Ao final, o **Resumo**, com dois números lado a lado:

- **Total do arquivo** — a soma das quatro seções. É o que se compara com o valor que o banco
  imprime no topo da fatura.
- **Como a fatura fica** — o que já está gravado nesta fatura mais o que vai entrar agora.

Batendo, o sistema diz "a fatura vai bater com o arquivo". Divergindo, os dois números ficam
**vermelhos** e aparece a diferença.

### Como as faturas são nomeadas

Uma fatura tem **dois** meses, e o app diz os dois: `Venc. novembro · ref. outubro de 2026`.

- **Vencimento** é o mês em que você **paga**. É por ele que a fatura é nomeada, como o banco
  faz: a que você paga em setembro é "a fatura de setembro".
- **Referência** é o mês em que ela **fecha** — o das compras.

Eles quase nunca são o mesmo. Um cartão que fecha dia 30 e vence dia 6 fecha a fatura de
setembro em **30/08** e cobra em **06/09** — o fechamento vem no mês anterior. Só um cartão
cujo dia de fechamento vem **antes** do de vencimento (fecha dia 9, vence dia 10) tem os dois
no mesmo mês, e aí o app mostra um mês só.

Na importação, o mês que você escolhe é o de **referência**, e embaixo do campo o app diz em
que mês aquela fatura vence.

### "Este arquivo parece ser a fatura de outro mês"

O extrato não diz de que fatura ele é. A data da compra não serve — o de novembro traz compras
de outubro — e o nome do arquivo é a data em que você o baixou. Quem sabe são as **parcelas**:
se o sistema já projetou a parcela 6 de um parcelamento para novembro, um extrato que traz a
parcela 6 é o de novembro.

Quando as parcelas conhecidas do arquivo discordam do mês que você escolheu, aparece um aviso
com um botão para **reler o mesmo arquivo no mês certo** — sem precisar escolher o arquivo de
novo.

Seguir mesmo assim é permitido: o aviso diz o que acontece se você seguir. As parcelas ficam
onde já estão, e a fatura escolhida recebe só o resto — foi isso que gerou uma "diferença de
R$ 1.054,34 a menos na fatura" que não era erro nenhum, só o mês trocado.

O sistema só opina quando a **maioria** das parcelas concorda. Uma sozinha discordando é mais
provavelmente um parcelamento cadastrado com o mês de início errado do que o extrato inteiro
no lugar errado.

> **Antes de investigar uma divergência, confira se está importando o extrato mais novo.** O
> banco reexporta a fatura várias vezes ao longo do mês, e um arquivo de ontem soma diferente
> do que o aplicativo mostra hoje — compras novas, estornos e correções de centavo entram
> entre uma exportação e outra. Baixar de novo resolve a maioria dos casos.

#### Quando a diferença é de verdade

Duas coisas explicam quase toda divergência real, e o sistema mostra as duas:

- **"N compras tiveram a data ou o valor corrigidos pelo banco"** — o banco lança a compra
  como pendente numa data e a reexporta com outra quando ela liquida, às vezes acertando
  centavos. O sistema reconhece que é a mesma compra e **atualiza** a que já está lá, em vez
  de lançar duas vezes. Não há nada a fazer: é só o aviso de que a fatura não vai crescer o
  tanto que a lista de novidades sugere.
- **"N na fatura e fora deste arquivo"** — o que está gravado na fatura e não veio no arquivo.
  Quase sempre é uma compra que o banco **cancelou** e removeu do extrato. Confira e apague
  pela tela da fatura, se for o caso.

**A importação nunca apaga nada por conta própria.** Um extrato parcial, ou o do cartão
errado, destruiria a fatura inteira se pudesse — quem decide o que sai é você.

Uma parcela que o extrato traz mas que o sistema colocou em outra fatura vira uma nota abaixo
do resumo, dizendo quantas são e quanto somam. Ela conta no total do arquivo e não nesta
fatura, e é isso que a nota explica.

#### Novos lançamentos

As compras avulsas que ainda não estão nesta fatura. Para cada uma:

- **Quem paga** — o padrão é o seu apelido, **Eu** de fábrica e trocável em
  [Pessoas](#seu-apelido-e-sua-cor). Escolha a pessoa quando o gasto foi de outra pessoa,
  ou use **+ Cadastrar pessoa…** para criar na hora, sem sair da tela.
- **Ratear** — ao lado de "Quem paga", quando a compra foi dividida entre **várias** pessoas.
  Abre o mesmo painel de rateio da fatura: dividir igual ou digitar valores. Com o rateio
  lançado, o "Quem paga" único sai de cena — uma compra dividida entre três não tem um
  responsável, tem três cotas. **Editar rateio** volta ao painel; desfazê-lo lá traz o
  "Quem paga" de volta.
- **Fatura** — vem preenchida com o mês que você escolheu na tela anterior, para todas as
  linhas. Se você trocar a de alguma, o rótulo avisa **"difere do mês escolhido"**.
- **Categoria** — em que se gastou. Opcional, e é aqui que vale a pena: duas semanas depois,
  "PG \*IFD" não diz nada a ninguém. Falta uma categoria? **+ Cadastrar categoria…** cria na
  hora: abre uma janela própria (tela cheia no celular) com nome e cor opcional, e ao salvar
  a categoria já fica escolhida, sem perder o que você já classificou.

Ao lado de **Quem paga** e de **Categoria** aparece um ponto com a cor de quem está
escolhido — a mesma cor que você vê na fatura, no rateio e na lista de pessoas. É o que
permite conferir trinta linhas de relance, sem ler cada nome.

Se você já classificou uma compra com a mesma descrição, a categoria dela **já vem
escolhida**. Quem classificou "Uber" uma vez não deveria decidir de novo todo mês.

#### Já importados antes

As linhas que já estão nesta fatura, de uma importação anterior. **Não serão duplicadas.**

Vem fechada, mostrando quantas são e quanto somam. É o que responde "por que o total de
novos lançamentos é menor que o do extrato".

> **O banco às vezes muda a data de uma compra** entre um extrato e o outro: ela sai como
> pendente num dia e, quando liquida, reaparece em outro. O sistema reconhece que é a mesma
> compra e **corrige a data** em vez de lançar de novo — o resultado da importação diz quantas
> foram assim.
>
> Isso só acontece quando a conta não fecha: se o extrato traz três compras iguais e a fatura
> tem três, nada é mexido. Duas compras iguais de dias diferentes continuam sendo duas.

> **Compra de 30 de julho no extrato de agosto é normal**, e entra na fatura de agosto — foi
> nela que o banco a colocou, por ter sido feita depois do fechamento. O sistema não
> recalcula isso: o arquivo que você baixou **é** a fatura daquele mês.

Marcar alguém como responsável faz duas coisas ao mesmo tempo: a dívida com o cartão
continua sendo sua, e o valor vira uma **conta a receber daquela pessoa**. As duas coexistem
porque as duas são verdade — você deve ao banco, e ela deve a você.

#### Novos parcelamentos

As compras parceladas que aparecem pela primeira vez. Além de quem paga e da categoria, a
linha mostra quantas parcelas serão criadas.

**Ao confirmar, todas as parcelas restantes são lançadas nas faturas futuras.** Uma compra
em 10 vezes na parcela 3 cria as parcelas de 3 a 10, cada uma no seu mês. É o que faz o
compromisso inteiro aparecer no seu orçamento, em vez de surgir como surpresa a cada mês.

#### Parcelamentos anteriores

Parcelas de compras que o sistema já conhece. **Não serão lançadas de novo** — elas já
foram criadas quando o parcelamento apareceu pela primeira vez.

Mas elas não são ignoradas: ao confirmar, a parcela deixa de ser **previsto** e passa a
**realizado**, com a data e o valor que o banco de fato cobrou. Quando o parcelamento entrou,
o sistema escreveu nos meses seguintes o que esperava ser cobrado; o extrato é a cobrança de
verdade, e é ele que vale. Se o banco cobrou R$ 66,15 onde a previsão dizia R$ 66,13, a
parcela passa a valer R$ 66,15.

Esta seção existe para você entender por que aquelas linhas do extrato não aparecem entre as
novidades. Sem ela, pareceria que o sistema perdeu parte do arquivo.

#### Pagamento da fatura anterior

Se o arquivo tiver a linha de pagamento, ela aparece aqui — e vai para o **mês anterior**.

> **O pagamento no extrato de agosto quitou a fatura de julho.** É assim em todo cartão: a
> cobrança só acontece depois de o ciclo fechar. Ele é a única linha do arquivo que pertence
> a outro mês.

Você escolhe o que fazer com ela:

| Escolha                           | Quando usar                                                  |
| --------------------------------- | ------------------------------------------------------------ |
| **Abater da fatura de \<mês\>**   | A fatura anterior está no sistema e em aberto                |
| **Ignorar este pagamento**        | A fatura anterior é de antes de você usar o sistema          |
| **Registrar como saldo anterior** | Você quer o saldo da conta certo, mesmo sem o detalhe do mês |

Na **primeira importação** de um cartão a fatura anterior nunca existe, e a tela avisa
disso. A escolha já vem em "ignorar", que é a única que não inventa dado nenhum.

**Registrar como saldo anterior** cria a fatura que falta com um único lançamento do valor
pago, já quitado. Serve para o dinheiro que saiu da sua conta aparecer em algum lugar — sem
isso, o saldo do app fica alto naquele valor para sempre. O que ela não faz: reconstruir o
mês. Você terá o total, não o que foi gasto. E se você pagou só parte da fatura, o valor
registrado fica menor que a fatura real.

Um pagamento **maior do que falta na fatura** é recusado com aviso. Quase sempre significa
que ele foi para o mês errado.

### O aviso de divergência

Só aparece quando **você** manda alguma linha para outro mês. Ao confirmar, o sistema
**recusa e avisa**, dizendo quantas linhas e para qual mês.

O botão muda para **Confirmar mesmo assim**. Se a troca foi proposital, confirme. Se não,
volte e corrija a fatura das linhas marcadas.

O aviso existe porque mandar um lançamento para outro mês é decisão de peso, e sem ele o
problema só apareceria quando o total da fatura não batesse com o do banco.

### Etapa 3 — o resultado

Mostra o que aconteceu:

| Número                                    | Significado                                                                                                                  |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **Lançamentos novos**                     | Entraram agora                                                                                                               |
| **Já existiam**                           | Reconhecidos e não duplicados                                                                                                |
| **Corrigidos pelo banco**                 | Data ou valor que o banco mudou depois de exportar                                                                           |
| **Parcelas que deixaram de ser previsto** | Confirmadas por este extrato                                                                                                 |
| **Parcelamentos criados**                 | Com a quantidade de parcelas geradas                                                                                         |
| **Pagamentos registrados**                | Baixas na fatura anterior                                                                                                    |
| **Apagados por não constarem do extrato** | O que você marcou na conferência                                                                                             |
| **Faturas anteriores criadas**            | Pelo "registrar como saldo anterior"                                                                                         |
| **Pagamentos ignorados**                  | Por escolha sua, ou fatura não aberta                                                                                        |
| **Faturas afetadas**                      | Cada mês tocado, com o mesmo valor da lista de faturas e, abaixo, o "+ previsto" (assinatura que o extrato ainda não trouxe) |

## Quando a fatura fica paga

A fatura vira **Paga** assim que você dá baixa no título dela em contas a pagar. Não precisa
fazer mais nada na tela do cartão.

Baixa **parcial** não muda o status: enquanto faltar valor, a fatura segue **Em aberto**.
Estornar a baixa devolve a fatura para aberta.

## O valor que aparece em contas a pagar

A fatura vira um título em **Contas a pagar**, e ele mostra dois números — os mesmos da lista
de faturas do cartão:

- em cima, **o que o banco vai cobrar**;
- abaixo, **"+ X previsto"**, quando ainda há assinatura projetada naquele mês.

**Depois que o extrato daquela fatura é importado, o previsto sai do título.** Se você tem
uma assinatura de R$ 40,00 projetada em setembro e o extrato do banco fechou sem ela, o
título passa a cobrar só o que veio no extrato. A linha continua aparecendo na fatura como
previsto — ela não some, só deixa de ser dívida daquele mês.

Isso existe para o título **quitar**. Antes, a fatura pedia R$ 3.636,73, o banco cobrava
R$ 3.596,73, e o pagamento deixava R$ 40,00 em aberto para sempre — a fatura nunca ficava
paga.

Enquanto o extrato não chega, o previsto continua no título: é o que faz o compromisso do mês
que vem aparecer no seu orçamento em vez de surgir como surpresa. A **parcela** de um
parcelamento nunca sai do título, com extrato ou sem: ela já foi contratada e vai ser cobrada.

## Realizados e previstos, em seções separadas

Ao abrir uma fatura, o **resumo no topo** repete os mesmos números da lista de faturas:
confirmado, previsto e o total que os dois formam.

Abaixo dele, a fatura mostra dois blocos, cada um com o próprio total:

- **Confirmados** — as compras do extrato e as parcelas já contratadas.
- **Previstos** — as assinaturas projetadas para aquele mês.

A separação não é "veio no extrato ou não", é **"posso deixar de pagar isso?"**. A parcela do
mês que vem não veio no extrato e mesmo assim é certa; a assinatura projetada é a aposta de
que o mês repete o passado. Os previstos entram no total da fatura para o orçamento não ser
surpreendido, mas são o único pedaço que ainda pode mudar.

O total de cada bloco é o que faz a separação valer: sem ele, saber quanto da fatura é
previsão exigiria somar as linhas à mão — que é justamente a conta que se quer fazer com o
extrato ao lado.

Quando o extrato chega, a linha projetada — parcela ou assinatura — **vira** a linha real,
com o valor de verdade. Ela não é lançada duas vezes.

## Filtrar a fatura

Uma fatura de sessenta linhas responde mal a "quanto o Bruno me deve neste mês" e a "quanto
foi de mercado". Acima do resumo há duas linhas de filtros:

- **Quem paga** — uma opção por pessoa, com a cor de cada uma. **Você** é a primeira delas,
  com o seu apelido: pega o que ninguém dividiu **e** a sua metade do que foi dividido. A
  compra repassada por inteiro fica de fora — passou pelo seu cartão, mas não é gasto seu.
- **Categoria** — uma opção por categoria usada nesta fatura, mais **Sem categoria** para o
  que ainda falta classificar.

Os dois se combinam: "Bruno" com "Mercado" mostra só as compras de mercado que ele divide
com você.

**Com filtro ligado, o resumo do topo passa a falar do recorte** e diz quantos lançamentos de
quantos estão à mostra. O total da fatura inteira ficaria parado enquanto a lista encolhe, e
é assim que se lê um número errado.

**Com uma pessoa escolhida, o resumo soma a parte dela** — não o valor cheio das compras em
que ela aparece. Uma compra de R$ 100 dividida meio a meio conta R$ 50 para ela. É esse o
número que bate com o **fechamento** dessa pessoa; somar o cheio dava um total maior que o
acerto, sem nada na tela explicando a diferença.

As opções saem da **própria fatura**: uma pessoa que não aparece em nenhum lançamento dela
não vira filtro, porque só teria como esvaziar a tela.

**Em "Todos", o quadro Por participante** mostra abaixo do resumo a parte de cada um — a sua e
a de cada pessoa —, respeitando o filtro de categoria se houver um. Tocar num nome liga o
filtro daquela pessoa.

## Excluir um lançamento da fatura

> **Apagar uma linha marcada como previsto** — a assinatura projetada — vale só para aquele
> mês. A recorrência continua, e o mês seguinte volta a ser projetado. É o jeito de dizer
> "esta assinatura não foi cobrada nesta fatura".

Cada linha da fatura tem um ícone de lixeira. Ele apaga **aquela linha só** — serve para a
cobrança indevida ou para a duplicidade que o extrato trouxe de um jeito que o sistema não
reconheceu.

Antes de excluir, a tela pergunta e diz o que vai acontecer: a linha some da fatura, o **total
é recalculado** e as **cobranças de rateio que ela gerou são canceladas** — quem ia te
reembolsar deixa de dever aquilo.

> **Uma linha errada não obriga mais a desfazer a importação inteira**, que levava junto a
> categoria e o rateio de todas as outras compras.

Não dá para desfazer, mas a próxima importação do mesmo extrato traz a linha de volta. E há um
caso recusado: quando **alguém já pagou a cota** daquele rateio. Estorne o pagamento antes.

## Desfazer uma importação

Na página do cartão, abaixo das faturas, fica a lista de **Importações** — o arquivo, a data
e quantos lançamentos entraram. O ícone de lixeira desfaz.

Excluir uma importação apaga **o que ela criou**: os lançamentos, as parcelas que ela
projetou nas faturas seguintes e o pagamento que ela registrou. As faturas são recalculadas,
e as que ficarem sem nenhum lançamento saem da lista.

> **As outras importações continuam como estão.** Se você importou agosto e depois setembro,
> desfazer agosto não leva setembro junto.

Um caso é recusado: quando **alguém já pagou uma cota do rateio** daquela importação. Apagar o
título sumiria com o registro de um dinheiro que trocou de mãos. Estorne o pagamento antes.

## Importar a mesma fatura várias vezes

Pode, e é o uso esperado: importe no meio do mês e de novo no fim.

O sistema reconhece o que já entrou e acrescenta só o que é novo. Duas compras iguais no
mesmo dia — dois cafés de R$ 12 — continuam sendo duas: elas não são confundidas uma com a
outra.

## Quando foi a última importação

Na lista de cartões e na página do cartão, uma etiqueta mostra **"Importado em"** com a data
e a hora da última fatura importada (CSV ou OFX), no horário do seu aparelho. Quem usa o
cartão de outra pessoa da casa vê a mesma etiqueta em **Cartões que você usa**.

Ela responde se os números do cartão são de hoje ou de semanas atrás. Se o cartão nunca teve
fatura importada, a etiqueta diz **"Nenhuma importação"**. Desfazer a última importação faz a
etiqueta voltar para a anterior.

## Dar um apelido ao fornecedor

O extrato traz "PG \*BAREXEMPLO 04" e você quer ler "Bar Exemplo". Na fatura, toque no nome do
lançamento e escreva o apelido.

**Vale para todas as compras daquele lugar**, passadas e futuras — o apelido é do fornecedor,
não da linha. A descrição do banco continua embaixo, em letra menor: é ela que aparece no
extrato, e sem ela a conferência ficaria impossível.

Apelido vazio volta a mostrar só a descrição original. Variação de espaço e maiúscula não
cria fornecedor novo: "UBER TRIP" e "Uber Trip" são o mesmo.

### A classificação aprende com o valor

Quando você classifica uma compra, o sistema guarda o par **fornecedor + valor**. Na próxima
importação, uma compra parecida já vem classificada — e a linha diz por quê.

> **No mesmo bar, R$ 10 é o refrigerante de sempre e R$ 180 é o jantar de aniversário.** Por
> isso a sugestão olha o valor, e não só o nome: se ela desse a mesma categoria às duas, você
> desmarcaria uma — e sugestão que se desmarca é pior que nenhuma.

Valores contam como "parecidos" quando diferem menos de 25% ou de R$ 3, o que for maior.
Também vem sugerido **quem pagou** compras parecidas ali.

Se preferir, defina uma **categoria padrão** para o fornecedor: ela vale quando nenhuma compra
de valor parecido diz outra coisa.

## Corrigir a categoria de um lançamento

A fatura tem uma coluna **Categoria**, e ela é editável: toque nela e escolha outra. Serve
para o que a importação classificou errado ou deixou sem categoria — sem isso, corrigir um
"Outros" exigiria reimportar a fatura inteira.

A coluna também é a resposta de "em que este mês foi gasto": categoria em branco não entra em
gráfico nem em limite, e uma fatura cheia de "Sem categoria" faz o orçamento mentir.

## Ratear um gasto entre pessoas

Dá para ratear em dois momentos: **na importação**, pelo botão **Ratear** ao lado de "Quem
paga", ou **depois**, na fatura. É o mesmo painel e a mesma conta nos dois lugares.

Na fatura, toque em **Quem paga** no lançamento. Dois modos:

| Modo                | Quando usar                                      |
| ------------------- | ------------------------------------------------ |
| **Dividir igual**   | A pizza entre quatro. O sistema faz a conta      |
| **Digitar valores** | As partes são diferentes e só você sabe quanto é |

Em **Quem divide**, toque nos nomes. O selecionado ganha borda e fundo destacados — é a linha
inteira que responde ao toque, não uma caixinha ao lado dela.

**Você aparece na lista junto dos outros**, com o seu apelido. Selecionado, R$ 30 entre você e
dois amigos dá R$ 10 para cada e só os R$ 20 deles viram cobrança. Desmarcando o seu nome, a
compra inteira é deles — o presente que você comprou pelos três.

No modo de digitar valores o seu nome não é clicável: a sua parte é **o que sobra** depois das
cotas, e não um valor que se digita. Se as cotas somam a compra inteira, sua parte é zero.

> **A sua parte nunca é uma cobrança.** Ninguém deve a si mesmo. O painel mostra a soma das
> cotas e a sua parte lado a lado, para você conferir antes de confirmar.

O sistema recusa cotas que somem **mais** que a compra: o excedente não existe.

**Repassar** é o nome quando uma pessoa só fica com a compra inteira e a sua parte é zero: o
painel vira "Repassar a compra" e o botão, "Repassar para Diene". A conta é a mesma do rateio;
muda só o nome, porque ninguém está dividindo nada.

### Compra parcelada: a divisão vale para as parcelas que vêm

Dividir ou repassar uma parcela na fatura vale também para as **parcelas futuras** da mesma
compra, as que ainda são projeção. Repassar a 2/3 para a Diene repassa a 3/3 também, e ela
passa a dever as duas, cada uma no mês dela. Desfazer a divisão desfaz nas futuras.

As parcelas que já vieram em extrato não mudam: cada fatura já cobrada fica como está, e se
quiser dividi-las de outro jeito, divida cada uma. Parcela futura com pagamento registrado
também não muda.

**Desfazer** desmarca todos e cancela as cobranças. O cancelamento não apaga o registro — se
já houve pagamento parcial, apagar sumiria com o dinheiro que trocou de mãos.

**Estorno não pode ser rateado.** Estorno é crédito, não gasto: ratear um valor negativo
criaria cobranças invertidas, com a outra pessoa tendo a receber por uma compra que não fez.
