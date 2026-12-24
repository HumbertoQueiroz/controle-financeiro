# Contas por família (espaço)

A filosofia veio do Peculium: os cadastros deixam de pertencer a um usuário e passam a
pertencer a um **espaço** — a casa. Cada pessoa da família entra como **membro**, com um
**papel**. O papel diz o que ela pode **fazer**; a **privacidade** diz o que ela **vê**, e
nenhum papel atravessa a privacidade — nem o dono.

## Decisões

| Pergunta                       | Decisão                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------ |
| Escopo                         | Espaço completo: toda tabela de cadastro ganhou `spaceId`, e é ele que filtra. |
| Papéis                         | Os quatro do Peculium: dono, editor, colaborador e leitor.                     |
| Privacidade                    | Privada por padrão, com liberação de visão total por pessoa.                   |
| Amigos de rolê e `ReportGrant` | Continuam fora do espaço, como antes.                                          |

## Modelo

| Tabela                | Papel                                                                                                              |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `Space`               | A casa. Guarda o nome e o `nextSettlementNumber` (a numeração dos fechamentos é da casa).                          |
| `Member`              | Usuário dentro do espaço, com `role` (`OWNER`, `EDITOR`, `COLLABORATOR`, `VIEWER`). Único por `(spaceId, userId)`. |
| `ViewGrant`           | `fromUser` libera para `toUser` a visão total dos próprios lançamentos naquele espaço.                             |
| `SpaceInvite`         | Convite com papel e, opcionalmente, a pessoa já cadastrada a vincular. Só o hash do token.                         |
| `ChangeRequest`       | Pedido de alteração de um lançamento, com a proposta em JSON e a decisão.                                          |
| `User.defaultSpaceId` | A casa que abre quando a requisição não diz qual.                                                                  |

`spaceId` foi acrescentado a `Person`, `CreditCard`, `Group`, `Recurrence`, `Category`,
`BankAccount`, `Merchant`, `ParticipantSettlement` e `SettlementSchedule`. Os campos
`ownerId`/`ownerUserId` **continuam**, e passaram a significar **quem cadastrou** (o autor),
não mais o escopo. As chaves únicas que eram por dono viraram por espaço: `Person
(spaceId, userId)`, `Category (spaceId, name)`, `BankAccount (spaceId, name)`, `Merchant
(spaceId, descriptionKey)`, `ParticipantSettlement (spaceId, number)`.

`Obligation` não tem `spaceId`: ela pertence às duas fichas (devedor e credor), e são as
fichas que estão num espaço.

### Migração dos dados existentes

A migration `20261221120000_espaco_familiar` cria **um espaço por usuário** ("Casa de
{primeiro nome}"), com ele como dono e esse espaço como padrão, e preenche o `spaceId` de
cada cadastro com o espaço do antigo dono. Quem usava o sistema sozinho continua vendo
exatamente o que via.

Antes de aplicar em produção, ensaie num dump do banco.

## Contexto da requisição

O `requireAuth` (`apps/api/src/plugins/auth.ts`) resolve, a cada requisição:

1. o espaço: o do cabeçalho **`x-espaco`**, ou o padrão do usuário. Pedir um espaço do qual
   não se é membro dá **403** — cair no padrão em silêncio mostraria a casa errada;
2. o papel do usuário nesse espaço;
3. a guarda de papel: **GET pede leitor, os demais métodos pedem editor**, salvo a rota
   declarar `config: { papel: '...' }`. O padrão é o restritivo; a rota que aceita menos diz
   que aceita.

O resultado fica em `request.contexto` (`Contexto` em `apps/api/src/lib/contexto.ts`), e é ele
que os services recebem no lugar do antigo `userId`.

Rotas da **conta da pessoa** (senha, termos, LGPD, compartilhamento de relatório) são
marcadas com `rotasDaPessoa(app)` e aceitam qualquer papel: o leitor de uma casa continua
dono da própria conta.

Sem padrão válido (saiu da casa que era o padrão), o `requireAuth` adota o primeiro espaço
em que a pessoa está, ou cria um próprio.

## Privacidade

A regra inteira cabe em `fichasVisiveis(prisma, ctx)`: vê-se a obrigação em que uma destas
fichas é devedora ou credora —

- a ficha do próprio usuário no espaço ativo;
- as fichas, no espaço ativo, de quem liberou a visão total para ele (`ViewGrant`);
- **no espaço padrão**, as fichas dele em espaços dos quais **não** é membro — a dívida que o
  amigo lançou na casa dele, como sempre funcionou.

Coisas com autor (cartão e o que pende dele, recorrência, fechamento por participante)
seguem `autoresVisiveis(prisma, ctx)`: o próprio usuário e quem liberou a visão para ele.

Cadastros da casa (pessoas, categorias, contas bancárias, fornecedores, grupos) são vistos
por todos os membros do espaço.

**Visão é só visão.** Ver e alterar são filtros diferentes (`Acesso = 'leitura' | 'escrita'`
em `apps/api/src/lib/contexto.ts`):

- Altera um lançamento — editar, excluir, adiar, dar baixa, estornar, remover ou confirmar
  pagamento, classificar em lote, quitar no fechamento — só quem está nele pela **própria
  ficha na casa ativa** (`fichasPara(prisma, ctx, 'escrita')`). Altera cartão, fatura,
  linha de fatura, importação, parcelamento e recorrência só o autor (`autoresPara(..., 'escrita')`).
- A liberação de visão (`ViewGrant`) dá **só leitura**: quem a recebe vê tudo de quem
  liberou e não mexe em nada disso — nem sendo dono da casa. Para corrigir, o colaborador
  pede alteração, e quem está no lançamento decide.
- Quem está **fora da casa** só lê: o ex-membro, o amigo ligado a uma ficha daqui e todo o
  ramo do espaço padrão acima. A dívida que o amigo lançou na casa dele aparece, mas é
  quitada por quem está lá. A única escrita de fora é a **declaração de pagamento** de quem
  deve: ela nasce pendente e só abate quando quem recebe confirma (`carregarParaBaixa` em
  `entries.service.ts`); baixa que nasceria confirmada continua exigindo a ficha própria.
  Quem declarou **remove a própria declaração enquanto pendente** (remover pagamento ou
  estornar, pela mesma guarda); depois de confirmada, só quem recebe estorna. A regra vale
  para todo devedor cujo pagamento nasce pendente, de dentro ou de fora da casa.
- **Rateio de grupo.** O grupo e o rolê são da casa, mas a despesa gera obrigações privadas:
  - só lança a despesa quem paga ou participa dela pela própria ficha (422 se não);
  - exclui quem a lançou (`GroupExpense.createdByUserId`), enquanto nenhuma obrigação dela tem
    pagamento, nem pendente (422 pedindo o estorno antes). As
    despesas anteriores ao campo (autor nulo) são excluídas por quem está nelas pela própria
    ficha **e** em toda obrigação dela que envolve a ficha de outra conta — obrigação só entre
    fichas sem conta não é de ninguém e não bloqueia;
  - **fechar o período quita só o que é de quem fecha**: as obrigações em que a ficha própria
    dele é devedora ou credora, e as entre fichas sem conta das despesas que ele lançou (sem
    autor gravado, de quem fecha). As demais ficam abertas e o período fica `OPEN` até não
    sobrar nenhuma. Fechamentos simultâneos entram em fila (trava do grupo), e o período
    fechado reabre quando volta a ter obrigação aberta. Detalhes em
    [rateio-de-grupo.md](rateio-de-grupo.md#o-que-o-fechamento-grava).
- **A ficha "Eu".** A ficha própria nasce "Eu", o apelido que o dono vê. Para qualquer outra
  conta — outro membro, quem está fora —, a ficha ligada a outra conta que ainda se chama "Eu"
  sai com o nome da conta (`nomeDaFicha` em `lib/nome-da-ficha.ts`), em Pessoas, contraparte
  de lançamento, membros, despesas e plano do fechamento do grupo, participantes, busca, avisos,
  titular de cartão e relatórios. O dado não muda: só o dono da ficha continua vendo "Eu".
  Só quando a conta é **membro da casa da ficha** (EXP-026): o vínculo por e-mail não pede
  aceite, e uma ficha "Eu" vinculada ao e-mail de quem está fora revelaria o nome da conta
  dele. Nesse caso a ficha sai como "Pessoa sem nome".
- **Pedido de alteração** só é aceito quando há quem decida: outro membro da casa ativa, com
  papel de editar, no lançamento pela própria ficha (`fichasQueDecidemPedidos` em
  `lib/contexto.ts`). Sem ele — a dívida lançada na casa de outra pessoa, vista de fora —,
  `POST /solicitacoes` responde 422, e a saída do lançamento traz `podePedirAlteracao: false`.
- **Compra de fatura é da fatura.** A obrigação `CARD_ENTRY` (a cota de uma compra repassada
  a alguém) entra em **A pagar** só para a ficha **devedora** dela. Com a visão liberada, a
  dívida da Ana com o titular não vira conta a pagar do titular — o que ele paga ao banco é a
  fatura inteira (`INVOICE`), e a compra continua sendo linha da fatura. O orçamento lê
  `listar(..., { soDoUsuario: true })` pelo mesmo motivo: só o que é da ficha de quem olha.
- **Resumo do cartão para o familiar** (`entries/resumo-do-familiar.ts`). A compra repassada
  a um **membro da casa** no cartão de **outro membro** sai marcada com `resumoDoCartao: true`,
  e a tela de contas a junta numa linha por cartão e fatura ("sua parte no cartão de
  Humberto"). Vencimento e limite disponível são do titular, e ele os libera pessoa a pessoa
  em `CardAccess` (`showDueDate`, `showLimit`), na edição do cartão:
  - sem `showDueDate`, o vencimento sai **no dia 1º do mês em que vence** e com
    `vencimentoOculto: true` — a conta cai no mês certo e o dia nem chega ao navegador;
    `atrasado` só conta o que venceu em mês passado, para não revelar o dia por tabela;
  - sem `showLimit`, `GET /cartoes/que-uso` devolve `disponivel: null`.
    Fica fora do resumo quem recebeu a **visão total** do titular (já vê tudo dele) e quem está
    **fora da casa** do cartão (o amigo continua vendo a compra como sempre viu). Só o titular
    consulta e muda a liberação (`GET`/`PUT /cartoes/:id/acessos`, 404 para os demais).
- **Recorrência**: abrir um mês gera só as parcelas das recorrências do próprio usuário
  (`autoresPara(..., 'escrita')`). Com a visão liberada, as parcelas de quem liberou aparecem
  depois que ele as gera; ler não grava no extrato alheio.

O que não se pode alterar responde 404, o mesmo de um id que não existe. A saída do
lançamento traz `somenteLeitura: true` quando a pessoa só o vê, para a tela esconder os
botões de alteração, `podeDeclararPagamento` para a exceção acima, `podePedirAlteracao` para
o botão de pedir alteração, e em cada pagamento `podeRemover`.

## Papéis

| Papel       | Pode                                                                                                                                                                                                                                                                                                                      |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dono        | Tudo; único que convida, troca papel, tira membro, renomeia a casa e liga uma ficha da casa a uma conta (`/pessoas/:id/vinculo` e o `pessoaId` do convite de relatório) — quem ganha a ligação passa a ver todo lançamento daquela ficha. A casa tem sempre pelo menos um dono (rebaixar ou tirar o último responde 422). |
| Editor      | Lançar, editar, importar fatura, ratear, fechar contas, decidir solicitações dos próprios lançamentos.                                                                                                                                                                                                                    |
| Colaborador | Ver e pedir alteração (`POST /solicitacoes`).                                                                                                                                                                                                                                                                             |
| Leitor      | Ver.                                                                                                                                                                                                                                                                                                                      |

Qualquer membro pode **sair** da casa e **liberar a própria visão**.

## Rotas

| Rota                                          | Papel mínimo | O que faz                                                                                   |
| --------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------- |
| `GET /espacos`                                | leitor       | As casas do usuário, com papel e qual é a padrão.                                           |
| `POST /espacos`                               | — (pessoal)  | Cria outra casa; quem cria é dono e ganha a ficha. Não troca o padrão.                      |
| `PUT /espacos/padrao`                         | — (pessoal)  | Escolhe a casa que abre ao entrar.                                                          |
| `GET /familia`                                | leitor       | Membros da casa ativa; convites pendentes só para o dono.                                   |
| `PATCH /familia`                              | dono         | Renomeia a casa.                                                                            |
| `PATCH /familia/membros/:usuarioId`           | dono         | Troca o papel.                                                                              |
| `DELETE /familia/membros/:usuarioId`          | leitor       | Dono tira alguém; qualquer um tira a si mesmo. A ficha fica, o acesso e as liberações saem. |
| `POST /familia/convites`                      | dono         | Gera o link (`/convite-familia/:token`) e o do WhatsApp.                                    |
| `DELETE /familia/convites/:id`                | dono         | Cancela o convite.                                                                          |
| `GET/POST/DELETE /familia/visao`              | leitor       | Lista, concede e desfaz a liberação de visão total.                                         |
| `GET /solicitacoes`, `/solicitacoes/contagem` | leitor       | As que eu fiz e as que posso decidir; o número para o selo.                                 |
| `POST /solicitacoes`                          | colaborador  | Pede alteração de um lançamento visível.                                                    |
| `POST /solicitacoes/:id/aprovar` / `recusar`  | editor       | Quem está no lançamento pela própria ficha decide; ninguém decide o próprio pedido.         |
| `GET /convite-familia/:token`                 | público      | Casa, quem convidou e o papel.                                                              |
| `POST /convite-familia/:token/aceitar`        | público      | Quem não tem conta cria a conta (com casa própria) e entra.                                 |
| `POST /convite-familia/:token/entrar`         | logado       | Quem já tem conta entra — só se o e-mail da sessão for o do convite.                        |

### Cartão de outro membro

| Rota                                  | Papel   | O que faz                                                                                                                                                          |
| ------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /cartoes/que-uso`                | leitor  | Cartões de outros membros em que você tem compra em aberto: nome, titular, sua parte; vencimento e disponível só se liberados                                      |
| `GET /cartoes/que-uso/:id/compras`    | leitor  | As suas compras nesse cartão, como lançamentos seus (categoria, pagamentos, baixa). Filtra pela sua ficha devedora; 404 para o titular e para cartão de outra casa |
| `GET /cartoes/:id/acessos`            | titular | Os outros membros da casa e o que cada um vê do cartão                                                                                                             |
| `PUT /cartoes/:id/acessos/:usuarioId` | titular | Liberar ou recolher `verVencimento` e `verLimite` para um membro                                                                                                   |

### Convite

Se o convite aponta para uma pessoa cadastrada **sem conta**, o aceite liga essa pessoa à
conta, e o histórico dela passa a aparecer para quem entrou. Sem pessoa indicada, o aceite
reaproveita a ficha que já aponte para a conta naquele espaço ou cria uma.

Convidar de novo o mesmo e-mail para a mesma casa **substitui** o convite pendente: o
anterior é revogado na mesma transação (com trava no espaço), e só o link novo vale.

Quem já tem conta **não** aceita digitando a senha na página do convite (como no convite de
relatório): entrar numa casa dá poder de lançar em nome dela, e isso pede a sessão de verdade.

### Solicitação de alteração

A proposta usa o mesmo schema da edição de lançamento (`atualizarLancamentoSchema`), e
aprovar chama a **mesma** função de edição, como quem aprova: a validação, a regra de saldo
e a guarda de escrita são as dela. Por isso só decide quem está no lançamento pela própria
ficha: quem o vê só pela liberação de visão não o edita, e não aprova — nem o dono da casa. A proposta é validada de novo na aprovação — JSON
vindo do banco não prova nada.

**Contestação de compra ("Não fui eu").** Quem deve uma cota `CARD_ENTRY` no cartão de outro
membro pede, por `POST /solicitacoes/contestar`, para tirá-la da conta dele. É um
`ChangeRequest` com `changes = { contestacao: true }` e mensagem padrão "Não fui eu" — sem
coluna nova. Só a própria cota, `OPEN` e sem pagamento (422 se já houve pagamento; 404 para a
cota de outra pessoa); quem decide é o titular, credor da cota. Aprovar cancela a obrigação,
apaga a cota e roda `sincronizarRateio` — o mesmo caminho de tirar alguém do rateio na fatura
—, e a compra volta a ser só do titular. Se um pagamento entrou depois do pedido, a aprovação
recusa (422) e o pedido volta a esperar. A saída do lançamento traz `podeContestar` e a da
solicitação, `contestacao`.

## Front

- `lib/api.ts` guarda o espaço escolhido em `localStorage` e manda `x-espaco` em toda chamada.
  Se a API responder que a pessoa não participa daquele espaço, a escolha é esquecida e a
  página recarrega no padrão.
- `features/espaco/use-espaco.ts`: `useEspacos`, `useEspacoAtivo`, `usePapel` e
  `useTrocarEspaco` (trocar limpa o cache inteiro — mostrar por um instante as contas de uma
  casa com o nome de outra é o tipo de confusão que faz alguém duvidar do que vê).
- `SeletorDeEspaco` no topo: com uma casa só é apenas o nome; com mais, vira a troca.
- Telas: `/app/familia`, `/app/solicitacoes` e a pública `/convite-familia/:token`.
- O painel de edição de lançamento vira **Pedir alteração** para o colaborador, mandando só os
  campos que mudaram. Leitor e colaborador não veem os botões que a API recusaria.

## Testes

`apps/api/test/familia.test.ts` cobre espaço próprio, convite (com e sem conta, pessoa
vinculada, e-mail errado), papéis e o último dono, privacidade e liberação, e o ciclo da
solicitação. Os testes de cada módulo ganharam casos de isolamento entre espaços.
