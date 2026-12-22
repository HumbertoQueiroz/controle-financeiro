# Fechamento por participante

O acerto de contas com **uma pessoa**, num mês. Não confundir com o
[fechamento de grupo](rateio-de-grupo.md), que resolve quem paga quem entre vários.

`GET /participantes/:id/fechamento?mes=AAAA-MM` monta a conferência;
`POST /participantes/:id/fechamento/quitar` executa.

## O recorte é até o mês, não dentro dele

`dueDate < primeiro dia do mês seguinte`, sem piso.

Uma dívida de junho que ninguém pagou continua devida em agosto. Um fechamento que só
olhasse agosto produziria um acerto que não acerta nada: a conta velha seguiria pendurada,
fora de qualquer papel, para sempre. O corte por baixo existiria para separar períodos — mas
períodos já foram separados pelos fechamentos anteriores, que quitaram o que entrou neles.

## As duas pontas, e todas as fichas

A busca cobre os dois sentidos: `(devedor = participante, credor = eu)` e o inverso. Um
fechamento de um lado só não é um fechamento.

Do lado do participante, quando ele **tem conta**, entram todas as `Person` que apontam para
o mesmo `userId` — não só a ficha da minha agenda. É o mesmo princípio de `fichasDoUsuario`:
sem isso, a dívida que ele lançou no meu nome ficaria de fora, e o acerto sairia errado
justamente no caso em que os dois lados usam o sistema.

## O que entra na conta é o restante

`amount − (tudo o que já foi pago ou declarado)`, nunca o valor cheio (`restanteNoAcerto` em
cada título da prévia, e os totais saem dele). Um título pago pela metade entra pela metade
que falta; pelo cheio, o acerto cobraria de novo o que já foi pago.

O pagamento **declarado** e ainda pendente também sai da conta (EXP-025), como na baixa
avulsa e no fechamento do grupo:

- **Quem recebe** quita confirmando a declaração pendente e grava só o que falta. Gravar outro
  pagamento por cima deixava o título pago em dobro quando a declaração fosse confirmada.
- **Quem deve** e já declarou o valor todo não tem o que quitar ali: o título vem com
  `aguardandoConfirmacao: true`, não é selecionável e não entra nos totais. Se vier na seleção
  mesmo assim, a quitação o ignora (e responde 422 "Os lançamentos selecionados já foram
  declarados como pagos e aguardam a confirmação de quem recebe" só quando não sobra nenhum
  outro).

## Numeração

`User.nextSettlementNumber`, com `@default(1)`.

Por **usuário**, e não global: "o fechamento nº 3" precisa ser um número que a pessoa
reconheça no próprio papel, e um contador compartilhado faria os números dela saltarem
conforme outros usuários fechassem contas.

O incremento é `{ increment: 1 }` dentro da transação, e o número usado é o valor devolvido
menos um. Ler, somar e gravar daria o mesmo número a dois fechamentos simultâneos, e dois
papéis diferentes passariam a se chamar "fechamento nº 7".

## Textos padrão

Moram em `packages/shared/src/schemas/fechamento.ts`, e são os mesmos na tela e no servidor:

| Função                 | Resultado                                      |
| ---------------------- | ---------------------------------------------- |
| `observacaoDaQuitacao` | `Quitado no fechamento nº 5 - Agosto/2026`     |
| `descricaoDoAcerto`    | `Acerto do fechamento nº 5 do mês Agosto/2026` |

Duas cópias divergiriam na primeira correção de texto, e o histórico ficaria com duas
redações para a mesma coisa — justo no campo que a pessoa usa para achar o acerto meses
depois.

## Seleção e recusa

O corpo traz `lancamentosIds`, e o serviço **recusa** se algum id não for encontrado entre
os títulos abertos daquele participante. Quitar só o que deu para achar mudaria o saldo, e o
acerto sairia de um total que a pessoa não viu na tela — um id que já foi quitado noutra aba
é exatamente esse caso.

A quitação trava os títulos na ordem do sistema — o grupo dos que vêm de despesa de grupo e
depois os títulos, em ordem de id (ver [a ordem das travas](rateio-de-grupo.md#a-ordem-das-travas))
— e relê tudo depois da trava. Duplo clique, ou quitação ao mesmo tempo que a baixa avulsa ou
o fechamento do grupo, fazem fila: o segundo vê o que o primeiro gravou.

O que fica de fora continua em aberto, e é o que permite fechar o mês deixando de lado uma
conta ainda em discussão.

## A baixa segue a regra da confirmação

O fechamento usa `nasceConfirmado`, o mesmo de
[a baixa avulsa](lancamentos-e-orcamento.md#pagamento-pendente-de-confirmação): quitar uma
dívida **minha** com quem tem conta continua dependendo da palavra de quem recebe. O
fechamento organiza o acerto; ele não dá ao devedor um atalho para dar a própria dívida por
paga.

## O título do acerto

Nasce só quando o saldo dos selecionados é diferente de zero, e o valor é sempre **absoluto**
— quem deve a quem está nas duas pontas, e um valor negativo faria a mesma informação existir
em dois lugares.

Origem `MANUAL`, portanto editável e excluível como qualquer lançamento à mão. É de
propósito: um acerto combinado no papel muda de valor com uma conversa, e travá-lo obrigaria
a desfazer o fechamento inteiro para corrigir uma vírgula.

## Impressão

A folha é a **mesma tela**, com `@media print` escondendo a navegação (`.sem-impressao`) e
revelando o que é só do papel (`.apenas-impressao`).

### Dois formatos: A4 e celular

A folha circula quase sempre como PDF no WhatsApp, aberto no telefone — e em A4 o leitor do
celular encaixa a largura inteira na tela, deixando o texto ilegível e obrigando a arrastar de
um lado para o outro em cada linha depois do zoom.

O formato **celular** usa `100mm × 180mm`, quase a proporção de uma tela (1:1,8 contra 9:16):
cada página cabe inteira, no tamanho em que se lê, e a rolagem é só vertical. A margem cai
para 6mm — 1,5cm dos dois lados numa folha de 10cm comeria um terço da largura.

A largura muda o **layout** de graça: na impressão o viewport é a página, então 100mm (≈378px)
fica abaixo de todos os breakpoints e a folha sai no layout de celular, que é o layout base do
app. O A4 (≈794px) passa de `sm:` e `md:` e sai no layout largo.

`@page` **não aceita seletor** — a regra é global ao documento, e não dá para trocar o tamanho
com uma classe no `body`. O caminho é injetar a folha de estilo, imprimir e removê-la no
`finally`: cancelado o diálogo, a regra não pode ficar pendurada mudando o formato da próxima
impressão feita de outra tela. O `@page` que fica no `index.css` é o padrão de quem imprime
pelo Ctrl+P sem passar pelos botões.

### Fundo branco, texto preto, cor semântica preservada

O tema é forçado a fundo branco e texto preto: o escuro imprimiria uma página inteira de
toner, e os cinzas do claro somem no papel.

Apagar as **cores semânticas** junto foi longe demais, e ficou assim por uma versão. O azul de
entrada e o laranja de saída dizem de que lado do dinheiro cada bloco está; o ponto colorido
diz de qual cartão a compra veio. Em preto, o fechamento chegava ao participante sem a
informação que a tela dá — e o destino real desta folha é quase sempre um PDF enviado pelo
WhatsApp, onde cor não custa nada.

Os tons **suaves** continuam virando branco: eles são fundo, e fundo colorido no papel borra o
texto por cima. A cor aqui vive no texto e nos pontos, nunca em áreas chapadas.

`print-color-adjust: exact` é obrigatório para o `PontoDeCor` sobreviver: ele é um `span`
pintado por `background`, e o padrão do Chrome é descartar cor de fundo ao imprimir.

Quem imprime de verdade em preto e branco não perde nada: a cor nunca anda sozinha no
projeto — sempre há rótulo ou frase ao lado.

Montar um segundo HTML só para o PDF divergiria da tela no primeiro ajuste, e o número
conferido deixaria de ser o número impresso — que é o que ninguém pode descobrir depois de
assinar.

### A folha fala com quem a recebe

O papel vai para o participante, então os textos se invertem na impressão: "A receber" vira
**"Você deve"**, "A pagar" vira **"Você tem a receber"**, e a frase do saldo acompanha. Manter
o texto da tela faria quem recebe ler a própria dívida como crédito, e o acerto começaria com
os dois lados entendendo coisas opostas.

Os dois textos ficam no **mesmo lugar** do JSX, um marcado `sem-impressao` e outro
`apenas-impressao-inline`. Quem editar um vê o outro ao lado — separá-los em constantes
distantes é como o texto da tela seria corrigido esquecendo o do papel.

`.apenas-impressao` vira `display: flex`, que é nível de bloco e arrancaria um trecho de texto
para uma linha própria. Daí a variante `-inline`, para o par tela/papel dentro de uma frase.

As **assinaturas saíram**. A folha é enviada ao participante como demonstrativo, e não
assinada em duas vias na frente um do outro — o espaço reservado só ocupava o rodapé.

### A quebra de página é por linha, nunca por seção

`break-inside: avoid` numa `section` parece proteger o agrupamento e faz o contrário: a seção
de lançamentos raramente cabe no que sobrou da primeira página, então o navegador a empurra
**inteira** para a seguinte — e a primeira sai com o resumo e um palmo de branco. Quanto mais
lançamentos, maior o buraco. Foi assim que a impressão passou a gastar uma folha só com o
resumo.

O que precisa ficar inteiro é a **linha**: um lançamento partido ao meio, com a descrição numa
página e o valor na outra, é ilegível. A seção atravessa a quebra à vontade, e
`break-after: avoid` nos títulos impede que um deles fique órfão no rodapé.

O `min-h-dvh` da casca do app também é neutralizado na impressão. Ele reserva a altura da
janela para a barra inferior grudar embaixo; no papel isso vira uma página inteira de altura
mínima antes de o conteúdo começar — o mesmo branco, por outro caminho.

## A hierarquia do resumo

O **saldo abre** o resumo, grande, e os totais que o formam vêm abaixo. Ele vinha por último e
do tamanho dos parciais — mas é o número da conversa, e os parciais só existem para explicar
de onde ele saiu.

**Sem sinal.** `+R$ 50` não informa quem paga quem; "Fulano deve a você" informa. A regra do
projeto de nunca deixar a cor sozinha continua valendo — o que acompanha a cor aqui é a frase,
que é mais explícita que um `+`. Por isso o valor vai em módulo, com `tom` explícito em vez de
`automatico`.

Cada total mostra **quanto dele já venceu**, quando há. R$ 500 a receber com R$ 450 vencidos
não é a mesma situação de R$ 500 que ainda vão vencer, e o total sozinho não distingue as duas.

O mesmo corte separa a lista: dentro de cada lado, **vencidos** antes de **a vencer** — numa
conversa de acerto é pelas vencidas que se começa. O critério é `atrasado` (venceu e não teve
baixa), e não o mês do vencimento: conta que venceu dia 5 deste mês está tão vencida quanto a
de junho.

Os títulos das seções ganharam tamanho e a cor semântica do lado — azul de entrada em "A
receber", laranja de saída em "A pagar" —, as mesmas do resto do app. A descrição em texto
corrido saiu: o título colorido já diz o que a linha seguinte repetia.

## De onde a linha veio: cartão e data da compra

`origensNoCartao` resolve, numa consulta só, o cartão e a data de compra das obrigações que
nasceram de fatura. Uma consulta por linha faria trinta idas ao banco num fechamento de trinta
compras.

Precisa ser consulta à parte porque `Obligation.originId` é **texto solto, sem chave
estrangeira**: ele aponta ora para uma cota, ora para uma despesa de grupo, ora para uma
fatura, e um `originId` por tipo multiplicaria colunas nulas na maior parte das linhas. O
preço é este passo extra.

`CARD_ENTRY` aponta para a **cota** (`EntryShare`) e não para o lançamento — com N cotas por
compra, apontar para o lançamento tornaria impossível saber qual obrigação é de quem. `INVOICE`
aponta para a fatura, que não tem data de compra: ela é o agregado do mês, e o fechamento dela
é o que mais se aproxima de "quando isto foi lançado".

Daí saem três coisas na tela:

- **`dataDoLancamento`**, ao lado do vencimento. As duas respondem perguntas diferentes: quando
  foi identifica o gasto para quem confere o papel, quando vence decide se está atrasado. Uma
  compra de 3 de agosto vence em 6 de setembro, e só o vencimento não diz que gasto foi esse.
- **O cartão e o mês da fatura na linha**, com a cor do cartão. Os dois: sem o cartão, quem
  racha dois cartões com a mesma pessoa não sabe onde conferir; sem o mês, não sabe qual fatura
  abrir — o fechamento junta o que está em aberto de vários meses, e o cartão sozinho não
  localiza a compra. `referenceMonth` é `CHAR(7)`, então vem com `trim`: o Postgres devolve o
  texto preenchido à direita.
- **`totaisPorCartao` no resumo**, do maior para o menor. "O que é do Nubank" é a pergunta que
  se faz antes de conferir linha por linha, e um total único obriga a somar as compras à mão.
  Fica vazio quando nada veio de fatura — um grupo "outros" repetiria o total logo acima.

## A lista de saldos

`GET /participantes/saldos?mes=AAAA-MM`, e a tela `/app/participantes`.

O fechamento já respondia "quanto eu tenho com fulano", mas para **uma** pessoa por vez —
descobrir com quem havia pendência exigia abrir uma tela por participante, que é a primeira
pergunta que se faz.

O recorte é o mesmo do fechamento: tudo que vence **até** o fim do mês. Uma conta de junho
que ninguém pagou continua devida em agosto, e uma lista que só olhasse dentro do mês
esconderia justamente a dívida mais antiga.

Três decisões:

- **Uma consulta, agrupada em memória.** Uma por pessoa seria N consultas para montar uma
  tela, e a agenda cresce.
- **Um saldo com sinal**, e não dois campos e uma bandeira. Quem varre a lista quer saber de
  que lado está; somar duas colunas de cabeça a cada linha é o que a tela existe para
  evitar. As duas pontas ficam ao lado, em texto pequeno.
- **Quem está quite continua na tela**, numa faixa separada. "Não aparece" e "não deve nada"
  são coisas diferentes, e confundi-las faz procurar o cadastro achando que ele sumiu.

O mapa de ficha → participante é o mesmo do fechamento: quem tem conta aparece na agenda de
várias pessoas, e todas essas fichas são a mesma pessoa. Sem o mapa, a dívida que ele lançou
no meu nome ficaria fora do saldo — o caso em que os dois lados usam o sistema.
