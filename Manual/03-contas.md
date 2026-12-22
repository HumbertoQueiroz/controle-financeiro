# 3. Contas a receber e a pagar

São duas telas com o mesmo funcionamento, trocando apenas o lado do dinheiro.

- **A receber** — salário, reembolsos, o que alguém lhe deve.
- **A pagar** — aluguel, assinaturas, a fatura do cartão, sua parte no rateio.

## Filtrar o que aparece

No topo, as setas escolhem o mês. **Até o dia 5 a tela abre no mês corrente; a partir do dia
6, no mês seguinte** — a fatura do mês que acabou já venceu e o salário entrou, e quem abre
contas a pagar depois disso está tratando do próximo. Abaixo, três filtros:

| Filtro        | Mostra                            |
| ------------- | --------------------------------- |
| **Em aberto** | O que ainda não foi pago (padrão) |
| **Baixadas**  | O que já foi pago                 |
| **Todas**     | Tudo                              |

## Lançar uma conta

Toque em **Nova entrada** ou **Nova saída**.

| Campo                   | Observação                                      |
| ----------------------- | ----------------------------------------------- |
| **Descrição**           | O que é: "Salário", "Aluguel", "Conta de luz"   |
| **Valor**               | Maior que zero                                  |
| **De quem / Para quem** | Opcional. Quem paga ou recebe                   |
| **Forma de pagamento**  | Dinheiro, permuta, vale alimentação ou cartão   |
| **Se repete todo mês**  | Marque para criar uma recorrência (veja abaixo) |
| **Categoria**           | Opcional. Em quê o dinheiro entra ou sai        |
| **Vencimento**          | Quando vence                                    |

Numa casa compartilhada, **De quem / Para quem** lista também os outros membros da casa,
além das pessoas cadastradas. Só a sua própria ficha fica de fora, porque ela já é a opção
vazia.

O campo de contraparte é livre e opcional: para lançar o salário você escreve "Empresa X"
sem precisar cadastrar a empresa como pessoa. A lista de pessoas é para quem participa das
suas contas, não para toda origem de dinheiro.

## Cadastrar o que se repete todo mês

Ao marcar **Se repete todo mês**, os campos mudam:

| Campo                 | Observação                                              |
| --------------------- | ------------------------------------------------------- |
| **Dia do vencimento** | Em meses que não têm esse dia, cai no último dia do mês |
| **A partir de**       | Primeiro mês em que passa a valer                       |
| **Até**               | Opcional. Sem preencher, não tem prazo                  |

A partir daí, toda vez que você abrir um mês dentro da vigência, a parcela daquele mês é
criada sozinha.

**Cada parcela é um lançamento de verdade**, não um cálculo de tela. Isso significa que
você pode dar baixa em uma delas, corrigir o valor de um mês específico (o mês que veio
menor) e ver o que de fato aconteceu, mês a mês.

Abrir o mesmo mês duas vezes, ou em duas abas, não duplica nada.

## Filtrar a lista

Abaixo dos botões de situação há uma segunda linha. Ela tem dois grupos:

- **Por forma de pagamento** — Dinheiro, Vale alimentação, Cartão de crédito, Permuta. Um
  para cada, sem agrupar: cada forma sai de um bolso diferente.
- **Por origem** — Só faturas, Rateio, Repasse de cartão, Recorrentes. Responde de onde o
  lançamento veio, não como ele se paga.

São dois eixos independentes: "Em aberto" continua valendo quando você escolhe "Faturas".

> **O que você está vendo fica no endereço.** Mês, situação e filtro entram na URL, então o
> botão voltar do navegador funciona, recarregar a página não perde o lugar, e o link que
> você copiar abre exatamente a mesma lista para quem receber.

## Dar baixa

É o registro de que o dinheiro se moveu. Toque em **Dar baixa** no lançamento.

| Campo             | Observação                                           |
| ----------------- | ---------------------------------------------------- |
| **Data da baixa** | Vem preenchida com hoje, mas é editável              |
| **Valor pago**    | Vem com o valor do título. Mude se pagou outro valor |
| **Observação**    | Opcional                                             |

**Mude a data quando o pagamento não foi hoje.** Se você paga na sexta e registra no
domingo, deixar a data de hoje joga o valor para o caixa da semana errada — e na virada do
mês, para o mês errado.

A observação é opcional mas útil: "paguei em dinheiro", "o Bruno me pagou por Pix". É o que
resolve a dúvida quando você reler isso daqui a três meses.

### Quando o valor pago é diferente

Pagar valor diferente do título é normal, e o campo aceita.

**Pagou a mais?** A diferença são juros ou multa. A tela avisa quanto foi, e o título fica
quitado. Nada mais a fazer.

**Pagou a menos?** A tela pergunta o que aconteceu, porque só você sabe:

| Escolha                 | O que acontece                                       |
| ----------------------- | ---------------------------------------------------- |
| **Desconto**            | O título fica quitado. A diferença é registrada      |
| **Paguei só uma parte** | O título fica **Parcial** e o resto continua devendo |

No caso da parcela, você pode dar baixa quantas vezes precisar, cada uma com sua data e
observação. O lançamento só sai do "em aberto" quando o total é atingido, e a data da baixa
passa a ser a do último pagamento — o que quitou.

Tocar duas vezes em **Registrar baixa** registra um pagamento só. O mesmo vale para
**Confirmar pagamento**, **Não recebi**, **Remover**, **Estornar baixa** e **Adiar**.

Se a conta deixou de existir enquanto o painel estava aberto — a despesa do rolê foi excluída
ao mesmo tempo, por exemplo —, a baixa é recusada com **"Lançamento não encontrado"** e a
lista é recarregada.

> **O desconto não reduz o valor do título.** Ele entra como uma linha à parte, e é isso que
> mantém no histórico quanto a dívida era de verdade. Ele também **não** mexe no saldo da sua
> conta bancária: nada saiu do banco.

## Quando a dívida é com outra pessoa do sistema

Se quem lhe deve — ou a quem você deve — também tem conta aqui, a baixa tem uma etapa a
mais: **quem recebe confirma**.

| Quem dá a baixa | O que acontece                                                       |
| --------------- | -------------------------------------------------------------------- |
| Você, credor    | Vale na hora. A dívida é abatida                                     |
| Quem lhe deve   | Fica **pendente de confirmação** e não abate nada até você confirmar |

A razão é simples: quem paga sabe que pagou, mas só quem recebe sabe se o dinheiro chegou.
Sem a confirmação, a outra pessoa quitaria a dívida com você sozinha, e a conta sumiria da
sua lista de a receber sem nada ter entrado.

O pagamento pendente **aparece para os dois**, com a etiqueta "Pendente de confirmação".
Quem declarou precisa ver que o anúncio foi registrado; quem recebe precisa ver que há algo
esperando.

### Confirmar ou recusar

No lançamento, toque em **Pagamentos** para ver o histórico. Em cada pagamento pendente:

- **Confirmar pagamento** — reconhece que o dinheiro chegou. A dívida é abatida na hora.
- **Não recebi** — apaga a declaração e a conta continua em aberto.

Enquanto houver uma declaração pendente do valor todo, a outra pessoa não consegue declarar
de novo. Isso evita a lista encher de anúncios repetidos enquanto você não olha.

> Se a pessoa **não** tem conta no sistema, nada disso se aplica: você é quem controla o
> lançamento dos dois lados, e a baixa vale assim que você a registra.

## Lançamentos "Só leitura"

Um lançamento com o selo **Só leitura** é um que você vê mas não altera: chegou a ele pela
visão que outro membro da casa liberou, ou ele foi lançado em outra casa. Nele somem
**Editar**, **Excluir**, **Adiar**, **Dar baixa**, **Estornar baixa** e os botões de
confirmar ou remover pagamento; **Pagamentos** continua disponível para consulta. A única
exceção é a dívida sua lançada em outra casa: **Dar baixa** continua, e o pagamento fica
pendente até quem recebe confirmar. Os detalhes estão em [Família](15-familia.md).

## Estornar uma baixa

Toque em **Estornar baixa**. O lançamento volta ao previsto e todos os pagamentos dele são
apagados — inclusive os que ainda aguardavam confirmação.

Estornar é o caminho para corrigir erros: enquanto houver baixa, o sistema recusa alterar o
valor e excluir o lançamento. Não é implicância — apagar um lançamento pago sumiria com o
registro de um dinheiro que trocou de mãos, e mudar o valor para menos do que já foi pago
deixaria a conta com um saldo impossível.

## Editar um lançamento

Toque no **lápis**. O painel abre **com os dados do título** — descrição, valor, vencimento,
forma de pagamento, quem paga ou de quem se recebe, categoria e observação. É para corrigir o
que está lá, não para preencher de novo.

Trocar a pessoa funciona: escolher outra passa a conta para ela. Quando a contraparte é só um
nome escrito — "Empresa X", que não está na sua agenda —, o seletor abre vazio e o texto
abaixo dele diz quem é hoje.

> **Digitar ou colar valor funciona no formato que você tem em mãos.** `R$ 1.909,26`,
> `1.909,26`, `1909,26` ou `1909.26` entram todos como mil novecentos e nove e vinte e seis
> centavos. Ao sair do campo (ou apertar Enter), ele mostra o valor como foi entendido —
> `1909.26` —, para você conferir antes de salvar. Vale para todo campo de valor do sistema.

Só aparece em lançamentos que você criou à mão (avulsos e recorrentes). O **valor** exige
estornar a baixa primeiro: baixar R$ 100 e depois dizer que a conta era de R$ 50 deixaria a
conta com um saldo impossível.

## Atrasados de meses anteriores

O que venceu em **outro mês** e ninguém pagou aparece numa seção própria, **acima** da lista do
mês aberto: **Atrasados de meses anteriores**, com a quantidade e o total.

Ela existe porque a conta esquecida em agosto não desaparecia — ela só ficava invisível. Ao
virar para setembro, a lista mostrava setembro, e achar a dívida velha exigia voltar o mês à
mão e lembrar que ela estava lá.

Os botões são os mesmos das outras linhas: **dar baixa**, **editar**, **excluir** e — o que
costuma resolver o caso — **Adiar** (ou **Pular**, no a receber), para quando você conversou
com a outra ponta e o combinado passou para o mês que vem. Adiando, a conta sai dos atrasados
e vira uma conta normal do mês de destino.

> **O orçamento do mês não conta esses atrasados.** Lá o mês é delimitado pelo vencimento: a
> conta de agosto pertence a agosto, e somá-la em setembro faria o mesmo valor aparecer duas
> vezes no total do ano. A seção é da tela de contas, que responde outra pergunta — o que
> falta resolver.

Em **Baixadas** a seção não aparece: atrasado é, por definição, o que ainda não foi pago.

## Adiar uma conta para o mês seguinte

Não pagou este mês? Toque em **Adiar**. Do lado de a receber o botão se chama **Pular** — é o
amigo que combinou de te pagar mês que vem, ou o dinheiro que você emprestou e ele vai
devolver depois.

**É o mesmo título que muda de data**, e não um novo. O combinado mudou a data, não criou uma
dívida nova — dois títulos fariam o mesmo valor aparecer duas vezes num relatório de vários
meses, e o saldo com aquela pessoa sairia dobrado.

O dia é preservado: uma conta do dia 10 adiada segue vencendo dia 10. Em mês que não tem o
dia (31 em fevereiro), cai no último dia.

Você pode escrever o **motivo**, e ele é somado à observação do título — não substitui a que
já estava lá.

A linha passa a mostrar **de que mês a conta veio**. É essa marca que responde, três meses
depois, "há quanto tempo estou empurrando isto".

> **Não dá para adiar** o que já teve baixa (estorne primeiro: o dinheiro já se moveu, e mudar
> o vencimento jogaria um pagamento de agosto no orçamento de setembro), nem a fatura do
> cartão — ela vence no dia do cartão, e a data se muda [no cartão](04-cartao.md).

## Excluir

Só aparece em lançamentos que você criou à mão (avulsos e recorrentes) e que ainda não têm
baixa.

**Excluir uma conta que veio de uma recorrência apaga só aquele mês.** A recorrência
continua viva: o mês seguinte nasce normalmente. É o jeito de dizer "este mês não teve" — o
aluguel que você não pagou porque estava viajando, a assinatura que não foi cobrada. Para
encerrar de vez, use a tela de recorrências.

**Toda exclusão do sistema pede confirmação**, e o aviso diz o que vai acontecer de verdade —
o que some, o que fica e se dá para desfazer. Não é um "tem certeza?" genérico: excluir uma
pessoa que já participa de dívidas, por exemplo, mantém os valores e apaga só quem ela era.

### A fatura vem repartida

Quando a fatura tem rateio, embaixo do valor cheio aparece **quanto é de cada um — você
inclusive**, do maior para o menor, com a cor de cada pessoa. A sua linha vem em destaque.

O valor de cima continua sendo o que o **banco cobra**, porque é ele que a baixa registra. A
divisão embaixo responde a outra pergunta: quanto daquilo é seu de verdade, e quanto volta de
quem.

Os números batem com o **fechamento** de cada pessoa. São a mesma coisa: a cota dela.

**A fatura de cartão que só tem previsões pode ser apagada daqui.** É o caso do mês em que
uma assinatura foi projetada e nenhuma cobrança apareceu: não há dívida, só planejamento.
Apagar remove a fatura e as projeções daquele mês; o cartão volta a projetar no mês seguinte.
Se a fatura tiver qualquer lançamento vindo do extrato, o botão não aparece — essas compras
se apagam na tela da fatura, uma a uma.

Fatura, rateio e repasse **não se editam aqui**: eles vêm de outra tela, e alterar por aqui
deixaria o valor diferente do que os originou. Corrija na origem — na fatura do cartão, na
despesa do grupo.

## O que significam as etiquetas

| Etiqueta     | Significado                                   |
| ------------ | --------------------------------------------- |
| **Baixado**  | Pago por inteiro                              |
| **Parcial**  | Pago em parte; o valor mostrado é o que falta |
| **Atrasado** | Venceu e ainda não foi pago                   |

"Atrasado" vem escrito, e não só em vermelho, para não depender da cor.
