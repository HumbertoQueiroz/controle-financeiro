---
agente: experiente
rodada: 1
data: 2026-12-21
escopo: família
ambiente: http://localhost:5173 + http://localhost:4000
linha_de_base: "vitest api 518/518 · web 9 arquivos · shared 5 arquivos · tsc ok · eslint ok · prettier 33 antigos · audit não rodado"
achados_erro: 7
achados_decisao: 1
achados_sugestao: 0
---

# Relatório — auditoria técnica — rodada 1

## Resumo
A privacidade entre membros tem três brechas provadas no sistema, e as três impedem liberar a versão.
1. Um **editor** liga a ficha de um terceiro sem conta a qualquer conta de fora da casa (EXP-001). Essa conta passa a ver e a **alterar** os lançamentos privados do dono.
2. O **membro removido** continua vendo e editando os lançamentos da casa em que aparece, inclusive os lançados depois da saída (EXP-002). Um leitor removido ganha poder de editor.
3. Um editor **exclui a despesa de grupo** de outro membro e apaga obrigações que nem consegue ver (EXP-003).

Fora da privacidade:
- Dois donos se rebaixando ao mesmo tempo deixam a casa **sem dono** (EXP-004, 4 de 4 tentativas).
- Aprovar e recusar a mesma solicitação ao mesmo tempo respondem 200 nos dois casos (EXP-005).

## Linha de base
Copiada de `relatorios-qa/2026-12-21/linha-de-base.md`. A suíte não foi rodada de novo, por orientação do orquestrador.

| Comando | Resultado |
|---|---|
| `pnpm typecheck` | ok (shared, web, api) |
| `pnpm lint` | ok (3 pacotes) |
| `pnpm test` (api) | 21 arquivos, 518/518 |
| `pnpm test` (web / shared) | 9 / 5 arquivos, todos passando |
| `npx prettier --check` | 33 arquivos antigos, fora do escopo |
| `pnpm audit` | não rodado |

## Achados

### EXP-001 · critica · erro · autorizacao
- **Categoria:** autorizacao (privacidade entre membros, vínculo de ficha a conta externa)
- **Onde:** `POST /pessoas/:id/vinculo`. Rota em `apps/api/src/modules/people/people.routes.ts:44`, service `vincularUsuario` em `apps/api/src/modules/people/people.service.ts:204`.
- **Passos:**
  1. O dono (`qa-exp-dono`) cadastra a pessoa `qa-exp-avo`, sem conta.
  2. O dono lança "qa-exp-privado-do-dono": a receber de `qa-exp-avo`, R$ 500,00. O lançamento é privado, e o editor recebe 404 ao tentar abri-lo.
  3. Logado como **editor**, `POST /pessoas/<avo>/vinculo` com `{"email":"qa-exp-fora@exemplo.test"}`. A conta `qa-exp-fora` não é membro da casa.
  4. Logado como `qa-exp-fora`, `GET /lancamentos?direcao=PAYABLE&situacao=TODAS`.
  5. Logado como `qa-exp-fora`, `PATCH /lancamentos/<id>` com `{"valor":"1.00"}`.
- **Esperado:** só o dono liga uma ficha a uma conta, e nunca a de alguém de fora sem aceite (`Docs/familia.md`, seção "Convite", e o comentário do próprio `vincularUsuario`: "O vínculo é sempre iniciado pelo dono"). O lançamento privado do dono não aparece para ninguém sem liberação de visão (`Docs/familia.md`: "nenhum papel atravessa a privacidade").
- **Obtido:**
  - Passo 3: `200`, com `usuarioId` preenchido.
  - Passo 4: `qa-exp-fora` recebe o lançamento privado do dono, com `editavel: true`.
  - Passo 5: `200`. O valor do a receber do dono caiu de 500 para 1. O valor foi restaurado depois.
- **Evidência:** respostas do `curl` (cookie omitido): vínculo `200 {"usuarioId":"99f48b56-…"}`, lista de `fora` `[{"descricao":"qa-exp-privado-do-dono","valor":"500",…,"editavel":true}]`, PATCH `200 "valor":"1"`.
- **Causa raiz:** a rota usa a guarda padrão (POST pede EDITOR), e `vincularUsuario` não verifica papel, aceite de quem recebe o vínculo, nem se a ficha tem histórico com outros membros. Depois do vínculo, `fichasVisiveis` (`apps/api/src/lib/contexto.ts:72-81`, ramo `ctx.padrao`) passa a entregar todas as obrigações da ficha à conta de fora. `carregarDoUsuario` (`apps/api/src/modules/entries/entries.service.ts:500`) usa o mesmo filtro para edição.
- **Correção sugerida:** restringir o vínculo ao dono (`config: { papel: 'OWNER' }`) ou removê-lo em favor do convite com `pessoaId`, que exige aceite. Bloquear o vínculo de ficha que já tem obrigações com fichas de outros membros. O mesmo vale para o convite com `pessoaId`: hoje o dono pode convidar um e-mail próprio e ler o histórico privado de outros membros com a ficha do terceiro. Isso precisa de decisão registrada em `Docs/familia.md`.
- **Teste de regressão:** "editor não vincula ficha a conta externa" e "conta vinculada não vê obrigação de outro membro com a ficha".
- **Assinatura:** `people.service.ts|vincularUsuario|autorizacao-privacidade`

### EXP-002 · critica · erro · autorizacao
- **Categoria:** autorizacao (acesso que sobrevive à saída do membro e escalada de papel)
- **Onde:** `apps/api/src/lib/contexto.ts:72-81` (ramo do espaço padrão em `fichasVisiveis`), combinado com `carregarDoUsuario` em `apps/api/src/modules/entries/entries.service.ts:500` e `remover` em `apps/api/src/modules/spaces/spaces.service.ts:202`.
- **Passos:**
  1. O dono tira o **leitor** da casa: `DELETE /familia/membros/<leitor>` responde `200`.
  2. O dono lança "qa-exp-depois-da-saida": a receber da ficha do ex-leitor, R$ 200,00.
  3. Logado como ex-leitor, sem `x-espaco`, `GET /lancamentos?direcao=PAYABLE&situacao=TODAS`.
  4. Logado como ex-leitor, `PATCH /lancamentos/<id>` com `{"valor":"0.01"}`.
- **Esperado:** "A ficha fica, o acesso e as liberações saem" (`Docs/familia.md`, rota `DELETE /familia/membros/:usuarioId`; e `remover`: "O que sai é o acesso"). Um leitor, mesmo enquanto membro, nunca edita.
- **Obtido:**
  - Passo 3: o ex-membro vê o lançamento criado **depois** da saída, com `editavel: true`.
  - Passo 4: `200`, e o valor visto pelo dono passou a ser 0.01. O valor foi restaurado.
  - Ao sair, o ex-membro vira dono da própria casa. Com isso, o leitor removido ganha poder de **editar** os lançamentos da casa antiga.
- **Evidência:** `ex-membro lista 200 ['qa-exp-depois-da-saida:200:editavel=true']` e `ex-membro PATCH 200 valor visto pelo dono: 0.01`.
- **Causa raiz:** o ramo `ctx.padrao` inclui as fichas do usuário em espaços dos quais ele **não** é membro, e o ex-membro cai nesse ramo. O ramo foi feito para "a dívida que o amigo lançou na casa dele". `carregarDoUsuario` usa esse filtro de leitura também como autorização de edição, exclusão e baixa. `remover` apaga só `Member` e `ViewGrant`.
- **Correção sugerida:**
  - Ao remover o membro, desligar a ficha (`userId = null`) ou marcá-la, para que ela saia do ramo do padrão.
  - Separar "vê" de "edita": no ramo do padrão, uma obrigação de casa alheia deveria ser só leitura.
  - Registrar a regra em `Docs/familia.md`.
- **Teste de regressão:** "membro removido não vê nem edita lançamento da casa que deixou".
- **Assinatura:** `contexto.ts|fichasVisiveis|autorizacao-ex-membro`

### EXP-003 · critica · erro · autorizacao
- **Categoria:** autorizacao (exclusão do que não se vê)
- **Onde:** `DELETE /despesas/:id`, em `apps/api/src/modules/groups/groups.service.ts:357` (`excluirDespesa`).
- **Passos:**
  1. O dono cria o grupo `qa-exp-grupo` com ele e `qa-exp-tia`, cria um rolê e lança uma despesa de R$ 300,00, paga por ele e dividida entre os dois. Isso gera uma obrigação privada: a tia deve R$ 150,00 ao dono.
  2. O editor confere que **não** vê essa obrigação nas listas de lançamentos.
  3. Logado como editor, `GET /roles/<rolê>/despesas` e depois `DELETE /despesas/<id>`.
- **Esperado:** "Ninguém edita o que não vê, nem o dono: toda busca para edição passa pelo mesmo filtro de visibilidade, então o que não aparece responde 404" (`Docs/familia.md`, seção "Privacidade").
- **Obtido:** `200 {"ok":true}`, e o a receber de R$ 150,00 do dono sumiu (`dono ainda ve? 0`). O mesmo caminho permite ao editor **criar** despesa com `pagantePessoaId` = a ficha do dono, impondo obrigações em nome dele.
- **Evidência:** `editor ve o lancamento? false`, `editor lista despesas 200 [['qa-exp-despesa-do-dono','300','Eu:150,qa-exp-tia:150']]`, `editor 200`, e a contagem no a receber do dono foi de 1 para 0.
- **Causa raiz:** `excluirDespesa` filtra só por `spaceId` do grupo e faz `deleteMany` das obrigações `GROUP_EXPENSE` sem passar por `fichasVisiveis`. O mesmo vale para `criarDespesa`, que não confere se o pagante é a ficha de quem lança.
- **Correção sugerida:** exigir que quem exclui veja todas as obrigações da despesa, ou que seja o autor dela (falta guardar `createdById` em `GroupExpense`). Se a regra pretendida for "grupo é da casa e qualquer editor mexe", registrar isso em `Docs/familia.md` como exceção explícita.
- **Teste de regressão:** "editor não exclui despesa de grupo cujas obrigações não vê".
- **Assinatura:** `groups.service.ts|excluirDespesa|autorizacao-privacidade`

### EXP-004 · alta · erro · concorrencia
- **Categoria:** concorrencia (invariante "sempre um dono")
- **Onde:** `garantirOutroDono` e `alterarPapel`/`remover` em `apps/api/src/modules/spaces/spaces.service.ts:156-193` e `:202-240`.
- **Passos:**
  1. Casa nova `qa-exp-corrida-bN` com dois donos (`qa-exp-dono` e `qa-exp-dono2`).
  2. Ao mesmo tempo (`Promise.all`), cada dono envia `PATCH /familia/membros/<próprio id>` com `{"papel":"EDITOR"}` e `x-espaco` da casa.
- **Esperado:** uma das requisições responde 422 e a casa continua com um dono (`Docs/familia.md`, tabela "Papéis").
- **Obtido:** `[200, 200]` e membros `['EDITOR','EDITOR']` em **4 de 4** tentativas. A casa fica sem ninguém que convide, troque papel ou renomeie.
- **Evidência:** saída do script: `3208afcd-… [200,200] ['EDITOR','EDITOR']` (repetido em 3bd559e0, 65af6fd8, bdcea5c3).
- **Causa raiz:** a transação roda em READ COMMITTED. As duas transações contam "outro dono = 1" antes de qualquer uma gravar. O mesmo vale para `remover` (dois donos saindo juntos) e para a combinação dos dois.
- **Correção sugerida:** travar as linhas de dono do espaço (`SELECT … FOR UPDATE` via `$queryRaw` sobre `Member` do espaço) antes de contar, ou usar `isolationLevel: 'Serializable'` com nova tentativa. Outra saída é uma restrição no banco (gatilho que recusa espaço sem dono).
- **Teste de regressão:** "dois donos se rebaixando ao mesmo tempo deixam um dono".
- **Assinatura:** `spaces.service.ts|garantirOutroDono|concorrencia`

### EXP-005 · media · erro · concorrencia
- **Categoria:** concorrencia (decisão de solicitação)
- **Onde:** `aprovar`/`recusar` em `apps/api/src/modules/spaces/solicitacoes.service.ts:163-235`.
- **Passos:**
  1. O colaborador pede alteração de um lançamento do dono (com liberação de visão), propondo `valor: 77.00`.
  2. O dono envia `POST /solicitacoes/<id>/aprovar` e `POST /solicitacoes/<id>/recusar` ao mesmo tempo, como num duplo clique ou em duas abas.
- **Esperado:** uma decisão vale e a outra recebe 409 "Esta solicitação já foi decidida".
- **Obtido:** `[200, 200]` em 3 de 3 tentativas. A tela de quem recusou mostra "recusada", mas o estado final ficou `APPROVED` e a alteração foi aplicada (valor 77). Pela ordem das escritas, o estado final pode também ficar `REJECTED` com a edição já aplicada. Duas aprovações simultâneas aplicam a edição duas vezes.
- **Evidência:** `201 [200, 200] situacao final: APPROVED valor do lancamento: 77` (×3).
- **Causa raiz:** `carregarParaDecidir` lê `status === 'PENDING'` fora de transação, e o `update` final é incondicional (`where: { id }`).
- **Correção sugerida:** fazer a transição com `updateMany({ where: { id, status: 'PENDING' } })` e checar `count`. Na aprovação, envolver a edição e a transição na mesma transação.
- **Teste de regressão:** "aprovar e recusar ao mesmo tempo: só uma decisão vale".
- **Assinatura:** `solicitacoes.service.ts|carregarParaDecidir|concorrencia`

### EXP-006 · baixa · erro · concorrencia
- **Categoria:** concorrencia (duplo envio)
- **Onde:** `criar` em `apps/api/src/modules/spaces/solicitacoes.service.ts:114-132`.
- **Passos:** o colaborador envia três `POST /solicitacoes` iguais ao mesmo tempo, para o mesmo lançamento.
- **Esperado:** uma criada e as demais com 409 "Você já tem um pedido aberto para este lançamento".
- **Obtido:** `[201, 409, 201]`. Ficaram dois pedidos pendentes iguais.
- **Evidência:** saída do script `dup [ 201, 409, 201 ]`.
- **Causa raiz:** a checagem com `findFirst` e o `create` não são atômicos, e não há índice único parcial `(obligationId, requestedById) WHERE status = 'PENDING'`.
- **Correção sugerida:** índice único parcial na migration, com o P2002 virando 409 (o tratador já mapeia).
- **Teste de regressão:** "pedido duplicado simultâneo cria um só".
- **Assinatura:** `solicitacoes.service.ts|criar|concorrencia-duplo-envio`

### EXP-007 · baixa · erro · contrato
- **Categoria:** contrato (`z.coerce.boolean`)
- **Onde:** `GET /solicitacoes`, em `apps/api/src/modules/spaces/spaces.routes.ts:152`.
- **Passos:** logado como colaborador (2 pedidos pendentes e 3 aprovados), `GET /solicitacoes?pendentes=false`.
- **Esperado:** todos os 5 pedidos.
- **Obtido:** `200` com 2 itens, todos `PENDING`. `z.coerce.boolean()` transforma a string `"false"` em `true`. O front atual só manda `pendentes=true` ou nada, então a tela não é afetada.
- **Evidência:** `pendentes=false 200 itens 2 situacoes ['PENDING']`.
- **Causa raiz:** `z.coerce.boolean()` aplica `Boolean("false") === true`.
- **Correção sugerida:** `z.enum(['true','false']).transform((v) => v === 'true').default('false')`, ou `z.stringbool()` se a versão do Zod tiver.
- **Teste de regressão:** "`pendentes=false` lista as decididas".
- **Assinatura:** `spaces.routes.ts|pendentes|contrato-coerce`

### EXP-008 · media · decisao · autorizacao
- **Categoria:** autorizacao (liberação de **visão** que concede **edição**)
- **Onde:** `carregarDoUsuario` em `apps/api/src/modules/entries/entries.service.ts:500`, usado por `atualizar`, `excluir`, `darBaixa` e `estornarBaixa`.
- **Passos:**
  1. O editor tenta `PATCH` num lançamento do dono e recebe `404`.
  2. O dono concede a visão ao editor: `POST /familia/visao`.
  3. O editor repete o `PATCH` e depois envia `DELETE`.
- **Obtido:** `PATCH 200` e `DELETE 200`. O lançamento do dono foi apagado pelo editor.
- **Por que é decisão:** `Docs/familia.md` chama o recurso de "liberação de **visão** total" e diz "Ninguém edita o que não vê", mas não diz se quem vê por liberação pode editar. A regra da solicitação aponta no sentido contrário: um editor que não está no lançamento não pode **decidir** um pedido sobre ele (`podeDecidir` em `solicitacoes.service.ts:56-58`), mas pode editar ou apagar o lançamento direto. Falta decidir se a liberação dá só leitura. Se der, `carregarDoUsuario` precisa de um modo de escrita que use só a ficha do próprio usuário.
- **Evidência:** `antes da liberacao, editor PATCH 404` e `com liberacao (visao), editor PATCH 200 DELETE 200`.
- **Causa raiz:** o mesmo filtro (`fichasVisiveis`) serve para ler e para escrever.
- **Correção sugerida:** registrar a decisão em `Docs/familia.md`. Se for "visão é só visão", filtrar a escrita por `fichaNoEspaco`.
- **Teste de regressão:** "liberação de visão não permite excluir lançamento de quem liberou".
- **Assinatura:** `entries.service.ts|carregarDoUsuario|decisao-visao-vs-edicao`

## Verificado sem defeito
- `x-espaco` de casa alheia ou com lixo (`' OR 1=1--`) responde 403 em `/pessoas`, `/lancamentos`, `/familia`, `/solicitacoes`, `/grupos`, `/cartoes`, `/categorias` e `/busca`.
- O editor recebe 403 em `PATCH /familia`, `POST /familia/convites` e `PATCH /familia/membros/<próprio id>` (autopromoção). O colaborador recebe 403 em `POST /lancamentos`.
- O lançamento privado do dono responde 404 ao editor sem liberação.
- Aceite concorrente do mesmo convite criando conta: `[409, 200, 409]`, sem 500 e sem conta duplicada.
- Convite com `pessoaId` de outra casa: 404. Campos extras (`spaceId`, `invitedById`) no corpo do convite são descartados pelo Zod.
- O token do convite é guardado só como hash. Convite inválido, usado, revogado e expirado dão a mesma resposta.

## Não auditado
- **Front no navegador** (telas `familia`, `solicitacoes`, `convite-familia`, 375×812, console, XSS renderizado do nome de casa `qa-exp-<img src=x onerror=alert(1)>`): o navegador embutido compartilha os cookies de `localhost:4000` com o outro agente em execução. Logar com contas `qa-exp-` derrubaria a sessão dele. A leitura do código não achou `dangerouslySetInnerHTML` fora de `publico/documento-legal.tsx`. A prova visual fica para uma rodada sem outro agente no navegador.
- **Cartões, importação de CSV, fechamento por participante e `nextSettlementNumber` concorrente**: a leitura indica `autoresVisiveis` aplicado em `faturas.service.ts:364`. A prova no sistema não coube no tempo.
- **Relatórios (`ReportGrant`) e exportação LGPD** com fichas em várias casas: o desenho mantém essas rotas fora do espaço. Não foram testadas além da leitura. Elas herdam o vazamento de EXP-001, porque o relatório de `qa-exp-fora` passa a incluir a ficha vinculada.
- **Fora do escopo:** resposta `500 ERRO_INTERNO` quando `Content-Type: application/json` chega com corpo vazio (`DELETE /despesas/:id`). É o tratador genérico (`apps/api/src/plugins/error-handler.ts`), que vem de antes da família, e o front não manda esse cabeçalho sem corpo.

## Dados de teste criados
- Contas: `qa-exp-dono`, `qa-exp-dono2`, `qa-exp-editor`, `qa-exp-colab`, `qa-exp-leitor` (removido da casa no EXP-002), `qa-exp-fora` e `qa-exp-novo`, todas `@exemplo.test`.
- Casas:
  - `qa-exp-casa` (a casa padrão de `qa-exp-dono`, renomeada);
  - `qa-exp-corrida-1..3` e `qa-exp-corrida-b0..b3`; as quatro `-b` ficaram **sem dono** (EXP-004);
  - uma casa de `qa-exp-dono2` com nome XSS.
- Pessoas: `qa-exp-avo`, que ficou **vinculada a `qa-exp-fora`** (EXP-001); `qa-exp-tia`; `qa-exp-pessoa-fora`.
- Lançamentos: `qa-exp-privado-do-dono` (valor restaurado para 500), `qa-exp-depois-da-saida` (restaurado para 200), `qa-exp-sol-0..2`, `qa-exp-sol-dup` e `qa-exp-liberado` (excluído pelo editor).
- Grupo `qa-exp-grupo`, com o rolê `qa-exp-role`; a despesa foi excluída pelo editor.
- Solicitações dos `qa-exp-sol-*`, convites pendentes para `qa-exp-x2@exemplo.test` e liberações de visão do dono para `qa-exp-colab`.
