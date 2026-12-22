---
agente: experiente
rodada: 2
data: 2026-12-21
escopo: família
ambiente: http://localhost:4000 (provas por curl/fetch, cookie próprio) — web não usada
linha_de_base: "vitest api 535/535 · web 77/77 (informado pelo orquestrador) · prettier 33 antigos · audit não rodado"
achados_erro: 5
achados_decisao: 1
achados_sugestao: 0
---

# Relatório — auditoria técnica — rodada 2

## Resumo
EXP-001 a EXP-008 estão **fechados e provados no sistema**. A separação leitura × escrita segura lançamentos, cartões, importação, recorrências e classificação em lote. A declaração de pagamento de fora da casa nasce pendente e não abate.

O furo que impede liberar está no **rateio de grupo**, que ficou fora dessa separação:
1. Um editor **sem liberação de visão** fechou o período do grupo e quitou o a receber e o a pagar privados do dono. O dono não consegue desfazer, porque não há pagamento para estornar (EXP-009, `critica`).
2. O mesmo editor criou uma dívida de R$ 500,00 no a pagar do dono, que ele próprio não enxerga (EXP-010).
3. A correção do EXP-003 deixou a despesa paga por um amigo sem conta impossível de excluir por qualquer pessoa (EXP-011).

## Linha de base
Não rodada, por orientação do orquestrador.

| Comando | Resultado |
|---|---|
| `pnpm test` (api) | 535/535 (informado) |
| `pnpm test` (web) | 77/77 (informado) |
| `npx prettier --check` | 33 arquivos antigos, fora do escopo |
| `pnpm audit` | não rodado |

## Achados da rodada 1: reteste no sistema

| ID | Resultado | Evidência (respostas reais) |
|---|---|---|
| EXP-001 | **Fechado** | Editor: `POST /pessoas/<tia>/vinculo` → `403`; `POST /compartilhamentos` com `pessoaId` → `403`. |
| EXP-002 | **Fechado** (só leitura, como decidido) | Ex-leitor com `x-espaco` da casa antiga → `403` em `/lancamentos`, `/pessoas`, `/familia`, `/cartoes`. Na casa padrão, ele vê o lançamento feito depois da saída com `somenteLeitura: true`. `PATCH` e `DELETE` → `404`. |
| EXP-003 | **Fechado** | Editor `DELETE /despesas/<despesa do dono>` → `404`. Ver a regressão EXP-011. |
| EXP-004 | **Fechado** | Dois donos se rebaixando ao mesmo tempo: `[200,422]`, `[422,200]`, `[200,422]` em 3 de 3 tentativas. A casa ficou sempre com um `OWNER`. |
| EXP-005 | **Fechado** | Aprovar e recusar ao mesmo tempo: `[200,409]`. Estado final `APPROVED`, edição aplicada uma vez (500 → 450). |
| EXP-006 | **Fechado** | Três `POST /solicitacoes` simultâneos: `[409,409,201]`. |
| EXP-007 | **Fechado** | `pendentes=false` → 2 itens (`PENDING`, `APPROVED`); `pendentes=true` → 1. |
| EXP-008 | **Fechado** | Editor com liberação vê o lançamento do dono (`somenteLeitura: true`, `podeDeclararPagamento: false`). `PATCH`, `DELETE`, `/adiar`, `POST /baixa` e `DELETE /baixa` → `404`. `/classificar` → `classificados: 0`. O dono vê o título intacto. |

### Prioridade 2: provado sem defeito
- **Escrita bloqueada com liberação, por módulo.** Com a visão liberada pelo dono, o editor **vê** o cartão e as recorrências dele, mas:
  - `PATCH /cartoes/:id` → `404`;
  - prévia de importação (multipart de verdade) → `404 Cartão não encontrado`, enquanto o dono recebe `200` com o mesmo arquivo;
  - `PATCH` e `DELETE /recorrencias/:id` → `404`.
- **Decisor do pedido.** O editor com liberação, que não está no lançamento, recebe `403 Só quem está no lançamento decide` ao aprovar.
- **Declaração de fora da casa** (ex-membro devedor e amigo ligado devedor):
  - a declaração responde `200` com `confirmado: false` e `valorLiquidado: "0"`, e o título continua `OPEN` para o credor;
  - uma segunda declaração, inclusive `valorPago: 1.00` com `quitar: true`, recebe `422` ("Já existe pagamento declarado para o valor todo");
  - o declarante confirmando o próprio pagamento recebe `422` ("Só quem recebe pode confirmar");
  - `PATCH` de quem está de fora → `404`;
  - o amigo **credor** (`podeDeclararPagamento: false`) recebe `404` ao tentar dar baixa.
- **Convite repetido.** O segundo convite ao mesmo e-mail, mesmo com outra caixa de letras, revoga o primeiro: o link antigo dá `404` e o novo vale com o papel novo. Três convites simultâneos deram `[201,201,201]`, mas sobrou **um** só pendente.
- **Erro de validação sem eco.** O texto `MARCADORqa9z` foi enviado em e-mail, papel, direção, valor, data, forma de pagamento, uuid e alterações do pedido, em `/familia/convites`, `/lancamentos`, `/familia/visao` e `/solicitacoes`. Nenhuma resposta o repetiu. Todas vieram em português, com `mensagem` e `campo` (ex.: `"Opção inválida"`, `campo: "direcao"`). JSON quebrado → `400 "Formato inválido"`, sem detalhe interno.

## Achados

### EXP-009 · critica · erro · autorizacao
- **Categoria:** autorizacao (quitar o que não se vê; visão é só visão)
- **Onde:** `POST /grupos/:id/fechamento`, `fecharPeriodo` em `apps/api/src/modules/groups/fechamento.service.ts:177-245`.
- **Passos:**
  1. O dono desfaz a liberação de visão que tinha dado ao editor.
  2. O dono cria `qa-exp-r2-grupo3` (dono, tia e editor), o rolê `qa-exp-r2-role3` e a despesa `qa-exp-r2-g3-dono`: R$ 300,00 pagos por ele, divididos com a tia. Isso gera um a receber privado do dono, de R$ 150,00.
  3. Logado como editor, que **não vê** essa obrigação (0 itens nas listas dele), `POST /grupos/<id>/fechamento` com `{"periodo":"2026-12"}`.
- **Esperado:** "Altera um lançamento — … quitar no fechamento — só quem está nele pela própria ficha na casa ativa" (`Docs/familia.md`, "Visão é só visão"). O editor deveria receber recusa, como recebe em `DELETE /despesas`.
- **Obtido:**
  - `201`, com a transferência "Eu → qa-exp-r2-tia, 350,00".
  - Na lista do dono, o a receber `qa-exp-r2-g3-dono` ficou `SETTLED`, com `valorLiquidado 150` e `pagamentos: 0`. O a pagar `qa-exp-r2-g3-imposta` (EXP-010) ficou `SETTLED`, com `valorLiquidado 500`.
  - O dono tenta desfazer: `DELETE /lancamentos/<id>/baixa` → `422 "Este lançamento não tem baixa para estornar"`. A quitação **não tem volta** pela interface.
  - Com a liberação ativa, o mesmo aconteceu no grupo `qa-exp-r2-grupo`.
- **Evidência:** `EXP-009 E sem liberacao fecha 201 [{"de":"Eu","para":"qa-exp-r2-tia","valor":"350.00"}]` · `D depois (rec) ["qa-exp-r2-g3-dono:150:SETTLED:liq=150:pags=0"] (pag) ["qa-exp-r2-g3-imposta:500:SETTLED:liq=500:pags=0"]` · `D tenta estornar 422`.
- **Causa raiz:** `fecharPeriodo` só confere se o grupo é do espaço (`carregarGrupoDoEspaco`) e faz `obligation.update` de todas as obrigações `GROUP_EXPENSE` abertas, sem `fichasPara(..., 'escrita')`. Além disso, grava `settledAmount`/`SETTLED` direto, sem linha em `Payment`. Isso contraria `recalcularSituacao`, onde os pagamentos são a fonte da verdade, e deixa o título sem estorno possível.
- **Correção sugerida:**
  - Exigir a ficha própria em toda obrigação que o fechamento liquida, ou liquidar só as próprias. Mesma régua de `excluirDespesa`.
  - Liquidar por `registrarPagamento`, com `confirmed` segundo `nasceConfirmado`, para que o estorno funcione.
  - Registrar a regra em `Docs/familia.md`.
- **Teste de regressão:** "editor sem liberação não fecha período de grupo com obrigação privada do dono" e "fechamento de grupo pode ser estornado".
- **Assinatura:** `fechamento.service.ts|fecharPeriodo|autorizacao-privacidade`

### EXP-010 · alta · erro · autorizacao
- **Categoria:** autorizacao (escrita no extrato de outro membro). É a sugestão conhecida "criarDespesa aceita pagante de outro membro", agora provada e reclassificada.
- **Onde:** `POST /roles/:id/despesas`, `criarDespesa` em `apps/api/src/modules/groups/groups.service.ts:235-312`.
- **Passos:**
  1. Sem liberação de visão, logado como editor, `POST /roles/<role3>/despesas` com `pagantePessoaId` = tia, `participantes` = [ficha do dono] e `valor` 500.00.
  2. Ver as listas do editor e do dono, e tentar `DELETE /despesas/<id>` como editor.
- **Esperado:** ninguém cria uma obrigação em que não está. É o que o lançamento manual garante, e é a regra de escrita de `Docs/familia.md`.
- **Obtido:**
  - `201`. O dono passou a ter `qa-exp-r2-g3-imposta: 500 OPEN` no a pagar.
  - O editor não a vê (0 itens) e não consegue desfazê-la: `DELETE /despesas` → `404`.
  - O caminho inverso também passa: `pagante` = ficha do dono gerou um a receber `qa-exp-r2-imposta-receber` (40,00) no nome dele.
  - Somado ao EXP-009, o mesmo editor quitou essa dívida em seguida.
- **Por que `alta` e não `critica`:** o dono vê a dívida e, por estar nela, consegue excluir a despesa enquanto ela não foi fechada. Sozinha, ela não some com dinheiro. É o EXP-009 que a torna irreversível.
- **Evidência:** `EXP-010 E sem liberacao cria divida do dono 201` · `E ve g3 (rec/pag) 0 0` · `D a pagar ["qa-exp-r2-g3-imposta:500:OPEN"]` · `E exclui a imposta 404`.
- **Causa raiz:** `criarDespesa` só confere se pagante e participantes são membros do **grupo**.
- **Correção sugerida:** recusar com 422 a despesa que gere obrigação entre duas fichas que não são a de quem lança, quando uma delas é de outra conta (`userId` não nulo e diferente do pedinte). O rolê pago por amigo sem conta continua possível. Alternativa: `createdById` em `GroupExpense`. Registrar em `Docs/familia.md`.
- **Teste de regressão:** "editor não cria despesa que gera dívida do dono com terceiro".
- **Assinatura:** `groups.service.ts|criarDespesa|autorizacao-escrita-alheia`

### EXP-011 · alta · erro · regressao
- **Categoria:** regressao (efeito da correção de EXP-003)
- **Onde:** `excluirDespesa` em `apps/api/src/modules/groups/groups.service.ts:362-411`.
- **Passos:** o editor cria `qa-exp-r2-grupo-e` (editor, tia e amigo sem conta) e o rolê `qa-exp-r2-role-e`, e lança `qa-exp-r2-paga-amigo`: R$ 90,00 pagos pelo amigo, divididos entre os três. Depois tenta excluir.
- **Esperado:** quem lançou desfaz a própria despesa enquanto nada foi acertado. Na rodada 1, a exclusão funcionava.
- **Obtido:** `DELETE /despesas/<id>` → `404` para o editor e `404` para o dono. A obrigação "tia → amigo" não tem ficha de ninguém com conta, então **ninguém** exclui a despesa. Ela fica no rateio e entra em todo fechamento do período (EXP-009).
- **Evidência:** `despesa paga pelo amigo 201` · `EXP-011 E exclui 404 D exclui 404`.
- **Causa raiz:** a régua "toda obrigação tem a minha ficha" não distingue a obrigação de outro **membro** da obrigação entre fichas sem conta.
- **Correção sugerida:** exigir a ficha própria só nas obrigações que envolvem fichas de outras contas, ou liberar ao autor (`createdById`). Corrigir junto com EXP-010, para que criar e excluir sigam a mesma regra.
- **Teste de regressão:** "quem lançou exclui despesa paga por amigo sem conta".
- **Assinatura:** `groups.service.ts|excluirDespesa|regressao-despesa-sem-dono`

### EXP-012 · media · erro · regra-de-negocio
- **Categoria:** regra de negócio (pedido de alteração que ninguém decide)
- **Onde:** `criar` em `apps/api/src/modules/spaces/solicitacoes.service.ts:97-141`, e `acoesDoLancamento` em `apps/web/src/features/lancamentos/acoes-do-lancamento.ts:54-65`.
- **Passos:**
  1. O dono lança "devo R$ 80,00 a `qa-exp-r2-amigoA`" (`qa-exp-r2-devo-ao-amigo`). A ficha está ligada à conta `qa-exp-r2-amigo`, que não é membro da casa.
  2. Logado como o amigo, na casa padrão dele, o título vem com `somenteLeitura: true` e `podeDeclararPagamento: false`. Por isso o front mostra **Pedir alteração** (`deOutraCasa` só cobre o devedor).
  3. `POST /solicitacoes` com `valor: 70.00`.
- **Esperado:** pela decisão do usuário, só quem está no lançamento decide. Sem ninguém do espaço ativo no lançamento, o pedido deveria ser recusado. O próprio comentário do front reconhece que "não tem quem decida".
- **Obtido:**
  - `201`. O amigo vê o pedido `PENDING` com `possoDecidir: false`.
  - O dono, que está no lançamento, recebe `GET /solicitacoes` → `[]`, porque o pedido foi gravado com o espaço do amigo.
  - Um segundo pedido → `409 "Você já tem um pedido aberto"`. O pedido fica pendente para sempre e trava o seguinte.
- **Evidência:** `EXP-012 A pede alteracao L4 201` · `A lista pedidos [["qa-exp-r2-devo-ao-amigo","PENDING",false]]` · `D lista pedidos []` · `A novo pedido 409`.
- **Causa raiz:** `criar` exige só visibilidade (`fichasVisiveis`, que inclui o ramo do espaço padrão) e grava `spaceId = ctx.espacoId`.
- **Correção sugerida:** recusar com 404 quando nenhuma das fichas do lançamento é do espaço ativo. Expor na saída se o lançamento é de outra casa, para o front esconder o botão também para o credor.
- **Teste de regressão:** "credor de fora da casa não abre pedido de alteração".
- **Assinatura:** `solicitacoes.service.ts|criar|pedido-orfao-outra-casa`

### EXP-013 · baixa · decisao · regra-de-negocio
- **Categoria:** decisão (a exceção de declarar pagamento não tem volta para quem declarou)
- **Onde:** `removerPagamentoDoLancamento` e `estornarBaixa` em `apps/api/src/modules/entries/entries.service.ts:1043-1135`.
- **Provado:** o ex-membro declarou R$ 150,00 em `qa-exp-r2-depois-saida`. Ao tentar remover a própria declaração **pendente** (`DELETE /lancamentos/<id>/pagamentos/<pag>`), recebeu `404`, e o estorno também deu `404`. Quem declarou errado depende do credor, e o teto "já declarado" o impede de declarar o valor certo.
- **Não provado:** se o credor também está fora da casa (duas fichas ligadas a contas de fora), ninguém confirma nem estorna, e o pagamento fica pendente para sempre.
- **Por que é decisão:** `Docs/familia.md` registra a exceção só para **declarar**.
- **Correção sugerida:** decidir se o declarante remove a própria declaração ainda pendente (exceção simétrica, restrita a `confirmed: false`). Recusar a declaração quando o credor não é membro do espaço do lançamento.
- **Assinatura:** `entries.service.ts|carregarParaBaixa|decisao-declaracao-sem-volta`

### EXP-014 · baixa · erro · autorizacao
- **Categoria:** autorizacao (leitura com efeito de escrita no dado de outro membro)
- **Onde:** `gerarParcelasDoMes` em `apps/api/src/modules/entries/recorrencias.service.ts:295-350`, chamada por `GET /lancamentos?mes=` (`entries.routes.ts:94-99`).
- **Passos:** o dono cria a recorrência `qa-exp-r2-aluguel` e libera a visão ao editor. O editor faz `GET /lancamentos?direcao=PAYABLE&situacao=TODAS&mes=2031-07`.
- **Obtido:** a lista sem filtro **do dono** passou a mostrar a parcela de `2031-07`, a única que existe, porque ele nunca abriu esse mês. Um GET de quem só tem visão grava obrigações no extrato de quem liberou. O mesmo vale para a projeção em fatura de cartão. A geração é idempotente, e o comentário do código diz que isso é intencional. Mesmo assim, é a única escrita em dado alheio que nasce de visão, e nada limita o mês.
- **Evidência:** `E gera 2031-07 200 1` · `D ve parcelas aluguel ["2031-07"]`.
- **Correção sugerida:** limitar o mês a uma janela (por exemplo, até 24 meses à frente) e/ou gerar só para os autores de `'escrita'`, calculando as dos outros sem gravar.
- **Assinatura:** `recorrencias.service.ts|gerarParcelasDoMes|leitura-com-escrita`

## Não auditado
- **Front no navegador:** vetado por orientação (cookie de localhost compartilhado). O efeito de `somenteLeitura`/`podeDeclararPagamento` nos botões foi conferido só no código de `acoes-do-lancamento.ts`.
- **EXP-013 com os dois lados fora da casa:** não montado.
- **Relatórios (`ReportGrant`) e exportação LGPD** com fichas em várias casas.
- **Fora do escopo** (sem ID): `POST /cartoes/:id/importacoes/previa` com `Content-Type: application/json` responde `500 ERRO_INTERNO`, porque `request.file()` lança erro de multipart não mapeado. Vale para o dono também, vem de antes da família, e o front manda multipart. Rotas validam o corpo **antes** da guarda de espaço, então `x-espaco` alheio com query inválida dá `400` em vez de `403`, sem revelar nada.

## Dados de teste criados
- Contas `@exemplo.test`:
  - `qa-exp-r2-dono` (dono);
  - `qa-exp-r2-e` (editor; dono rebaixado ou mantido nas casas de corrida);
  - `qa-exp-r2-c` (colaborador);
  - `qa-exp-r2-x` (leitor, removido da casa);
  - `qa-exp-r2-amigo` (de fora, ligado à ficha `qa-exp-r2-amigoA`).
- Convites pendentes: `qa-exp-r2-y` (EDITOR) e `qa-exp-r2-w` (VIEWER).
- Casas: `qa-exp-r2-casa`, `qa-exp-r2-corrida`, `qa-exp-r2-corrida2` e `qa-exp-r2-corrida3`. As de corrida ficaram com um dono cada.
- Pessoas: `qa-exp-r2-tia`, `qa-exp-r2-amigo` e `qa-exp-r2-amigoA`.
- Lançamentos:
  - `qa-exp-r2-privado-dono` (valor 450 após o pedido aprovado);
  - `qa-exp-r2-antes-saida` e `qa-exp-r2-depois-saida` (com declaração pendente);
  - `qa-exp-r2-devo-ao-amigo` e `qa-exp-r2-amigo-me-deve` (com declaração pendente).
- Cartão `qa-exp-r2-cartao` e recorrência `qa-exp-r2-aluguel`, com a parcela de 2031-07.
- Grupos `qa-exp-r2-grupo`, `qa-exp-r2-grupo3` (períodos 2026-12 **fechados pelo editor**) e `qa-exp-r2-grupo-e` (despesa que não se exclui). Rolês `qa-exp-r2-role`, `qa-exp-r2-role3` e `qa-exp-r2-role-e`.
- Pedidos de alteração em `qa-exp-r2-privado-dono` (1 aprovado, 1 pendente) e o pedido órfão do amigo.
- Liberações de visão: dono → colaborador (a do dono → editor foi desfeita).
