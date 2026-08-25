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

Cada fatura mostra **dois valores**: o que já foi lançado, em destaque, e o previsto logo
abaixo, menor.

O total sozinho mentia por omissão nos meses à frente. A fatura de dezembro é quase toda
parcela futura, e um número grande dava a entender que o cartão já cobrou aquilo — quem
confere com o extrato do banco precisa saber qual das duas partes comparar.

O previsto some quando não há nenhum.

### A ordem da lista

A **próxima fatura** vem sozinha no topo, em destaque. É a pergunta que traz alguém a esta
tela: quanto vou pagar agora.

Abaixo dela, duas seções que **nascem fechadas**, cada uma dizendo quantas faturas guarda:

- **Próximas faturas** — os meses à frente, do mais próximo ao mais distante.
- **Faturas antigas** — o histórico, da mais recente para trás.

> **Uma fatura vencida e não paga é a próxima fatura**, e aparece no destaque mesmo que já
> exista a do mês seguinte. Ela é o que você tem de pagar primeiro; esconder no histórico
> para dar destaque à do mês que vem seria mostrar a conta errada.

Com o cartão em dia — todas pagas —, o destaque fica com a última fatura fechada.

## Importar a fatura

Toque em **Importar CSV**. A importação tem três etapas, e **nada é gravado antes de você
confirmar**.

### Etapa 1 — o arquivo

| Campo             | Observação                                                                  |
| ----------------- | --------------------------------------------------------------------------- |
| **Cartão**        | Já vem selecionado. A opção **+ Cadastrar cartão…** cria um novo aqui mesmo |
| **Mês da fatura** | **Todos** os lançamentos do arquivo entram nesta fatura                     |
| **Arquivo CSV**   | O arquivo baixado do seu banco                                              |

O cadastro de cartão na hora existe para o caminho não travar: baixar a fatura, abrir a
importação e descobrir que precisa sair para cadastrar o cartão faria você recomeçar.

### Etapa 2 — conferir e classificar

O sistema lê o arquivo e mostra o que encontrou, separado em seções que abrem e fecham.

**O que precisa da sua decisão já vem aberto**; o que é só informação vem fechado, com a
quantidade e o total ao lado. Toque no título para abrir.

Ao final, o **Resumo**: quanto soma cada seção e quanto a fatura vai ficar. É o número para
conferir com o extrato do banco antes de confirmar.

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
  hora, sem sair da tela e sem perder o que você já classificou.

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

Esta seção existe só para você entender por que aquelas linhas do extrato não estão sendo
importadas. Sem ela, pareceria que o sistema perdeu parte do arquivo.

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

| Número                         | Significado                           |
| ------------------------------ | ------------------------------------- |
| **Lançamentos novos**          | Entraram agora                        |
| **Já existiam**                | Reconhecidos e não duplicados         |
| **Parcelamentos criados**      | Com a quantidade de parcelas geradas  |
| **Pagamentos registrados**     | Baixas na fatura anterior             |
| **Faturas anteriores criadas** | Pelo "registrar como saldo anterior"  |
| **Pagamentos ignorados**       | Por escolha sua, ou fatura não aberta |
| **Faturas afetadas**           | Cada mês tocado e o total dele        |

## Realizados e previstos, em seções separadas

Ao abrir uma fatura, o **resumo no topo** repete os mesmos números da lista de faturas: já
lançado, previsto e o total que os dois formam.

Abaixo dele, a fatura mostra dois blocos, cada um com o próprio total:

- **Já lançados no cartão** — as compras que apareceram no extrato.
- **Previstos** — parcelas futuras e assinaturas recorrentes que ainda não chegaram no
  extrato.

Os previstos entram no total da fatura de propósito, para o orçamento não ser surpreendido
pela parcela do mês que vem. Mas eles **não foram cobrados ainda**: numa lista só, a fatura
parecia cobrar hoje o que só vai cobrar depois, e conferir contra o extrato do banco dava uma
diferença sem explicação na tela.

O total de cada bloco é o que faz a separação valer: sem ele, saber quanto da fatura é
previsão exigiria somar as linhas à mão — que é justamente a conta que se quer fazer com o
extrato ao lado.

Quando o extrato chega, a linha prevista **vira** a linha real, com o valor de verdade. Ela
não é lançada duas vezes.

## Excluir um lançamento da fatura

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

Na fatura, toque na coluna **Rateio** do lançamento. Dois modos:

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

**Desfazer** desmarca todos e cancela as cobranças. O cancelamento não apaga o registro — se
já houve pagamento parcial, apagar sumiria com o dinheiro que trocou de mãos.

**Estorno não pode ser rateado.** Estorno é crédito, não gasto: ratear um valor negativo
criaria cobranças invertidas, com a outra pessoa tendo a receber por uma compra que não fez.
