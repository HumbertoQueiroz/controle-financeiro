# Cartão, importação e parcelamento

## O cartão

Além de nome, bandeira e os quatro últimos dígitos, o cartão tem **dia de fechamento** e
**dia de vencimento**, e a marca de **compartilhado**.

O compartilhado não muda regra nenhuma — todo lançamento sempre pôde ser repassado. Ele
diz à tela de classificação que separar responsáveis é o caso comum naquele cartão, e não
a exceção.

## O total da fatura tem duas naturezas

`totalRealizado` e `totalPrevisto`, que somados dão `total`. O primeiro é o que apareceu em
extrato; o segundo são as linhas `projected` — parcelas futuras e assinaturas recorrentes.

As duas entram no total de propósito, para o orçamento não ser surpreendido pela parcela do
mês que vem. Mas um número só faz ler como cobrança confirmada o que ainda pode mudar, e a
fatura de dezembro é quase toda previsão.

`somasPorNatureza` resolve com um `groupBy` por `(invoiceId, projected)` para a lista inteira:
a tela do cartão mostra doze meses de uma vez, e somar por fatura seriam doze idas ao banco
para desenhar uma lista.

O `lancamentoDaFaturaSchema` expõe `projetado` pelo mesmo motivo — sem ele a tela não teria
como separar as seções, e a parcela do mês que vem apareceria junto das compras já cobradas.

## A fatura tem duas datas

`closingDate` e `dueDate`. O fechamento é o que decide em qual fatura uma compra entra:
**compra feita depois do fechamento vai para a fatura seguinte**. É a regra de todo cartão
e a que mais confunde quem confere o extrato, porque a compra do dia 28 aparece na fatura
do mês que vem.

## Importação em duas fases

### Fase 1 — prévia

`POST /cartoes/:id/importacoes/previa` (multipart). Lê o arquivo e devolve o que encontrou,
**sem gravar nada**.

O cartão é escolhido antes, e pode ser cadastrado ali mesmo. Sem isso, o caminho trava: a
pessoa baixa a fatura, abre a importação e descobre que precisa sair para cadastrar o
cartão — voltando tendo de recomeçar.

A resposta vem separada em grupos, que são as seções da tela:

| Grupo                     | O que é                                   | Nasce   | O que se faz                         |
| ------------------------- | ----------------------------------------- | ------- | ------------------------------------ |
| `lancamentos`             | Compras avulsas novas                     | aberto  | Responsável, categoria e fatura      |
| `lancamentosConhecidos`   | Compras que já estão nesta fatura         | fechado | Nada — o banco as descarta           |
| `novosParcelamentos`      | Parceladas que aparecem pela primeira vez | aberto  | Idem, e as parcelas seguintes nascem |
| `parcelamentosAnteriores` | Parcelas de compras já conhecidas         | fechado | Nada — serão ignoradas               |
| `pagamentos`              | O pagamento da fatura anterior            | aberto  | Escolher o que fazer com ele         |

**O que exige decisão nasce aberto; o que é só informação nasce fechado.** Um extrato de
trinta linhas com tudo aberto empurra o botão de confirmar para fora da tela, e o que
precisa de atenção se perde no meio do que já está resolvido. Fechada, a seção continua
dizendo quantas linhas e quanto somam — que é a informação pela qual alguém a abriria.

As duas seções de "já conhecido" existem para a pessoa **entender por que aquelas linhas
não estão sendo lançadas**. Silêncio ali pareceria que o sistema perdeu parte do extrato.

Ao fim, um **resumo** com o total de cada seção e o total da fatura. É a conta que se faz
com o extrato do banco ao lado; sem ela, a única forma de saber se a importação bate seria
confirmar e conferir depois — quando corrigir já custa apagar lançamento. O pagamento fica
**fora** do total, com a razão escrita: ele é da fatura anterior, e somá-lo daria um número
que não existe em extrato nenhum.

##### Os dois totais: o do arquivo e o da fatura

O resumo mostra **dois** números, e a ordem é deliberada. As quatro linhas da quebra somam
o **total do arquivo** — é ele que se compara com o valor que o banco imprime no topo da
fatura. Logo abaixo vem **como a fatura fica**, que é o outro lado: o que já está gravado
mais o que a confirmação vai inserir. Batendo, a linha é discreta; divergindo, os dois
números vão em vermelho com a diferença escrita.

Já foi um número só, e chamava-se "total da fatura" enquanto somava o arquivo. Quando a
conferência com o extrato entrou, a tela passou a mostrar **dois totais diferentes com o
mesmo nome** e nenhuma forma de saber qual era o certo — um contava o que já estava na
fatura e fora daquele arquivo, o outro não. A quebra soma o arquivo porque é o arquivo que
ela descreve; a fatura tem o seu próprio número, com o seu próprio rótulo.

Pelo mesmo motivo a linha de "parcelas já conhecidas" deixou de filtrar pelo mês: a parcela
que o extrato traz está no extrato, e escondê-la fazia a quebra não fechar com o total. As
que o sistema colocou em outra fatura viram uma nota abaixo, dizendo quantas e quanto.

##### A prévia refaz a reconciliação, sem gravar

`analisarArquivo` chama `reconciliarDatasCorrigidas` com o mesmo cartão, o mesmo mês e as
mesmas linhas que a confirmação vai usar — só que fora de transação e sem escrever nada.

Sem isso a tela mentia duas vezes na mesma divergência: contava o valor **inteiro** da compra
como se ela fosse entrar na fatura, quando a confirmação apenas atualiza a que já está lá, e
ainda listava a linha antiga em "na fatura e fora deste arquivo" — mandando apagar à mão
exatamente o que a confirmação ia acertar sozinha. Um alarme que acende para um problema que
não existe é o jeito mais rápido de ninguém mais olhar para ele.

Do lado do total, o que entra é a **diferença**: a linha reconciliada troca de valor, não é
somada de novo. A parcela conhecida entra pelo mesmo caminho, e a consulta do que está gravado
abre uma exceção ao `projected: false` para alcançar a projeção que **este arquivo confirma** —
sem ela, o total da fatura ignorava a parcela que o extrato traz e a divergência acendia todo
mês. `datasCorrigidas` agora também vem na prévia, e a tela diz quantas compras o
banco corrigiu — é o que explica por que a fatura não cresce o tanto que a lista de novidades
sugere.

##### A parcela projetada é confirmada pelo extrato do mês dela

A parcela futura nasce como **promessa**: quando o parcelamento entra, o sistema escreve nas
faturas seguintes o que espera ser cobrado, com o valor e o dia que se sabia na época. O
extrato do mês dela é a cobrança de verdade.

Isso não estava acontecendo. `parcelamentosAnteriores` era **só informação de tela**: chegava
o extrato do mês e nada mudava. Três consequências, todas silenciosas:

- a parcela ficava `projected` para sempre, e o **realizado** da fatura nunca a incluía;
- a conferência com o extrato acusava a mesma diferença **todo mês**, porque a linha estava
  no arquivo e fora do lado da fatura;
- o valor projetado nunca era corrigido — a parcela da `Farmacia Exemplo` seguia com
  R$ 66,13 depois de o banco cobrar R$ 66,15.

Agora as parcelas conhecidas viajam no payload da confirmação, e `confirmarImportacao`
**atualiza** a linha que já existe: data, valor, `projected: false` e `dedupeHash`. Nada é
inserido — a parcela já está lá.

A descrição também vem do extrato. A projeção é clonada da primeira parcela e carrega o
número dela, então a fatura de outubro exibia `Parcela 1/6` no meio de outubro.

**O casamento é por parcelamento, número da parcela e mês — e ainda assim devolve uma lista.**
`Mp *Lojinha - Parcela 4/6 R$ 86,15` e `Mp *Lojinha - Parcela 4/6 R$ 53,85` vieram no mesmo
extrato: duas compras diferentes, mesma descrição, mesmo total de parcelas. A fatura fica com
duas linhas de parcela 4. Com um alvo só, as duas linhas do arquivo apontavam para a mesma, a
segunda gravava por cima da primeira e a importação morria no único de `dedupeHash`.

**Qual parcelamento é o da linha.** Descrição e total de parcelas não bastam: uma compra nova
da mesma loja com o mesmo total (`Parcela 1/6` de R$ 190,55 ao lado de um `4/6` de R$ 86,15)
era casada com o plano antigo e ia para uma fatura passada, sobrescrevia o lançamento de outra
compra ou ficava sem lançamento — a fatura fechava abaixo do extrato. `acharParcelamento`
exige, além de descrição e total, **valor da parcela compatível** (5%, piso de 5 centavos) e,
entre os compatíveis, prefere o plano cuja parcela `n` cai no **mês escolhido** na importação.
O valor também compõe a chave única de `Installment` (migration `parcelamento_por_valor`);
sem ele, duas compras que começam no mesmo mês colidiam no mesmo plano. Linha sem plano
compatível é compra nova e projeta as parcelas seguintes.

O desempate é o **valor**, em duas passadas: a primeira só aceita valor idêntico, a segunda
distribui o que sobrou pelo mais próximo. Sem a passada exata, a linha de R$ 86,15 podia ficar
com a parcela de R$ 53,85 só por ter vindo antes no arquivo, e as duas trocavam de lugar.

##### A parcela cuja data mudou não é sobra

A parcela de um parcelamento antigo **não** passa pela reconciliação: ela já está projetada e
nenhuma linha nova ia entrar de qualquer forma. Mas o `dedupeHash` inclui a data, então
`Mp *Lojinha - Parcela 1/2` mudando de 21/08 para 22/08 fazia a parcela certa aparecer como
"fora do arquivo". Seguir o conselho da tela ali apagaria uma parcela real e furaria o
parcelamento inteiro.

`parearComOExtrato` resolve só isso: antes de montar a lista, casa cada órfão da fatura com
uma linha do arquivo do mesmo grupo, dentro da mesma tolerância de data e valor. Nada é
gravado — é uma verificação de exibição, e existe porque a lista dessa seção é um convite a
apagar lançamento.

#### O que já está na fatura

A separação usa **o mesmo `dedupeHash` que a gravação vai usar**, e não uma comparação por
descrição: qualquer critério diferente faria a tela prometer uma coisa e o banco fazer
outra — linha anunciada como nova que o `skipDuplicates` descarta, ou o contrário.

Os já conhecidos **vão junto na confirmação**, e o banco os descarta. Filtrá-los no cliente
faria a tela e a gravação usarem critérios diferentes para a mesma pergunta, e o contador
de "já existiam" do resultado deixaria de dizer a verdade.

##### Quando o banco corrige a data de uma compra

Caso real, observado em produção: o Nubank exporta a compra como **pendente** numa data e,
quando ela liquida, reexporta com outra. `Atacado Exemplo R$ 56,99` saiu como 21/08 num extrato e
como 22/08 no seguinte; `Mp *Lojinha - Parcela 1/2 R$ 80,00` fez o mesmo.

O `dedupeHash` inclui a data, então a segunda importação viu compra nova e lançou de novo — a
fatura ficou com o valor duas vezes. A dedupe não estava errada: ela não previa que o banco
corrigisse a data **depois** de já ter exportado a linha.

Como o CSV não traz id de transação, não há identidade estável para casar as duas. O que
sobra é heurística — e heurística em dinheiro precisa de trava.

**A trava é a contagem do próprio extrato.** `reconciliarDatasCorrigidas` só age num grupo
(mesma descrição normalizada, mesmo valor, mesma parcela) quando a fatura ficaria com **mais**
linhas daquele grupo do que o extrato tem. O extrato é a verdade sobre quantas vezes aquela
compra aconteceu: se a conta fecha, nada é tocado.

É isso que protege os quatro `Bar Exemplo R$ 11,00` de dias diferentes do mesmo extrato. Ele
traz quatro, a fatura ficaria com quatro, bate — e uma compra legitimamente repetida nunca é
engolida como se fosse correção de data.

**O valor também muda.** O banco acerta centavos ao liquidar: a mesma parcela da
`Farmacia Exemplo` saiu por R$ 66,13 e voltou por R$ 66,15. Por isso o grupo é formado por
descrição normalizada e parcela, **sem o valor** — com o valor na chave, a correção de
centavos criava dois grupos e nada casava.

Sobrando linhas dos dois lados, o pareamento exige **data próxima e valor próximo**: sete dias
e 1% do valor, com teto de R$ 5,00. A ordenação põe o par mais parecido primeiro, com a
diferença de valor desempatando antes da de data — o centavo acerta mais que o dia. Um ajuste
de liquidação move a compra por poucos dias e alguns centavos; o que estiver a duas semanas ou
a dez reais é outra compra.

Na gravação, o valor corrigido só desce até a **soma das cotas** do rateio: rateio maior que a
compra é estado inválido, e a correção de centavos não vale quebrar a conta de quem deve o
quê.

A decisão é do **conjunto**, então acontece antes do laço de inserção: olhando uma linha por
vez não há como saber se o grupo tem excedente. Casada, a linha **atualiza** a existente (data
e hash) em vez de inserir — apagar e criar perderia a categoria e o rateio já ajustados ali.

O resultado da importação ganhou `datasCorrigidas`. Reimportação que muda algo em silêncio é
o tipo de coisa que se descobre tarde, conferindo o total.

##### A ocorrência viaja da prévia até a gravação

`inserirLancamento` fixava `ocorrencia: 0`. Com isso os dois cafés de R$ 12 do mesmo dia —
o caso que a `ocorrencia` existe para resolver — tinham a mesma chave, e o `skipDuplicates`
descartava o segundo em silêncio. A pessoa perdia uma despesa real e só descobriria
conferindo o total.

O valor agora vai no payload da confirmação, e não é recalculado lá: recalcular seria
recalcular sobre uma lista que a tela pode ter reordenado, e a ordem no arquivo é
justamente o que define a ocorrência.

### Excluir o que a geração recria: `RecurrenceSkip`

Excluir a conta do mês de uma recorrência respondia `200` e não mudava nada: a linha sumia do
banco e voltava na abertura seguinte da tela. O mesmo acontecia com a assinatura projetada
dentro da fatura.

A causa é a mesma nos dois, e é a idempotência da geração. `gerarParcelasDoMes` não duplica o
salário porque o par `(recurrenceId, referenceMonth)` é único; `projetarNaFatura` não cobra a
Netflix duas vezes porque `(invoiceId, recurrenceId)` é único. Nos dois casos, **a linha é a
marca**. Apagar a linha apaga a marca, e a próxima passada recria tudo.

`RecurrenceSkip` é a marca que sobrevive à exclusão: um registro por `(recorrência, mês)`, e a
geração pula quem tem um. As duas exclusões gravam o pulo na mesma transação em que apagam a
linha — fora da transação haveria a janela em que a linha já não existe e o pulo ainda não.

**A marca é do par, não da recorrência.** Excluir a conta de agosto não encerra nada, e
setembro continua nascendo. Encerrar de vez é outra ação, na tela de recorrências, e
confundir as duas apagaria um compromisso inteiro no lugar de uma ocorrência.

Uma alternativa considerada e descartada: marcar a obrigação como `CANCELLED` em vez de
apagá-la. Funciona para a conta avulsa — a linha continua ocupando o par único e some das
listagens, que já filtram `CANCELLED` — mas não existe equivalente na `InvoiceEntry`, e ter um
mecanismo para cada metade do mesmo conceito é pior que uma tabela a mais.

### A fatura repartida na lista de contas

`partesDaFatura` traz a divisão pronta do servidor, com a linha do dono junto e ordenada do
maior para o menor. A soma das partes é sempre `valor`, e a linha do dono sai de
`valor − Σ cotas` — pode ser **negativa** num mês em que os estornos passam das compras dele,
e arredondar isso para zero esconderia o dinheiro que voltou.

Vem pronta e não montada na tela por dois motivos. A lista de contas não tem a fatura aberta
para somar as cotas por conta própria; e deixá-la inventar o próprio rótulo faria a mesma
pessoa aparecer com nomes diferentes em duas telas do mesmo app — o nome do dono sai da ficha
espelho, a mesma que o rateio e a tela de pessoas usam.

**A soma é por cota, igual ao fechamento.** Somar o valor cheio das compras em que a pessoa
aparece dá um número maior, e foi exatamente o erro do filtro por pessoa na tela da fatura: a
compra de R$ 100 dividida meio a meio pesava R$ 100 no filtro e R$ 50 no acerto.

#### O estorno é parte de quem pagou

O filtro "Eu" da fatura exigia parte **positiva**, e com isso derrubava os estornos junto com
as compras inteiramente repassadas. O total do filtro subia R$ 129,89 sobre o que a lista de
contas dizia — dois estornos de `Mp *Lojavirtual` que não entravam na conta de ninguém.

O corte certo é **diferente de zero**: parte zero é compra que não é sua, parte negativa é
dinheiro voltando para você. A aritmética do filtro saiu da página para
`features/cartao/filtro-da-fatura.ts` por causa disso — conta dentro de componente não tem
como ser testada, e foi uma conta que errou.

### O card e o detalhe dele somam pela mesma função

Os quatro cards de saldo somam coisas diferentes da mesma lista do mês. `contribuicaoDe`
(em `orcamento.service.ts`) devolve quanto **uma linha** pesa em **uma leitura**, e tanto o
total do card quanto a lista que o detalha saem dela.

Isso não é elegância: é a lição de três defeitos seguidos nesta área. O filtro por pessoa na
fatura somava valor cheio enquanto o fechamento somava cota; a lista de contas mostrava um
total e a tela da fatura outro. Duas contas para o mesmo número divergem no primeiro ajuste
que alguém fizer só de um lado, e aí nenhum dos dois merece confiança.

`GET /dashboard/saldos/:leitura` devolve as linhas com a **contribuição** de cada uma, mais o
`valorCheio` quando ele difere — sem ele, uma fatura de R$ 4.000 listada como R$ 1.200 parece
erro de conta. Linha que contribui zero fica de fora: um salário nas saídas do "só meu" só
ocuparia espaço dizendo R$ 0,00.

É rota própria, e não mais um campo no dashboard: são quatro leituras da mesma lista, e
compor as quatro em toda abertura da primeira tela do app seria pagar quatro vezes por um
detalhe que quase sempre ninguém abre.

### O saldo "só meu": o repasse conta uma vez, não duas

A fatura gera **uma** obrigação do valor cheio, e cada cota rateada gera **outra**, do
terceiro para o dono. As duas coexistem de propósito — o dono deve o cheio ao banco, e o
terceiro deve a cota ao dono — mas somadas numa mesma leitura do mês elas inflam os dois lados
com o mesmo dinheiro: a fatura inteira na saída e o repasse na entrada.

`saldoSoMeu` desfaz isso. Nas saídas, a obrigação de fatura entra por `valor − cotas`; nas
entradas, sai tudo que tem `contraparteId`. O critério das entradas é a **pessoa**, e não a
origem: um título lançado à mão contra o Bruno é tão reembolso quanto a cota de um rolê, e um
salário da "Empresa X" tem contraparte escrita e participante nenhum. É o mesmo corte que a
seção de a receber já usava para separar os dois blocos.

**As cotas são somadas pela `EntryShare`, e não pelas obrigações de repasse.** A cota é o dado
primário; a obrigação dela pode estar `CANCELLED` por um rateio desfeito, e somar as
obrigações traria de volta um repasse que já não existe.

`valorDeTerceiros` viaja no `lancamentoSchema` **fora** de `valor`. A lista de contas continua
mostrando a fatura pelo valor cheio, com a sua parte em letra menor embaixo: aquela linha é
onde fica o botão de dar baixa, e o número do topo tem de ser o que o banco cobra. Trocá-lo
pela parte descontada faria a tela prometer R$ 2.900 ao lado de um botão que registra o
pagamento de R$ 3.596.

O cartão usa a base **sem estimativas**, a mesma de `saldoPrevisto`. Cada cartão da fileira
muda um eixo em relação ao vizinho; somar as assinaturas projetadas aqui faria dois deles
variarem em dois eixos ao mesmo tempo e nenhuma comparação diria coisa alguma.

### A fatura que é só planejamento sai pela lista de contas

`excluir` recusava qualquer obrigação que não fosse `MANUAL` ou `RECURRENCE`, com "vem de
outra tela e precisa ser removido lá". Correto, e sem saída: a assinatura projetada num mês
que veio e passou sem cobrança nenhuma virava um título eterno na lista de contas a pagar,
marcado como atrasado, e o único caminho era a tela da fatura — três telas de distância de
onde o incômodo aparece.

A fatura em que **nenhuma** linha veio de extrato é planejamento, não dívida. Apagá-la pela
lista remove as projeções daquele mês, grava o pulo de cada recorrência e apaga a própria
fatura; as linhas somem por cascata. A obrigação é apagada **antes** da fatura, porque
`originId` não é chave estrangeira e a ordem inversa deixaria um título apontando para o vazio
se a segunda operação falhasse.

Com **uma** linha de extrato dentro, a recusa continua: apagar por ali destruiria compra de
verdade a partir de uma tela que não as mostra uma a uma. O `lancamentoSchema` ganhou
`removivel` para a tela saber a diferença sem replicar a regra — `editavel` não servia, porque
a fatura não se edita na lista mesmo quando pode ser apagada.

### A fatura acompanha a baixa do título dela

`sincronizarFatura` marca a fatura como `PAID` quando a obrigação dela está quitada — mas ela
roda quando a **fatura** muda: importação, edição de linha, exclusão. Nunca quando alguém dá
baixa no título. Quem pagava a fatura via a lista de contas a pagar limpar e a tela do cartão
seguir dizendo "Em aberto", até uma importação encostar nela por acaso.

A atualização passou a sair de `recalcularSituacao`, e não de `darBaixa`: este é o funil por
onde passam **todos** os caminhos que mudam a situação de um título — baixa, estorno,
confirmação de um pagamento declarado e remoção de um pagamento. Em qualquer outro lugar, um
deles ficaria de fora, e seria justamente o que ninguém testa.

O caminho de volta é do mesmo lugar: estornar a baixa devolve a fatura para aberta. Sem isso,
um estorno deixaria fatura marcada como paga sem pagamento nenhum — pior que o problema
original, porque some da lista de quem tem contas a pagar.

### O título da fatura cobra o que o banco cobra

A obrigação de uma fatura sai da soma das linhas dela, projetadas inclusive. Isso é
proposital enquanto **não há extrato**: a assinatura recorrente projetada é a melhor
informação disponível sobre o mês que vem, e deixá-la de fora faria o orçamento subestimar o
compromisso.

Chegado o extrato, ele passa a ser a verdade sobre o que o banco vai cobrar. Uma projeção que
ele não trouxe deixou de ser dívida — o corte de cabelo de R$ 40,00 não foi pago no cartão
naquele mês.

Não era diferença estética. A fatura de setembro pedia R$ 3.636,73 enquanto o banco cobrava
R$ 3.596,73, e pagar o que o banco cobra deixava o título em `PARTIAL` com R$ 40,00 em aberto
**para sempre**: ele nunca quitava, e a fatura nunca virava `PAID`.

**A data de fechamento não serve de sinal, e essa foi a segunda tentativa.** "Já passou do
fechamento" parece o critério certo — o ciclo acabou, o banco não vai cobrar mais nada ali —
mas é uma regra que depende do relógio sobre um valor que fica **gravado**: a obrigação
mudaria de significado com a virada do dia, sem nenhuma escrita que a recalculasse, e o mesmo
código daria respostas diferentes conforme a hora em que o teste roda. Pior, apagaria
justamente o que a projeção existe para fazer, que é pôr a assinatura do mês no orçamento
antes de o extrato existir — o teste que garante isso caiu na primeira execução.

Uma fatura sem extrato com assinatura projetada continua, portanto, gerando título. Se a
cobrança não vai acontecer, quem sabe é a pessoa, e apagar a linha projetada resolve — agora
que apagar de fato gruda.

`sincronizarFatura` desconta a estimativa do valor da obrigação quando a fatura já tem
extrato. O `invoice.total` **não** muda — a linha continua na fatura, como previsto, porque
ela não virou mentira: virou estimativa que não se confirmou naquele mês, e escondê-la não
ajudaria ninguém a entender isso.

**O sinal de "já chegou extrato" é ter ao menos uma linha não projetada**, que é o que
`projected: false` significa. `importBatchId` não serve, e foi o primeiro erro: a parcela
projetada nos meses seguintes nasce do lote da importação que criou o parcelamento e carrega
o id dele — a fatura de setembro parecia ter extrato por causa da parcela 4/10 lançada em
agosto.

O corte do que é estimativa é o mesmo da tela (`projected` **e** sem parcelamento). A parcela
futura é compromisso contratado e continua no título, tenha o extrato chegado ou não.

Na lista de contas a pagar, o título da fatura mostra os **mesmos dois números** da lista de
faturas do cartão: o que o banco cobra em cima, e "+ X previsto" abaixo (`valorPrevisto` no
`lancamentoSchema`). Um valor na tela de contas e outro ao abrir a fatura é o tipo de
divergência que faz alguém parar de confiar no sistema, mesmo quando os dois estão certos.

#### O limite: o que o banco já cobrou, e o que ainda vai cobrar

O app respondia "quanto eu devo" e não respondia "quanto ainda posso gastar" — a segunda era
uma coluna da planilha que a pessoa mantinha à mão.

`creditLimit` é **opcional**, e nulo esconde toda a leitura de limite na tela. Cadastrar um
cartão não pode exigir abrir o app do banco para conferir um número que não muda o
funcionamento de nada.

**Usado** é o que o banco já cobrou e ainda não recebeu: as linhas não projetadas das faturas
que não estão pagas, menos o `settledAmount` da obrigação de cada uma. O pago sai da obrigação
porque é ela que recebe baixa — a `Invoice` não tem pagamento, e ir buscar em `Payment` daria
um número que pode divergir do que a tela de contas mostra como baixado.

**Parcela futura e assinatura projetada ficam de fora do usado.** O banco não cobrou nenhuma
das duas, e o usado é o gasto do mês.

**`parcelasAVencer` é o outro lado**, e só conta parcela contratada (`projected` **com**
`installmentId`). A assinatura projetada não entra: ela pode nem ser cobrada, e somá-la
transformaria um palpite em compromisso.

**O disponível é `limite − usado − parcelasAVencer`.** Os bancos reservam a compra parcelada
inteira no limite e o devolvem parcela a parcela. A primeira versão deixava as parcelas a
vencer só ao lado do disponível, sem descontar, e o app mostrou R$ 4.438,42 livres num cartão
em que o banco dizia R$ 260,44 — a diferença eram justamente R$ 4.178,94 de parcelas. A barra
usa a mesma conta (`limite − disponível`), para as duas leituras não divergirem.

**O disponível pode ser negativo**, e é de propósito: cartão estourado é coisa que se precisa
ver, não arredondar para zero. A barra satura em 100% para não vazar do cartão, e é a cor que
conta que passou.

Fatura marcada como `PAID` não toma limite, mesmo que o pagamento registrado não bata
exatamente com o total: quem marcou disse que o banco recebeu.

### O mês de referência é o mês em que a fatura vence

`Invoice.referenceMonth` é o mês do **vencimento**, não o do fechamento. É como o banco chama
a fatura e como se fala dela: a que fecha em 30/08 e é paga em 06/09 é "a fatura de setembro".

Disso sai tudo o mais. O **vencimento** é o dia de vencimento dentro do mês de referência. O
**fechamento** vem antes: no mesmo mês quando o dia de fechamento é menor que o de vencimento
(`fecha 9, vence 10`), e no **mês anterior** quando não é (`fecha 30, vence 6`, o arranjo mais
comum). O empate — `fecha 10, vence 10` — recua junto: fechar e vencer no mesmo dia não daria
tempo de pagar o que acabou de entrar.

**Isto saiu errado duas vezes, e as duas valem registro.**

Na primeira, fechamento e vencimento eram os dois calculados no mês de referência, e a fatura
vencia **antes de fechar**: a de outubro fechava em 30/10 e "vencia" em 06/10. Ela entrava em
contas a pagar semanas antes de fechar, já marcada como atrasada.

Na segunda, a correção empurrou o **vencimento** para o mês seguinte. O invariante passava a
valer — vence depois de fechar — mas movia a metade errada, e o resultado contradizia o banco:
a fatura de setembro passava a vencer em outubro. Quem anda é o fechamento, para trás.

O sintoma das duas foi o mesmo e não bastava para distinguir: "vence antes de fechar" diz que
há um erro, não qual das duas datas está fora do lugar. Foi preciso alguém olhar uma fatura
real e dizer quando ela fechou.

`faturaDaCompra` foi apagada junto. Era código morto — definida e nunca chamada — e codificava
a convenção contrária, mandando a compra feita depois do fechamento para o mês seguinte
contado a partir do mês das compras.

#### "Venc. novembro · ref. outubro"#### "Venc. novembro · ref. outubro"

"Fatura de outubro" é ambíguo e as duas leituras convivem no app: quem pensa nas compras
entende outubro, quem pensa em pagar entende novembro. O extrato fecha num mês e o dinheiro
sai no outro.

`rotuloDaFatura` (em `apps/web/src/lib/utils.ts`) diz os dois. `mesDoFechamento` repete a regra
da API de propósito, e os dois lados têm teste: a alternativa seria a tela não saber nomear a
fatura **antes de ela existir** — e é justamente aí, na hora de escolher o mês da importação,
que a pessoa mais precisa saber de qual fatura se trata.

Fechando e vencendo no mesmo mês, o rótulo diz um mês só: repetir "outubro · ref. outubro"
seria dizer duas vezes a mesma coisa.

#### A parcela conhecida é a única linha que sabe de que mês o arquivo é

O mês da fatura vem da escolha da pessoa, e é a decisão certa — o arquivo baixado do banco
**é** a fatura daquele mês, e recalcular pela data da compra é o sistema discordar do extrato
que está importando. Mas escolher é errar de vez em quando, e o erro custava um extrato
inteiro na fatura errada, com um total que não fechava como único sinal.

`mesProvavel` é o contrapeso. Nenhuma linha do arquivo diz de que fatura ele é — a data da
compra não serve e o nome do arquivo é a data do download — **exceto a parcela de um
parcelamento já conhecido**: o sistema projetou a parcela 6 para novembro quando o
parcelamento entrou, então um extrato que traz a parcela 6 é o de novembro. É informação que
já está no banco, e não palpite sobre datas.

Só opina com **maioria** (`maioria * 2 >= total`) e quando discorda do mês escolhido. Uma
parcela sozinha destoando é mais provavelmente um parcelamento com `firstMonth` errado do que
o extrato inteiro no lugar errado, e mandar trocar o mês por causa dela seria pior que ficar
calado.

O aviso é da tela, não uma recusa: a gravação segue permitida no mês escolhido, com o que
acontece escrito ao lado. O botão relê **o mesmo arquivo** que ainda está no input, trocando
só o mês — mandar a pessoa voltar e reescolher o arquivo seria o mesmo que não avisar.

#### A fatura de cada linha é o mês escolhido na tela

Toda linha da prévia nasce no **mês que a pessoa escolheu antes de enviar o arquivo**. O mês
viaja no mesmo multipart do CSV, e é o único insumo dessa decisão.

Já foi diferente: a fatura de cada linha era recalculada a partir da data da compra e do dia
de fechamento do cartão. A regra parecia correta e produzia um resultado errado — o extrato
de agosto do Nubank traz as compras de 30 e 31 de julho, porque foi nele que elas caíram, e o
sistema mandava todas para julho e ainda avisava de uma divergência que ele mesmo tinha
inventado.

O erro de fundo era de autoridade: **o arquivo baixado do banco já é a fatura daquele mês**.
O banco fez o fechamento; recalcular é o sistema discordar do extrato que está importando, e
para isso ele teria de saber melhor que a instituição quando a compra entrou.

O seletor por linha continua ali para o caso raro de um arquivo misturar meses de verdade.
Aí a divergência é escolha de quem importa, não palpite do sistema — e é isso que o aviso da
fase 2 passou a significar.

#### A linha de pagamento é a exceção: ela é do mês anterior

O pagamento que aparece no extrato **quitou a fatura anterior**, nunca a que está sendo
importada. O cartão só cobra depois de fechar o ciclo, então o débito de 05/08 pagou julho.
É a única linha do arquivo que pertence a outro mês, e por isso `faturaSugerida` dela é
`somarMeses(mesSelecionado, -1)`.

Mandá-la para o mês escolhido produzia o pior resultado possível: um extrato de agosto com
R$ 956,29 em compras e um pagamento de R$ 2.613,30 quitava a fatura de agosto inteira, com o
dinheiro de julho. A fatura nascia paga e o excedente evaporava, porque `settledAmount` é
limitado ao valor devido.

Três regras vieram junto:

- **Pagamento não cria fatura.** Fatura nasce de lançamento. Criar aqui deixava para trás
  uma fatura vazia de R$ 0,00 no a pagar — a segunda passada de `sincronizarFatura` gerava
  a obrigação — e o pagamento sumia logo depois, por não haver a que se anexar.
- **Pagamento maior que o saldo em aberto é recusado**, com `excedenteAceito` liberando a
  gravação. Excesso é o sintoma de o pagamento ter ido para a fatura errada, e antes disso
  passava calado.
- **`excedenteAceito` é separado de `divergenciaAceita`.** Um flag só faria aceitar um
  alerta silenciar o outro, que a pessoa nunca chegou a ver.

##### Quando a fatura anterior não existe

É o caso da **primeira importação de todo cartão**: julho é de antes de a pessoa usar o
sistema. A linha vira uma escolha explícita na tela, com três ações:

| Ação             | O que faz                                                        |
| ---------------- | ---------------------------------------------------------------- |
| `IGNORAR`        | Descarta a linha. **Padrão** quando a fatura anterior não existe |
| `REGISTRAR`      | Abate da fatura de destino. Padrão quando ela existe             |
| `SALDO_ANTERIOR` | Cria a fatura que falta com um único lançamento do valor pago    |

Ignorar é o padrão porque é a única opção que não inventa dado nenhum. Mas nunca em
silêncio: o silêncio que o README pede é sobre fatura já fechada — caso conhecido e
repetido. Este acontece uma vez na vida do cartão, justamente na importação em que ninguém
ainda confia no sistema.

`SALDO_ANTERIOR` existe pelo caixa. O dinheiro saiu do banco de verdade, e ignorar deixa o
saldo da conta alto naquele valor para sempre — uma diferença que ninguém consegue explicar
meses depois. Ela cria a fatura com um lançamento chamado `Saldo anterior (não importado)`,
que nasce e morre no mesmo instante. O que ela **não** faz, e a tela diz: não reconstrói o
mês. Não há detalhe do que foi gasto, e se o pagamento foi parcial o total fica menor que a
fatura real. Por isso não é o padrão.

### Fase 2 — confirmação

`POST /cartoes/:id/importacoes` com o que foi classificado.

**A divergência é verificada antes de gravar.** Como toda linha nasce no mês escolhido,
divergir aqui só acontece quando **a pessoa trocou** a fatura de alguma delas na tela. A
gravação é recusada com a mensagem dizendo quantas e para qual mês, e a tela oferece
"confirmar mesmo assim".

O aviso continua valendo depois da mudança de regra: mandar um lançamento para outro mês é
decisão de peso, e o erro só apareceria quando o total da fatura não batesse com o do banco.
O que mudou é que ele nunca mais dispara por conta própria.

A idempotência continua garantida pelo banco — único em `(fatura, dedupeHash)` com
`skipDuplicates` —, então reimportar o mesmo arquivo depois de confirmar não duplica nada.

### Excluir um lançamento da fatura

`DELETE /faturas/lancamentos/:id`.

Sob `/faturas/` porque `DELETE /lancamentos/:id` já é o título a pagar/receber do módulo de
obrigações. São coisas diferentes — uma é linha de extrato, a outra é dívida — e o caminho
precisa dizer qual delas está sendo apagada.

Existe porque desfazer a importação inteira é caro demais para uma linha errada: leva junto a
classificação e o rateio de todas as outras. Tudo numa transação:

1. Carrega o lançamento pelo dono do cartão (`invoice.card.ownerUserId`); 404 se não for dele.
2. `cancelarCota` em cada cota **antes** do `delete`, pelo mesmo motivo do rateio: a obrigação
   do terceiro aponta para o id da cota em `originId`, que não é chave estrangeira, e apagar a
   cota sem cancelar deixaria cobrança órfã.
3. Apaga as cotas e o `InvoiceEntry`.
4. `sincronizarFatura` no fim — é ela que recalcula o total e a obrigação do dono.

**Recusa (422) quando alguma cota já foi paga** — `settledAmount > 0` ou status `SETTLED`.
Mesmo critério e mesma mensagem de desfazer a importação: apagar o título sumiria com o
registro de um dinheiro que trocou de mãos.

### Desfazer uma importação

`DELETE /cartoes/:id/importacoes/:importacaoId`.

Apaga **exatamente o que aquela importação criou** — os lançamentos, as parcelas que ela
projetou nas faturas seguintes, os parcelamentos que nasceram nela e os pagamentos que ela
registrou —, recalcula as faturas e remove as que ficaram sem nada.

O recorte é o `importBatchId`, e não a fatura: uma importação posterior que tenha
acrescentado linhas à mesma fatura continua intacta. Quem errou o arquivo de agosto não
deveria perder o de setembro junto.

Três decisões:

- **Os repasses saem primeiro, explicitamente.** Eles apontam para o lançamento por
  `originId`, que não é chave estrangeira — nada os apagaria em cascata, e sobrariam
  cobranças contra um gasto que já não existe.
- **Recusa quando o repasse já tem pagamento.** Apagar o título sumiria com o registro de um
  dinheiro que trocou de mãos, e quem pagou ficaria sem prova nenhuma. Estornar o pagamento
  é o caminho, e a mensagem diz isso.
- **Todas as faturas do cartão são sincronizadas**, não só as que perderam lançamento: a
  fatura que teve o pagamento removido não perdeu linha nenhuma e mesmo assim deixou de
  estar quitada.

Fatura vazia é apagada junto com a obrigação dela — uma dívida de R$ 0,00 no a pagar é
resto de importação desfeita, não histórico. Mas só se não tiver pagamento: pagamento sem
lançamento ainda é dinheiro pago.

#### O CHECK que a exclusão acordou

`sincronizarFatura` atualizava `amount` sem tocar em `settledAmount`, que é cache dos
pagamentos. Quando o total encolhe — um estorno, ou esta exclusão —, o estado intermediário
viola o CHECK de `settledAmount <= amount` e a transação inteira falha **antes** de o
`recalcularSituacao` seguinte ter chance de corrigir o cache. A atualização agora prende o
`settledAmount` ao novo total na mesma escrita.

## Parcelamento

`Installment` é a compra parcelada; as parcelas são `InvoiceEntry` ligadas a ela.

Ao importar uma parcela nova, **todas as parcelas restantes são criadas nas faturas
futuras**, marcadas como `projected`. É o que faz o compromisso inteiro aparecer no
orçamento dos próximos meses em vez de surgir como surpresa a cada fatura.

No mês seguinte, a parcela que vier no extrato **não é lançada de novo** — ela já existe. O
que acontece com ela é confirmá-la: a linha projetada recebe a data, o valor e a descrição do
extrato e deixa de ser previsto. O reconhecimento usa uma chave que **remove o número da
parcela da descrição**:

```
"FARMACIA POPULAR - 3/10"  →  chave "FARMACIA POPULAR"
"FARMACIA POPULAR - 4/10"  →  chave "FARMACIA POPULAR"
```

Sem tirar o número, cada mês pareceria um parcelamento novo e a compra seria lançada de
novo — em setembro com mais sete parcelas projetadas por cima das que já existiam. Foi
exatamente o que o teste pegou.

A chave completa é `(cartão, descrição sem parcela, quantidade de parcelas, primeiro mês)`.

### A tela de parcelamentos

Responde o que não cabe na fatura: quanto ainda falta de cada compra e em que meses ela vai
continuar aparecendo. Cada parcelamento traz a **etiqueta do cartão** e cada parcela a
**etiqueta do mês da fatura** — olhando um lançamento solto não se sabe de onde ele veio.

Parcela **projetada** aparece com borda tracejada; a que já veio de extrato, preenchida. Só
as que vieram contam como pagas, senão o restante pareceria menor do que é.

Trocar o responsável vale para **todas** as parcelas, inclusive as futuras: se a compra era
do Bruno, todas as doze são dele. Excluir remove apenas as projetadas — as que já vieram do
banco são fato consumado, e apagá-las mudaria o total de faturas passadas.

## Pagamento

Um só conceito no sistema: a tabela `Payment`, ligada à obrigação.

Antes havia dois — a baixa da obrigação (colunas) e o pagamento de fatura vindo do CSV
(tabela própria). Unificar resolveu duas coisas: um título pode ser pago **em partes e em
datas diferentes** (com colunas, a segunda data sobrescreveria a primeira), e cada
pagamento guarda a própria **observação**, que costuma ser o que resolve a dúvida meses
depois.

`settledAmount` e `settledAt` na obrigação passaram a ser **cache** do que os pagamentos
dizem, recalculado a cada alteração. Manter os dois lados por conta própria faria eles
divergirem no primeiro estorno.

A data da baixa é a do **último** pagamento — o que quitou. Para a fatura, é a data do
último pagamento do extrato: usar "hoje" faria uma fatura antiga importada agora cair no
caixa do mês errado.

## Fornecedor: apelido e classificação por valor

`Merchant`, uma linha por descrição normalizada e por usuário.

**O apelido mora no fornecedor, não na linha.** O extrato traz "PG *BAREXEMPLO 04" e a pessoa
quer ler "Bar Exemplo". Renomear uma vez arruma todas as compras daquele lugar, passadas e
futuras; na linha, cada importação traria a mesma correção de novo.

A chave é a descrição normalizada — a mesma da deduplicação e da classificação em lote. Um
segundo critério faria "UBER TRIP" e "Uber Trip" virarem dois fornecedores para renomear
duas vezes.

**A descrição do banco nunca desaparece**, fica em letra menor ao lado. É ela que aparece no
extrato, e esconder deixaria a conferência impossível.

### A sugestão depende do valor, não só da descrição

No mesmo bar, R$ 10 é o refrigerante de sempre e R$ 180 é o jantar de aniversário. Uma
sugestão por descrição daria a mesma categoria às duas, e a pessoa desmarcaria uma — sugestão
que se desmarca é pior que nenhuma.

A ordem de precedência é:

1. A compra anterior do mesmo fornecedor com **valor mais próximo**, dentro da tolerância.
2. A categoria padrão do fornecedor, se houver.
3. Nada.

A tolerância é **relativa com piso**: 25% ou R$ 3, o que for maior. Só relativa, uma compra de
R$ 3 exigiria bater em 75 centavos; só absoluta, uma de R$ 3.000 aceitaria qualquer coisa e
nunca casaria. A sugestão traz também **quem pagou** compras parecidas, e a tela diz de onde
ela veio — sem isso, uma categoria já marcada parece decisão do sistema e a pessoa não sabe se
pode discordar.

Só a cota **única** serve de sugestão de responsável: uma compra rateada entre três não tem
"o responsável", e escolher um deles seria inventar.

## A ordem da lista de faturas

`separarFaturas` (em `cartao.tsx`) parte a lista em três: a próxima, as futuras e as antigas.

**Próxima é a não paga de menor vencimento**, o que inclui uma atrasada. Não é engano: uma
fatura vencida e em aberto é exatamente a próxima a pagar, e escondê-la em "antigas" para dar
o destaque à do mês seguinte mostraria a conta errada. Todas pagas, a próxima é a de mês mais
recente — o cartão está em dia, e o que interessa é a última fatura fechada.

A **partição** é pelo mês de referência, não pelo vencimento: o mês é o que a tela mostra em
cada linha, e dividir por um critério invisível deixaria a ordem inexplicável.

As duas seções nascem fechadas e usam `SecaoRecolhivel`, um `<details>` nativo — abrir e
fechar é comportamento que o navegador já tem, com a semântica de expansível que o leitor de
tela entende sem `aria-expanded` escrito à mão. A contagem fica no título: fechada, a seção
precisa dizer o que guarda, senão abrir vira tentativa e erro.

## Rateio de uma compra da fatura

`EntryShare`: quanto cada terceiro deve de uma compra. Substituiu o `forwardedToPersonId`, que
só sabia dizer "esta compra é toda do Bruno" — ratear entre três é o mesmo problema com N em
vez de 1, e manter os dois mecanismos faria a correção de um esquecer o outro.

**A sua parte não é cota.** As cotas somam no máximo o valor da compra, e o que sobra é seu —
a mesma regra do rateio de grupo, onde a cota de quem pagou não vira obrigação porque ninguém
deve a si mesmo. Cobrar dos outros mais que a compra é recusado: o excedente não existe.

### O `originId` aponta para a cota, não para o lançamento

Com N cotas por compra, apontar para o lançamento tornaria impossível saber qual obrigação é
de qual pessoa. A migration reapontou as obrigações existentes junto com a conversão dos
repasses em cotas.

Isso muda dois lugares que buscavam por id de lançamento: a exclusão de importação e a
verificação de "rateio já pago".

### Cota que sai é cancelada antes de apagada

Com a cota fora do banco, o `originId` da obrigação não aponta mais para nada e não há como
saber a que lançamento ela pertencia — sobrariam cobranças órfãs contra quem já não deve.
Por isso `cancelarCota` roda **antes** do `delete`, e não há caça a órfãs depois.

Cancela em vez de apagar porque, se já houve pagamento parcial, apagar sumiria com o registro
de um dinheiro que trocou de mãos.

### Os dois modos

**Dividir igual** é o caso comum, e a conta é feita no **servidor**, com `dividirEmPartesIguais`
— a mesma função e a mesma regra de centavo do rateio de grupo. A tela mostra uma prévia com a
mesma aritmética, mas quem decide é o servidor: duas contas em lugares diferentes divergem no
primeiro centavo de sobra.

**Digitar valores** é quando as partes não são iguais, e aí só quem esteve lá sabe quanto é de
cada um.

Lista vazia desfaz o rateio. Um botão à parte precisaria de outra rota e outra confirmação
para dizer a mesma coisa.

Estorno não pode ser rateado: é crédito, não gasto, e ratear um valor negativo criaria
cobranças invertidas, em que o outro passaria a ter a receber por uma compra que não fez.

### Ratear já na classificação da importação

`classificacaoDeLancamentoSchema.cotas` carrega o rateio de uma linha que **ainda não existe**
no banco. Quando vem preenchido, `inserirLancamento` cria N `EntryShare` em vez da cota única
do `responsavelPessoaId`, e a tela zera o responsável ao salvar o rateio — os dois caminhos
coexistindo faria a gravação não saber qual dos dois vale.

O `PainelDeRateio` é o mesmo dos dois lados, e por isso recebe `CompraARatear` em vez de
`LancamentoDaFatura`: na classificação não há id de verdade nem cota gravada, e exigir o tipo
cheio obrigaria a inventar campos que não fazem sentido antes da gravação.

A divisão igual é reproduzida na tela (`cotasDoResultado`) porque aqui não há servidor para
consultar antes de gravar — a validação de soma que **decide** continua no serviço, que recusa
cotas maiores que a compra.

## Categoria editável na fatura

`PATCH /lancamentos/:id/categoria`. A categoria vive na linha do extrato, não na obrigação: a
obrigação do cartão é a fatura inteira, e categorizar ali só permitiria dizer "mil reais de
cartão".

Corrigir depois é o que evita reimportar a fatura só para trocar "Outros" por "Farmácia" — a
importação nem sempre sabe em que se gastou, e a linha sem categoria não entra em gráfico nem
em limite.

#### Rateio de parcela vai para as parcelas futuras

`ratearLancamento` chama `levarCotasAsParcelasFuturas` (`apps/api/src/modules/cards/parcelas-futuras.ts`):
as cotas da parcela vão para as parcelas **projetadas** e de número maior do mesmo
`Installment`, com o mesmo valor. Parcela já cobrada, de valor diferente ou com cota paga fica
como está. Antes, dividir a 2/3 deixava a 3/3 inteira com o titular, e a familiar via só uma
parcela da compra.

As compras antigas foram completadas por `prisma/completar-parcelas.ts`, que roda no
`db:release` (pré-deploy do Railway). Ele parte da parcela cobrada mais recente com divisão de
cada parcelamento e só preenche parcela futura **sem cota nenhuma**, então é idempotente e não
desfaz uma divisão feita de propósito.
