# Rateio de grupo

O segundo pilar do README: em cada rolê um participante paga pelos demais, e no fim do mês
o sistema resolve **quem paga quem, o que é abatido e o saldo final**.

## Estrutura

```
Grupo  →  Rolê (evento, com data)  →  Despesa  →  Cotas
```

O grupo nasce com quem o criou já dentro. Um grupo sem o criador faria a despesa dele não
entrar no rateio, e o saldo fecharia errado na primeira conta.

Os membros são **pessoas da agenda do dono** — logo, o amigo do rolê participa sem precisar
ter conta, que é o que o README pede.

## A despesa

`POST /roles/:id/despesas` recebe quem pagou, o valor, e opcionalmente entre quem dividir e
as cotas explícitas.

- **Sem `participantes`**: divide entre todos os membros. É o caso comum, e digitar a lista
  inteira toda vez seria atrito à toa.
- **Com `cotas`**: divisão desigual. A soma tem de bater **exatamente** com o valor da
  despesa — aceitar diferença faria o rateio distribuir um total diferente do que foi
  gasto, e o erro só apareceria no fechamento, como um saldo que não zera.

Cada participante que não pagou passa a dever a sua cota a quem pagou. A cota de quem pagou
não vira obrigação: ninguém deve a si mesmo, e o banco recusaria a linha.

A obrigação aponta para a **cota** (`ExpenseShare`), não para a despesa, então cada uma fica
rastreável até a linha exata que a originou — o que importa quando só uma delas é acertada.

**Quem lança precisa estar na despesa** — como pagante ou entre quem divide — pela própria
ficha na casa ativa; senão, 422. O grupo é da casa, mas as obrigações caem no extrato privado
de quem está nelas, e um membro não cria dívida no nome de outro. A despesa guarda o autor
(`createdByUserId`, migration `20261221130000_autor_da_despesa_de_grupo`).

## Centavos

Toda a aritmética acontece em **centavos inteiros** (`packages/shared/src/rateio.ts`).
Dividir em reais com ponto flutuante perde centavo, e centavo perdido num rateio é saldo
que nunca fecha.

R$ 10,00 entre 3 vira **3,34 / 3,33 / 3,33**, e a soma volta a ser exatamente 10,00.
Truncar daria 9,99 e o grupo ficaria devendo um centavo a ninguém, para sempre. Os centavos
sobrando vão para os primeiros da lista — determinístico, para que recalcular o mesmo
rateio dê sempre o mesmo resultado.

## Fechamento

`GET /grupos/:id/fechamento?periodo=AAAA-MM` — prévia, sem gravar nada.
`POST /grupos/:id/fechamento` — fecha.

A prévia existe porque fechar liquida obrigações, e ninguém deve descobrir o resultado
depois de ele já ter acontecido.

### O saldo

Para cada participante: **quanto desembolsou − a soma das cotas dele**. É essa conta que o
README chama de "o que tem que abater" — quem pagou pelos outros tem a receber a diferença,
não o valor cheio que colocou.

Exemplo com Ana, Bruno e Carla, total de R$ 210,00 (cota de R$ 70,00 cada):

| Participante | Pagou  | Deveria | Saldo      |
| ------------ | ------ | ------- | ---------- |
| Ana          | 150,00 | 70,00   | **+80,00** |
| Bruno        | 60,00  | 70,00   | −10,00     |
| Carla        | 0,00   | 70,00   | −70,00     |

### A compensação

Estratégia gulosa: o maior devedor paga o maior credor, e repete
(`apps/api/src/lib/netting.ts`).

No exemplo acima, sem compensação seriam 4 cobranças (cada um devendo a cada pagante); com
ela são 2, ambas para a Ana. Um grupo de 5 pessoas com despesas cruzadas geraria dezenas de
transferências pequenas, e ninguém executa isso na vida real.

A estratégia gulosa **não** garante o mínimo absoluto de transferências — o problema ótimo é
NP-difícil —, mas garante no máximo **n−1** para n participantes, que já é a diferença entre
"quatro pagamentos" e "quatorze".

O desempate é por id, para que o mesmo conjunto de saldos produza sempre o mesmo plano.
Fechamento que muda de resultado a cada execução é impossível de conferir.

### O que o fechamento grava

Tudo numa transação: o `Settlement`, as transferências, e a liquidação das obrigações de quem
fecha. Um fechamento pela metade — transferências gravadas, obrigações de quem fechou ainda
abertas — faria o mês seguinte cobrar de novo o que já foi acertado.

As obrigações individuais são liquidadas porque foram **absorvidas** pelas transferências.
Mantê-las abertas cobraria duas vezes.

**Cada um quita o que é seu** (`ehDeQuemFecha` em `fechamento.service.ts`). Fechar liquida:

- as obrigações em que a ficha própria de quem fecha, na casa ativa, é devedora ou credora;
- as obrigações entre duas fichas **sem conta** (o amigo que deve a outro amigo), das
  despesas que quem fecha lançou — ou de qualquer despesa sem autor gravado.

As de outros membros ficam abertas: quitá-las seria escrever no extrato privado deles, em
lançamentos que quem fecha nem enxerga. O `Settlement` fica `OPEN` (com o plano gravado e
`closedAt` nulo) enquanto sobrar obrigação aberta no período, e outro membro pode fechar a
parte dele; vira `CLOSED` quando não sobra nenhuma. O plano sai das despesas, e não das
obrigações abertas, então é o mesmo em todo fechamento parcial. Quem fecha sem nada seu em
aberto recebe 422.

**Fechamentos simultâneos não quitam em dobro.** `fecharPeriodo` trava a linha do grupo
(`travarGrupo` em `groups/periodo.ts`, `SELECT … FOR UPDATE`) e depois as obrigações abertas do
período, e só então apura — tudo o que decide vem depois da trava. Dois fechamentos ao mesmo
tempo (duplo clique, dois membros) ficam em fila: o segundo apura com o acerto do primeiro já
gravado e recebe 422 quando não sobra nada seu, ou confirma o que o primeiro deixou pendente.
Lançar e excluir despesa entram na mesma fila, e também todo caminho que mexe em pagamento de
obrigação de grupo (baixa, remover/estornar/confirmar pagamento, quitação por participante):
ver a ordem das travas abaixo.

### A ordem das travas

Todo caminho que mexe em pagamento trava as linhas na **mesma ordem** (`apps/api/src/lib/travas.ts`),
e só nela:

1. **Grupo** (`Group`), em ordem de id — quando alguma obrigação envolvida veio de despesa de
   grupo, ou quando o caminho é do próprio grupo (lançar, excluir despesa, fechar o período).
2. **Obrigações** (`Obligation`), em ordem de id (`ORDER BY id FOR UPDATE`).
3. Só então o resto: o `Settlement` do período (`sincronizarPeriodo`) e o contador de
   fechamento do `Space` (quitação por participante).

| Caminho                                     | Trava                                               |
| ------------------------------------------- | --------------------------------------------------- |
| Baixa, remover/estornar/confirmar pagamento | `travarParaPagamento`: grupo do título → título     |
| Quitação por participante                   | `travarParaPagamento`: grupos dos títulos → títulos |
| Fechar o período do grupo                   | grupo → obrigações abertas do período               |
| Lançar despesa                              | grupo                                               |
| Excluir despesa                             | grupo → obrigações da despesa                       |

Dois caminhos que travam as mesmas linhas na mesma ordem fazem fila; em ordens diferentes,
cada um seguraria o que o outro espera e o Postgres derrubaria um deles com deadlock. Tudo o
que decide — o "já declarado" da baixa, os pagamentos contados pela exclusão, o status do
período — é relido **depois** das travas, dentro da mesma transação. Assim:

- dois cliques em "Registrar baixa" gravam um pagamento; o segundo recebe 422 "Já existe
  pagamento declarado para o valor todo deste lançamento" (EXP-022);
- a baixa durante o fechamento do grupo espera o fechamento e recebe 422 em vez de somar ao
  acerto;
- excluir a despesa enquanto alguém dá baixa termina em 422 na exclusão (a baixa venceu) ou em
  404 "Lançamento não encontrado" na baixa (a exclusão venceu) — nunca os dois com sucesso, e
  nunca 500 (EXP-023);
- o status gravado do período é decidido por um caminho de cada vez, lendo o estado final
  (EXP-024). `sincronizarPeriodo` repete a trava do grupo por garantia; para quem já a tem, não
  custa nada.

**O status gravado acompanha as obrigações** (`sincronizarPeriodo` em `groups/periodo.ts`,
chamado por `recalcularSituacao` e ao lançar ou excluir despesa). Estornar o acerto ou lançar
despesa num período `CLOSED` o devolve a `OPEN` (`closedAt` nulo); confirmar o último acerto
pendente fecha o período `OPEN`. Por isso "Este período já foi fechado" (422) só aparece
quando de fato não sobra obrigação aberta — com obrigação sua aberta, a prévia oferece fechar
e o fechamento funciona.

A prévia conta em `obrigacoesSuas` só o que fechar de fato mexeria (`fecharMexeria`): a
obrigação em que quem pede já deixou o acerto pendente (devedor que fechou a parte dele) não
conta para ele, mas conta para quem recebe, que ainda tem a confirmar.

A liquidação é um **pagamento** de acerto (`Payment` com `adjustment: true`, observação
"Fechamento do grupo (AAAA-MM)"), pelo mesmo `registrarPagamento` da baixa, e não um
`settledAmount` gravado direto: assim `recalcularSituacao` continua sendo a fonte da verdade
e **Estornar baixa** desfaz o fechamento daquela obrigação. A confirmação segue
`nasceConfirmado`: quem fecha do lado que **deve** a outra conta deixa o acerto pendente; quem
fecha do lado que **recebe** confirma o que estava pendente e acerta o restante.

A saída diz o que aconteceu, para a tela não anunciar como quitado o que ficou para os outros:

| Campo                                      | O que é                                            |
| ------------------------------------------ | -------------------------------------------------- |
| `fechado`                                  | O período fechou por inteiro                       |
| `obrigacoesQuitadas`                       | Quantas obrigações este fechamento liquidou        |
| `obrigacoesEmAberto`                       | Quantas continuam abertas no período               |
| `obrigacoesSuas` (só na prévia)            | Quantas fechar agora liquidaria                    |
| `fechado` em `GET /grupos/:id/fechamentos` | Distingue o período fechado do fechado só em parte |

## Restrições

- Não se remove do grupo quem já participou de despesa: apagaria a cota por cascata e o
  saldo de todo mundo mudaria retroativamente, sem ninguém ter pago nada.
- Só quem lançou exclui a despesa, e não depois que alguma obrigação dela tem **pagamento**,
  confirmado ou pendente (o acerto de quem fechou a parte dele, a declaração do devedor): 422
  "Esta despesa já tem pagamento registrado e não pode ser excluída. Estorne o pagamento
  antes". Sumiria com o registro de um dinheiro que já trocou de mãos, e o fechamento ficaria
  "Parcial" para sempre. Despesa sem autor gravado: exclui quem está nela e em toda obrigação
  dela com a ficha de outra conta.
- Um período fechado por inteiro não fecha de novo (422) — a não ser que volte a ter
  obrigação aberta (estorno, despesa nova), quando ele reabre e fecha como qualquer outro.
- O período é delimitado pela **data do rolê**, não pela data de cadastro da despesa —
  lançar hoje uma conta do mês passado a coloca no mês certo.
