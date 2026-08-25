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

Sobrando linhas dos dois lados, o pareamento é pela **menor distância de data primeiro**,
dentro de sete dias. Um ajuste de liquidação move a compra por poucos dias; o que estiver a
duas semanas é outra compra.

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

No mês seguinte, a parcela que vier no extrato é **reconhecida e ignorada**, porque já
existe. O reconhecimento usa uma chave que **remove o número da parcela da descrição**:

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
