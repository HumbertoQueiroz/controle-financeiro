# Lançamentos, baixa e orçamento do mês

## As duas datas

Todo lançamento financeiro tem **duas** datas, e elas respondem perguntas diferentes:

| Data                   | O que é                    | Responde                        |
| ---------------------- | -------------------------- | ------------------------------- |
| `dueDate` — vencimento | Quando foi combinado       | "O que tenho neste mês?"        |
| `settledAt` — baixa    | Quando o dinheiro se moveu | "Quanto de fato entrou e saiu?" |

Com uma data só seria preciso escolher: uma conta vencida em agosto e paga em setembro
apareceria em agosto **ou** em setembro, e as duas leituras são verdadeiras. Separando, ela
pertence ao orçamento de agosto — foi ali que foi assumida — e ao caixa de setembro.

A data da baixa é **informada**, não assumida como hoje: quem registra no domingo o que
pagou na sexta precisa que o caixa mostre sexta, senão o fechamento erra na virada do mês.

O banco impõe a coerência entre as duas: `SETTLED` exige `settledAt`, e qualquer outro
status exige `settledAt` nulo. Uma baixa acidental não pode deixar a conta paga sem dizer
quando.

**Baixa parcial não preenche `settledAt`.** Pagar metade não é o momento em que o
lançamento saiu do previsto; o status vira `PARTIAL` e o restante continua em aberto.

## Pagamento pendente de confirmação

Numa dívida entre **duas contas do sistema**, quem deve pode registrar que pagou — mas quem
recebe é quem sabe se o dinheiro chegou. `Payment.confirmed` guarda essa diferença.

| Quem dá a baixa                 | Nasce              |
| ------------------------------- | ------------------ |
| O credor                        | `confirmed: true`  |
| O devedor, com credor com conta | `confirmed: false` |

`recalcularSituacao` soma **apenas os confirmados**. É a regra inteira: um pagamento
declarado e não reconhecido não abate nada, o título continua `OPEN` e segue na lista de a
receber do credor. Se abatesse, o devedor quitaria o próprio débito sozinho e o título
sumiria da lista de quem não recebeu nada.

Quatro decisões que valem o registro:

- **O padrão da coluna é `true`.** É o que torna a migration segura: todo pagamento que já
  existia foi registrado por quem tinha autoridade para isso, e tratá-los como pendentes
  reabriria dívidas quitadas. É também o caso comum — o credor dando a baixa.
- **`DadosDoPagamento.confirmed` não tem valor padrão.** Quem cria um pagamento é obrigado a
  decidir de que lado da dívida está quem registra. Um padrão implícito faria o caminho do
  devedor nascer confirmado no primeiro lugar onde alguém esquecesse o campo, e o
  esquecimento não quebraria teste nenhum — tudo continuaria funcionando, só que sem a
  confirmação.
- **A pendência só existe quando há outra conta para confirmar.** Credor nulo (a instituição
  do cartão), credor sem `userId`, ou credor que é o próprio usuário: nasce confirmado. Um
  pendente sem quem confirme ficaria pendente para sempre, travando um título que nunca mais
  quitaria.
- **O teto da baixa é o que já foi declarado**, não o que foi confirmado. Sem isso o devedor
  declararia o valor cheio quantas vezes quisesse enquanto o credor não olha.

A confirmação é `POST /lancamentos/:id/pagamentos/:pagamentoId/confirmar`, restrita ao
credor, e usa `updateMany` filtrando por `confirmed: false` — dois cliques no botão chegam
juntos e passariam pelos dois `if` de um `update` precedido de verificação.

Estornar continua apagando os pagamentos, e é assim que o credor **recusa** um pagamento que
não reconhece. Por isso o guard do estorno olha para a lista de pagamentos, e não para
`settledAmount`: um título com só uma declaração pendente tem liquidado zero e mesmo assim
tem o que estornar.

## Contraparte sem cadastro

`debtorId` aceita nulo, e existe `counterpartyLabel` para o nome em texto livre.

Quem paga o salário é o empregador. Obrigar a cadastrá-lo como `Person` só para lançar a
receita seria atrito sem ganho — a agenda de pessoas existe para quem participa das suas
contas, não para toda origem de dinheiro. Um `CHECK` garante que ao menos um dos dois lados
exista, para não nascer obrigação que não pertence a ninguém.

## Recorrência

`Recurrence` é o **molde**, não o lançamento. As parcelas são obrigações de verdade,
criadas mês a mês.

Guardar só o molde e calcular na exibição impediria dar baixa numa parcela, corrigir o
valor de um mês específico, ou saber o que de fato aconteceu — e "este mês recebi menos"
é exatamente o tipo de coisa que precisa ser registrável.

A geração acontece quando o mês é aberto (orçamento ou lista). É idempotente pelo único
`(recurrenceId, referenceMonth)` combinado com `skipDuplicates`: abrir a tela duas vezes,
ou em duas abas, não lança o salário duas vezes. Checar antes e criar depois teria corrida.

O vencimento usa `Math.min` com o último dia do mês: um salário no dia 31 cairia em 3 de
março se o `Date` "corrigisse" 31 de fevereiro sozinho, e a parcela mudaria de mês.

**Encerrar uma recorrência** desativa o molde e apaga apenas as parcelas **futuras sem
baixa** — aquelas eram só previsão. As passadas ficam: apagá-las mudaria o caixa de meses
anteriores retroativamente.

### Assinatura cobrada no cartão

`Recurrence.cardId` muda **onde** a parcela do mês nasce. Sem cartão, ela é obrigação avulsa,
como antes — é o aluguel. Com cartão, ela nasce como `InvoiceEntry` da fatura daquele cartão,
com `projected: true` e `recurrenceId` preenchido: a assinatura de streaming não é um título
à parte, é uma linha da fatura.

Duas coisas seriam duas cobranças do mesmo streaming no mesmo mês — a obrigação avulsa e a
linha do extrato quando ele chegasse.

**Previsto e realizado saem de graça.** A projeção soma no total da fatura, e o total da
fatura é o `amount` da obrigação `INVOICE` — portanto o **previsto**. O `settledAmount` só se
move quando a fatura é paga, e é o **realizado**. É esse par que responde "quanto do mês que
vem já está comprometido" antes de o extrato existir, e é ele que a home mostra nas duas
colunas de cada bloco.

**Idempotência** pelo único `(invoiceId, recurrenceId)` somado a `skipDuplicates`. Abrir o
orçamento duas vezes não cobra a Netflix duas vezes, nem sob concorrência entre duas abas —
mesma garantia da parcela avulsa, chave diferente.

A `paymentMethod` é forçada para `CREDIT_CARD` quando há cartão. Ela é o eixo por que a home
separa os blocos de a pagar, e uma assinatura marcada como dinheiro apareceria no bloco
errado cobrando numa fatura.

**Encerrar** apaga as projeções **futuras** junto das parcelas futuras: são previsão de uma
cobrança que não vai mais acontecer. As linhas já confirmadas por extrato ficam — cancelar a
Netflix hoje não pode mudar o total de uma fatura já conferida.

### A reconciliação da projeção

Quando o extrato chega, `reconciliarProjecao` (em `imports.service.ts`) **atualiza** a linha
projetada com a data, o valor e o hash reais, e a marca `projected: false`. Não insere outra.

O casamento é pela **descrição da assinatura**, não pelo `dedupeHash`: o hash depende da data
e do centavo, e a projeção nasceu com o dia do vencimento e o valor combinado. O extrato traz
os de verdade, que quase nunca são os mesmos — reajuste de preço de streaming é o caso comum.

A comparação aceita um conter o outro, com no mínimo quatro caracteres do lado curto: a
pessoa chama a assinatura de "Netflix" e o extrato traz "NETFLIX.COM". As candidatas são só
as projeções **daquela** fatura, quase sempre uma ou duas, então o risco de casar errado é
pequeno — e a tela mostra o resultado antes de gravar.

Atualizar em vez de apagar e criar preserva a categoria e o rateio que a pessoa já tinha
ajustado na linha projetada.

## Atrasados de meses anteriores

`GET /lancamentos?...&incluirAtrasados=true` acrescenta ao recorte do mês o que venceu **antes
dele** e segue sem baixa. É **opt-in**, e o padrão continua estrito.

A razão de não ser o padrão: o orçamento delimita o mês pelo **vencimento**, e uma conta de
agosto entrando no previsto de setembro faria o mesmo valor ser somado duas vezes no ano. A
tela de contas é o caso oposto — ali a pergunta é "o que eu tenho para resolver", e uma dívida
esquecida em agosto só reaparecia se alguém voltasse o mês à mão.

O `where` vira um `OR` de dois ramos: o mês pedido, com a situação que o filtro mandar, e os
anteriores **restritos a `OPEN`/`PARTIAL` dentro do próprio ramo**. A restrição precisa estar
ali e não no filtro geral: com `situacao=TODAS`, sem ela, abrir setembro arrastaria o histórico
inteiro de contas já pagas. Em `BAIXADAS` o ramo não existe — atrasado é, por definição, o que
não teve baixa.

`atrasado` compara **datas de calendário** (`hojeUTC` em `lib/datas.ts`, o mesmo dos avisos):
o vencimento é gravado à meia-noite UTC do dia, e compará-lo com o instante atual punha como
atrasada, já de manhã, a conta que vence hoje (INI-005). O dia de hoje é o do fuso do app
(`TZ_APP` no `.env`, padrão `America/Sao_Paulo`), e não o do UTC: em UTC o dia vira às 21h de
Brasília, e a conta que vence hoje voltava a aparecer atrasada à noite.

A tela separa as duas listas pelo **mês do vencimento**, e não pelo campo `atrasado`: uma conta
que vence dia 25 deste mês e já passou também está atrasada, mas pertence a este mês e sairia
da seção sozinha na virada. O que merece seção própria é a dívida que ficou para trás.

A seção fica **acima** da lista do mês e não é recolhível: é o que exige ação hoje, e
enterrá-la embaixo faria a tela parecer em ordem com uma conta de dois meses atrás esquecida.
O botão de adiar/pular aparece nela pelas regras de sempre — é justamente ali que ele resolve
o caso de "conversei com o credor, fica para o mês que vem".

## Adiar um título

`POST /lancamentos/:id/adiar`, com `{ para?: 'AAAA-MM', motivo? }`. Ausente o mês, vai para o
seguinte.

**Move o `dueDate`; não cria outro título.** O combinado com a outra ponta mudou a data, e não
gerou uma dívida nova. Dois títulos fariam o mesmo valor aparecer duas vezes num relatório de
período longo, e o saldo de quem deve sairia dobrado.

Uma rota só serve aos dois lados, porque a pagar e a receber são a mesma linha vista das duas
pontas: adiar um a pagar é "não paguei este mês"; adiar um a receber é o amigo que combinou
de pagar mês que vem. A tela só troca o rótulo — **Adiar** de um lado, **Pular** do outro.

`postponedFrom` guarda o mês de origem e é gravado **uma vez**: adiar duas vezes continua
dizendo de onde a conta veio originalmente, que é o que responde "há quanto tempo estou
empurrando isto". `postponedCount` conta as vezes.

O dia é preservado, com a mesma regra de mês curto da recorrência: dia 31 adiado para
fevereiro cai no dia 28, senão a conta transbordaria para março e mudaria de mês sozinha.

Recusa três casos: título com baixa (o dinheiro já se moveu, e mudar o vencimento jogaria um
pagamento de agosto no orçamento de setembro), adiar para trás, e a obrigação da fatura — o
vencimento dela vem do dia do cartão, e `sincronizarFatura` o reescreveria na alteração
seguinte.

## Orçamento do mês

`GET /orcamento?mes=AAAA-MM` — a tela inicial.

O mês é delimitado pelo **vencimento**. Para cada lado:

| Número    | O que é                                 |
| --------- | --------------------------------------- |
| Previsto  | Tudo que vence no mês, com baixa ou sem |
| Realizado | Só o que já teve baixa                  |
| Em aberto | A diferença — o que falta acontecer     |

E dois saldos: **previsto** (entradas − saídas do mês inteiro) e **realizado** (só o que se
moveu). Mostrar um só esconderia metade da resposta.

`atrasados` conta o que venceu e segue sem baixa — é o número que merece aparecer em
destaque, porque é o que exige ação.

## O que se edita aqui e o que não

Só lançamentos de origem `MANUAL` e `RECURRENCE` são editáveis nesta tela. Fatura, rateio e
repasse têm origem própria: alterar a obrigação deixaria o valor divergente do que a gerou.

Baixa bloqueia edição de valor e exclusão. Alterar o valor para menos que o já liquidado
violaria o `CHECK` do banco com uma mensagem incompreensível; apagar sumiria com o registro
de um dinheiro que trocou de mãos. Nos dois casos, o caminho é estornar a baixa primeiro.

## Efeito nas outras telas

A obrigação da fatura e as do fechamento de grupo passaram a registrar `settledAt`:

- **Fatura quitada**: a data do último pagamento. Usar "hoje" faria uma fatura antiga
  importada agora cair no caixa do mês errado.
- **Fechamento de grupo**: a data do fechamento. Foi ele que resolveu quem paga quem, e é
  o momento em que aquelas dívidas deixaram de existir individualmente.

## O valor da baixa pode ser outro

A baixa vem preenchida com o que falta e continua editável. Pagar valor diferente do título
é o normal, não a exceção — atraso gera juros, negociação gera desconto —, e obrigar o valor
exato faria a pessoa mentir o número para conseguir dar a baixa.

**Pagar a mais é aceito sem pergunta.** O pagamento entra pelo valor cheio, porque foi ele
que saiu do banco; `settledAmount` continua limitado ao devido, que é o que o CHECK exige.
O excedente é juros ou multa e não precisa de marca nenhuma: é dinheiro de verdade.

**Pagar a menos é uma pergunta**, e a tela faz: desconto ou parcela? São duas coisas
diferentes — numa o título acabou, na outra ele continua devendo o resto — e só quem deu a
baixa sabe qual foi. Deduzir pelo valor seria escolher por ela.

Escolhido "desconto", a diferença vira uma **segunda linha de pagamento** com
`adjustment = true`. Duas decisões aí:

- **Não se mexe no valor do título.** Reduzi-lo apagaria quanto a dívida era de verdade, e o
  histórico deixaria de explicar por que um título de R$ 100 foi quitado com R$ 90.
- **O desconto abate a dívida, mas não passa pelo banco.** Ele fica de fora do saldo da conta
  bancária; sem a distinção, conceder um desconto tiraria dinheiro do saldo como se tivesse
  sido pago.

## Quem convida entra na agenda de quem aceita

Aceitar um convite cria, na agenda do convidado, a ficha de quem convidou — com `userId`
apontando para a conta real, e não uma ficha solta.

O convite já **é** a relação: alguém compartilhou as próprias contas com esta pessoa, e a
primeira coisa que ela vai querer fazer é lançar algo com essa mesma pessoa. Sem isso a
agenda nasce vazia e ela cadastra à mão alguém que o sistema já conhece — e o cadastro à mão
nasce sem a ligação, que é justamente o que faz o fechamento entre os dois enxergar as duas
pontas da mesma dívida.

## O dashboard

`GET /dashboard?mes=AAAA-MM`, e a tela inicial `/app`.

Ele **compõe** o que já existe — orçamento, relatório por categoria e saldo por participante
— em vez de recalcular cada número por conta própria. Um total que o dashboard soma de um
jeito e a tela de destino de outro é a pior falha possível aqui: quem toca no card vê um
número diferente do que tocou, e para de confiar nos dois.

### Cada bloco carrega o filtro que o abre

O bloco devolve `filtro`, e a tela monta `/app/a-pagar?mes=…&filtro=…`. O link nasce ao lado
do número que ele promete, e não numa tabela de rotas noutro arquivo que ninguém lembra de
atualizar quando o recorte muda.

### Um bloco por forma de pagamento

Quatro blocos, um por forma — dinheiro, vale, cartão, permuta — e **sem agrupar**. Cada uma
sai de um bolso diferente: o vale só paga o que ele aceita, a permuta não move dinheiro
nenhum e o cartão só vira dinheiro no vencimento da fatura. Somadas num bloco de "caixa", a
tela diria que saiu da conta um valor que nunca saiu.

As quatro **particionam** a lista: cobrem tudo, não se cruzam, e por isso os blocos somam
exatamente o total da seção.

Duas versões anteriores erraram aqui, e vale registrar como:

- Um terceiro bloco por **origem** (rateio) cruzava o eixo: a mesma pizza, paga em dinheiro
  num rolê, aparecia em dois blocos da mesma seção e a soma passava do total logo acima.
  Rateio continua como filtro na lista — só não é irmão dos blocos de forma de pagamento.
- Um bloco de "caixa" juntando dinheiro, vale e permuta escondia justamente a diferença que
  importa entre os três, e obrigava o filtro `caixa` a repetir a mesma lista de formas em
  dois lugares. Faltou a permuta nele uma vez, e o total do bloco deixou de bater com o da
  lista que ele abria.

Os blocos e os filtros da lista nascem da **mesma** tabela de formas de pagamento, com o
rótulo vindo de `ROTULO_DA_FORMA_DE_PAGAMENTO`. Duas listas manuais divergiriam na primeira
mudança.

### As duas colunas de cada bloco

Cada bloco de a pagar e de a receber traz, além do total em aberto, **realizado** e
**previsto**. As duas existem por causa da assinatura projetada no cartão: ela entra no
previsto do mês antes de o extrato chegar, e um número só faria ler como cobrança confirmada
o que ainda é estimativa.

`total` continua sendo o que falta acontecer — é o número que o bloco anuncia e o que a lista
de destino soma.

### A seção de a receber

Depois da de a pagar, e com dois blocos: **a receber** e **a receber por participante**.

A ordem não é arbitrária: a pergunta que abre o app é "quanto eu devo", e o que entra vem em
seguida.

A divisão é por ter contraparte pessoa, e não por origem. Cobrar de um participante é uma
conversa; um salário cai sozinho. Somá-los num número só esconderia qual parte do mês está na
mão de terceiros — e um título lançado à mão contra o Bruno é tão "por participante" quanto a
cota de um rolê.

### A seção de categorias mostra só o gasto de quem olha

`relatorioPorCategoria` recebe `apenasMinhas`, ligado por padrão, e o dashboard usa o padrão.

Uma compra rateada é dinheiro que passou pelo meu cartão mas é gasto de outra pessoa. Contá-la
inteira inflaria a categoria de mercado com a feira do amigo, e o limite estouraria por um
gasto que não é meu. Com `apenasMinhas`, a linha da fatura vale `amount` menos a soma das
cotas — a mesma "sua parte" que a fatura mostra.

A compra **inteiramente** repassada sai da lista em vez de virar uma linha de R$ 0,00.

A tela de categorias expõe a chave num controle de duas opções, porque quem quer ver o
movimento do cartão em vez do próprio consumo tem uma pergunta legítima. Nos dois modos, dado
de **outro usuário** nunca entra: o recorte são as fichas de quem pediu.

### O que ficou onde

A tela inicial passou a ser o dashboard; o **Orçamento do mês** continua em
`/app/orcamento`, na barra lateral e no menu. Um responde "como está este mês?" em três
números; o outro é onde se confere, lançamento por lançamento, de onde esses números vieram.
