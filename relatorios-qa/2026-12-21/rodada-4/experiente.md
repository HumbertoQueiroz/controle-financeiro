---
agente: experiente
rodada: 4
data: 2026-12-21
escopo: família
ambiente: http://localhost:4000 (curl com cookie jar próprio; leitura do banco só para conferir pagamentos) — web não usada
linha_de_base: "vitest api 560/560 · web 86/86 · shared 62/62 · tsc ok · eslint ok (informado pelo orquestrador) · prettier 33 antigos · audit não rodado"
achados_erro: 5
achados_decisao: 0
achados_sugestao: 0
---

# Relatório — auditoria técnica — rodada 4

## Resumo
EXP-015 a EXP-021 estão **fechados e provados no sistema**, com corridas reais por curl em paralelo e várias tentativas. INI-001 da rodada 3 também fechou: três "Confirmar fechamento" simultâneos deram `[200, 422, 422]` em 4 de 4 tentativas. Na amostra, EXP-002, EXP-004 e EXP-007 continuam fechados. Não houve deadlock nem 500 entre fechamento, estorno, confirmação, baixa e quitação concorrentes.

O que ainda impede liberar:
1. **Excluir despesa ao mesmo tempo que alguém dá baixa apaga o pagamento** (EXP-023). As duas requisições respondem 200, e a baixa some em cascata. Aconteceu em 5 de 12 tentativas, e em outras 2 a baixa respondeu 500.
2. **A baixa avulsa lê o "já declarado" fora da transação** (EXP-022). Com clique duplo, o título de 30 recebeu dois pagamentos confirmados de 30 (2 de 3 tentativas). Junto com o fechamento do grupo, o acerto se soma à baixa em 4 de 5 tentativas.
3. **A quitação por participante ignora a declaração pendente** (EXP-025). Do lado de quem recebe, ela grava um pagamento em dobro (50 + 50 confirmados num título de 50). Do lado de quem deve, o novo 422 "Algum lançamento selecionado mudou. Recarregue" volta a cada recarga, porque a tela continua marcando o título.
4. O status gravado pelo `sincronizarPeriodo` **diverge sob concorrência** (EXP-024): mês "Parcial" sem nada em aberto, ou "Fechado" com obrigações abertas.
5. O `nomeDaFicha` **revela o nome da conta de qualquer e-mail cadastrado** (EXP-026): basta criar uma ficha "Eu" e vinculá-la.

**Incidente de ambiente (não é defeito do sistema):** o agente iniciante desta rodada usou a mesma pasta temporária que eu (`scratchpad/r4`), e o `dono.jar` de um sobrescreveu o do outro. As requisições dele (pessoas `qa-ini-r4 Amigo de Fora` e `qa-ini-r4 longo…`, e o convite e o aceite de `qa-ini-r4-editor`) foram feitas com a **minha** sessão de `qa-exp-r4-dono`, e caíram na "Casa de qa-exp-r4-dono". Ao perceber, mudei meus arquivos para `scratchpad/qa-exp-aud-r4` e montei uma casa limpa (`qa-exp-r4-casa`). Os achados do iniciante que envolvem essa casa podem estar contaminados. Na próxima rodada, use pastas por agente.

## Linha de base
Não rodada, por orientação do orquestrador (`linha-de-base.md`).

| Comando | Resultado |
|---|---|
| `pnpm test` (api) | 560/560 (informado) |
| `pnpm test` (web) | 86/86 (informado) |
| `pnpm test` (shared) | 62/62 (informado) |
| `pnpm typecheck` / `pnpm lint` | ok (informado) |
| `npx prettier --check` | 33 arquivos antigos, fora do escopo |
| `pnpm audit` | não rodado |

## Reteste das rodadas anteriores no sistema

| ID | Resultado | Evidência (respostas reais) |
|---|---|---|
| EXP-015 | **Fechado** | Dono e E fecham juntos: `[201, 422]` em 5 de 5 tentativas, com um pagamento de 50 por título. E fecha antes, e o dono, logo depois: `[201, 201]`, também com um pagamento só. E fecha a parte dele, e o dono clica 3 vezes: `[201, 422, 422]` em 4 de 4 tentativas, e o acerto pendente de E é **confirmado**, não duplicado. **Quatro membros** (dono, E, F e G) fecham juntos: `[201, 201, 201, 422]` em 3 de 3 tentativas, com as 6 obrigações e um pagamento cada, e o período `CLOSED`. |
| INI-001 (r3) | **Fechado no servidor** | Três `POST /participantes/<amigo1>/fechamento/quitar` iguais, com acerto: `[200, 422 "Algum lançamento selecionado mudou…", 422]` em 4 de 4 tentativas, com um pagamento por título e um único título de acerto. |
| EXP-016 | **Fechado** | Período 2026-10 `CLOSED`. O dono estorna o acerto (`200`) e o `Settlement` vai para `OPEN`; a lista diz `fechado:false`. Prévia: `(1, 1)` para o dono e para E. E fecha de novo (`fechado:false`), e o dono também (`fechado:true`). Uma despesa nova no período `CLOSED` reabre o mês (`OPEN`), e o fechamento seguinte funciona. |
| EXP-017 | **Fechado** | E fecha a parte dele (acerto pendente). O dono, que é o autor, exclui a despesa → `422 "Esta despesa já tem pagamento registrado…"`. A obrigação e o acerto ficam. |
| EXP-018 | **Fechado** | Depois de fechar a parte, a prévia de E diz `obrigacoesSuas 0` (a do dono diz `1`). |
| EXP-019 | **Fechado** | Para E, `GET /pessoas` mostra `qa-exp-r4-dono`. O plano visto por E diz `qa-exp-r4-e → qa-exp-r4-dono`, e o visto pelo dono, `qa-exp-r4-e → Eu`. O amigo de fora X vê `contraparte: qa-exp-r4-dono`. O dono continua vendo "Eu" em Pessoas e no plano. O relatório (`/relatorios/:id`) usa o mesmo nome. |
| EXP-020 | **Fechado** | No banco, `👨‍👩‍👧` ficou com os U+200D (`e2808d`) e o persa ficou com o U+200C (`e2808c`). O ZWJ e o ZWNJ soltos no fim foram removidos. |
| EXP-021 | **Fechado** | `GET /lancamentos?mes=2101-01` e `1899-12` → `400`; `2100-12` e `1900-01` → `200`. Recorrência: `inicioEm` `0001-01` e `2101-01` → `400 "Use um ano entre 1900 e 2100"`; `2100-12` e `1900-01` → `201`. Período de grupo `2101-01` → `400`. |
| EXP-002 | Fechado (amostra) | O dono tira G e lança um a receber dele. G, sem `x-espaco`, vê o lançamento com `somenteLeitura:true` (é a decisão "visão é só visão", e quem deve declara). `PATCH` → `404`. Com o `x-espaco` da casa → `403`. |
| EXP-004 | Fechado (amostra) | Uma casa com dois donos, e cada um se rebaixa ao mesmo tempo: `[200, 422]` em 3 de 3 tentativas, e sobra `OWNER,EDITOR`. |
| EXP-007 | Fechado (amostra) | `GET /solicitacoes?pendentes=false` → `200 []`; `pendentes=abc` → `400 "Opção inválida"`. O `coerce` saiu. |

### Prioridade 2: provado sem defeito
- **Deadlock entre `travarGrupo`, obrigação e `Settlement`.** Em 6 tentativas, com 4 requisições simultâneas cada (o dono fecha o grupo, E estorna dois acertos e F quita pela tela de participante), e em mais 5 tentativas de fechamento com 3 baixas avulsas, nenhum 500 e nenhuma espera longa. A ordem das travas é sempre a mesma: grupo → obrigações (o `IN` é varrido pelo índice) → `Settlement`.
- **O novo 422 com quitação concorrente legítima.** F quita a dívida dele com o dono enquanto o dono fecha o grupo. F recebe `422 "Algum lançamento selecionado mudou"`, e isso está certo, porque o fechamento já quitou. O caso em que o 422 bloqueia sem motivo é o EXP-025.
- **`nomeDaFicha` e quem está fora.** O ex-membro G vê o dono pelo nome da conta, e o amigo X também. Os dois já conheciam a contraparte, e nada além da ficha "Eu" troca de nome. O vazamento real está no EXP-026.
- **Custo.** `sincronizarPeriodo` roda uma consulta de cotas e uma contagem a cada `recalcularSituacao` de obrigação de grupo. No fechamento de N obrigações, são 2N consultas a mais. Não pesou nos testes (6 obrigações), e fatura e lançamento manual não passam por ali.

### Prioridade 3
- **Relatórios.** E vê o próprio relatório com as obrigações das três casas, e as contrapartes saem pelo nome da conta. E pedindo o relatório de X → `403`.
- **Exportação LGPD** (`GET /eu/dados`) com fichas em três casas: `200`, com 70 obrigações e as três participações. Sem 500 e sem dado de agenda alheia além das fichas da própria pessoa.

## Achados

### EXP-022 · alta · erro · concorrencia
- **Categoria:** concorrencia (baixa em dobro; e baixa somada ao acerto do fechamento)
- **Onde:** `darBaixa` em `apps/api/src/modules/entries/entries.service.ts:1020-1077`. O `jaDeclarado` (`:1036`) e o `restante` são calculados com a obrigação lida **fora** da transação (`:1053`), sem trava. Na tela, o botão de baixa (`lista-de-lancamentos.tsx:723`) não usa `useEnvioUnico`.
- **Passos:**
  1. Despesa "dono paga 60, divide com F" (F → dono, 30).
  2. Três `POST /lancamentos/<obrigação>/baixa {"dataDaBaixa":"2025-11-15"}` simultâneos, como o dono.
  3. Segunda variante: o dono faz `POST /grupos/<id>/fechamento` enquanto E e F dão baixa avulsa em obrigações do mesmo período.
- **Esperado:** "O teto é o que já foi **declarado**" (o comentário do próprio `darBaixa`), e uma baixa por título. O segundo pedido recebe `422 "Já existe pagamento declarado para o valor todo"`. O comentário do `fecharPeriodo` (`fechamento.service.ts:324-325`) diz que travar as obrigações "deixa de fora também a corrida" com a baixa avulsa.
- **Obtido:**
  - Variante 1: `[200, 200, 422]` em 2 de 3 tentativas. O título de 30 ficou `SETTLED` com `30.00:true,30.00:true`, ou seja, 60 recebidos.
  - Variante 2: em 4 de 5 tentativas, algum título ficou com o acerto e a baixa juntos:
    - `F→dono 30: 30.00:false (declaração de F), 30.00:true (acerto do fechamento)`;
    - `dono→E 20: 20.00:true (baixa de E), 20.00:false (acerto do dono)`.

    Quando o pendente é confirmado, o título fica com o dobro pago.
- **Evidência:** `try 2 D baixa x3: 200 200 422 | qa-exp-r4-dc2|qa-exp-r4-f|Eu|30.00|SETTLED|30.00|30.00:true,30.00:true` · `try 1: fecha=201 E-baixa-DE=200 F-baixa-FD=200 E-baixa-FE=200 | qa-exp-r4-da1|qa-exp-r4-f|Eu|30.00|SETTLED|30.00|30.00:false,30.00:true | qa-exp-r4-db1|Eu|qa-exp-r4-e|20.00|SETTLED|20.00|20.00:true,20.00:false`.
- **Causa raiz:** a trava do fechamento só protege o lado do fechamento. A baixa decide com dados lidos antes da transação. Ela espera a trava do fechamento ao inserir (a FK pega `KEY SHARE` na obrigação) e, liberada, grava o restante que já não existe. O `settledAmount` é limitado ao valor do título, então o saldo não muda. O histórico de pagamentos, porém, diz o dobro e, com `contaId`, o caixa da conta também (a confirmar).
- **Correção sugerida:** dentro da transação, `SELECT … FROM "Obligation" WHERE id = $1 FOR UPDATE` e recalcular `jaDeclarado`/`restante` (e o `status`) depois da trava, antes de `registrarPagamento`. Usar `useEnvioUnico` no painel de baixa.
- **Teste de regressão:** "duas baixas simultâneas do mesmo título gravam um pagamento" e "baixa avulsa durante o fechamento do grupo não soma ao acerto".
- **Assinatura:** `entries.service.ts|darBaixa|concorrencia-baixa-duplicada`

### EXP-023 · critica · erro · concorrencia
- **Categoria:** concorrencia (perda de pagamento ao excluir a despesa)
- **Onde:** `excluirDespesa` em `apps/api/src/modules/groups/groups.service.ts:433-479`. Ela trava só o grupo (`:455`) e conta os pagamentos (`:457-463`) sem travar as obrigações. A baixa (`darBaixa`) não passa pela trava do grupo.
- **Passos:**
  1. Despesa "dono paga 100, divide com E" (E → dono, 50), lançada pelo dono.
  2. Ao mesmo tempo: E faz `POST /lancamentos/<obrigação>/baixa` (declara que pagou) e o dono faz `DELETE /despesas/<id>`.
- **Esperado:** "Só quem lançou exclui a despesa, e não depois que algo dela foi acertado (no fechamento ou por baixa)" (`Docs/rateio-de-grupo.md`, "Restrições"). Ou a baixa vence e a exclusão responde 422, ou a exclusão vence e a baixa responde 404.
- **Obtido:** em 20 tentativas:
  - **5 vezes `[200, 200]`.** E recebe "baixa registrada", mas a obrigação e o pagamento somem (`obrig: 0`).
  - **2 vezes a baixa respondeu `500 {"codigo":"ERRO_INTERNO"}`.**
  - As outras 13 deram o resultado esperado: 422 na exclusão (6) ou 404 na baixa (7).
- **Evidência:** `try 6: E-baixa=200 D-exclui=200 | restam obrig: 0 pags: 0` · `try 10/11/12: E-baixa=200 D-exclui=200 | obrig: 0` · `try 14: E-baixa=500 D-exclui=200 {"codigo":"ERRO_INTERNO","mensagem":"Erro interno"}`. A resposta não vaza stack.
- **Causa raiz:** em READ COMMITTED, a contagem de `excluirDespesa` não vê o pagamento ainda não commitado da baixa. O `deleteMany` das obrigações espera a baixa terminar e, ao reavaliar a linha, apaga a obrigação, e o pagamento vai junto em cascata. O 500 é a ordem inversa: a baixa chega a `recalcularSituacao` com a obrigação já apagada.
- **Correção sugerida:** em `excluirDespesa`, depois de `travarGrupo`, `SELECT id FROM "Obligation" WHERE "originType"='GROUP_EXPENSE' AND "originId" IN (…) FOR UPDATE`, e só então contar os pagamentos. Na baixa, a trava da obrigação do EXP-022 faz a baixa enxergar a exclusão e responder 404, sem 500.
- **Teste de regressão:** "excluir despesa e dar baixa ao mesmo tempo: nunca os dois com sucesso".
- **Assinatura:** `groups.service.ts|excluirDespesa|concorrencia-baixa-perdida`

### EXP-024 · media · erro · concorrencia
- **Categoria:** concorrencia (status gravado do período diverge das obrigações; volta o sintoma de EXP-016 e EXP-017 por outra causa)
- **Onde:** `sincronizarPeriodo` em `apps/api/src/modules/groups/periodo.ts:44-79`, chamada por `recalcularSituacao` (`pagamentos.service.ts:97-99`) sem a trava do grupo.
- **Passos:**
  1. (a) Período com 4 obrigações. O dono fecha o grupo enquanto E e F dão baixa avulsa nas outras.
  2. (b) Período em que E já fechou a parte dele. Ao mesmo tempo: o dono fecha, E estorna dois acertos e F quita pela tela de participante.
- **Esperado:** `CLOSED` se e só se não sobra obrigação aberta, que é a promessa do comentário de `sincronizarPeriodo`.
- **Obtido:**
  - (a) Em 2 de 5 tentativas, as quatro obrigações ficaram `SETTLED` e o período ficou `OPEN`. A lista mostra **"Parcial"** (`fechado:false`) para sempre. A prévia diz `(0, 0)` e fechar responde `422 "Não há nada em aberto para fechar neste período"`.
  - (b) Em 2 de 6 tentativas, o período ficou **`CLOSED`** com duas obrigações `OPEN`. A lista diz "Fechado" com `fechadoEm`, mas a prévia ainda oferece fechar.
- **Evidência:** `qa-exp-r4-d1 … [('2026-06', False, None)] · dono previa: (0, 0) · dono fecha: 422 "Não há nada em aberto…"` · `try 2: … qa-exp-r4-kb2|Eu|qa-exp-r4-e|20.00|OPEN|0.00| qa-exp-r4-kb2|qa-exp-r4-f|qa-exp-r4-e|20.00|OPEN|0.00| 2026-04|CLOSED|t`.
- **Causa raiz:** cada transação conta as obrigações abertas do período com o que já foi commitado. Duas baixas, ou baixa e estorno, em obrigações **diferentes** do mesmo período se veem como ainda abertas, ou já quitadas, e nenhuma corrige o status, ou a última grava um status velho. Nada serializa o `Settlement`: a trava do grupo fica só no fechamento e na despesa.
- **Correção sugerida:**
  - Em `sincronizarPeriodo`, travar a linha do `Settlement` (`SELECT … FOR UPDATE`) **antes** de contar. Ou chamar `travarGrupo`, aceitando a ordem grupo → obrigação também na baixa e no estorno, e conferindo que ninguém trava a obrigação antes do grupo.
  - Alternativa: não gravar o status e derivar "fechado" da contagem na leitura (`listarFechamentos`).
- **Teste de regressão:** "duas baixas simultâneas que quitam as últimas obrigações fecham o período" e "estorno simultâneo à baixa reabre o período".
- **Assinatura:** `periodo.ts|sincronizarPeriodo|concorrencia-status`

### EXP-025 · alta · erro · regra-de-negocio
- **Categoria:** regra de negócio (a quitação por participante ignora o pagamento declarado e pendente)
- **Onde:** `quitarFechamento` em `apps/api/src/modules/entries/participantes.service.ts:461-475`, onde o 422 `mudou` só olha o lado de quem deve, e `:490-492`, onde `restante = amount − settledAmount` desconta só o confirmado. Também `obterDadosFechamento` (`:241-251`), que lista e soma pelo mesmo `restante`, e o front (`quitavelNoFechamento`, `acoes-do-lancamento.ts:94`), que marca todo título que não é só leitura.
- **Passos:**
  1. Lado de quem deve:
     - E lança "devo ao dono 50" e "o dono me deve 30".
     - E dá baixa nos 50, que fica pendente porque o dono tem conta.
     - E abre o fechamento com o dono e confirma com os dois marcados (o padrão da tela).
  2. Lado de quem recebe: o dono abre o fechamento com E e quita o título de 50, que tem a declaração pendente de E. Depois confirma a declaração de E.
  3. O mesmo com obrigação de grupo: E fecha a parte dele (acerto pendente de 50), e o dono quita pela tela de participante.
- **Esperado:** o pagamento já declarado conta como o `restante` do `darBaixa` ("o teto é o que já foi declarado"). Quem deve não vê o título como quitável, ou a quitação o ignora. Quem recebe **confirma** a declaração em vez de gravar outro pagamento, que é o que `quitarNoFechamento` do grupo já faz.
- **Obtido:**
  - Passo 1: a tela lista o título com `restante 50.00` e saldo `-20.00`, e o `POST` responde `422 "Algum lançamento selecionado mudou. Recarregue o fechamento"` em toda tentativa (2 de 2). Recarregar traz o mesmo título marcado, e a pessoa só sai do laço adivinhando que precisa desmarcá-lo. O front recarrega sozinho no 422 (`painel-quitacao.tsx:89-95`).
  - Passo 2: `200`, e o título fica `SETTLED` com `50.00:false (de E), 50.00:true (da quitação)`. Ao confirmar o de E (`200`), ficam **`50.00:true,50.00:true`** num título de 50.
  - Passo 3: `200`, e a obrigação de grupo fica com `50.00:false,50.00:true`.
- **Evidência:** `quitar tentativa 1: {"codigo":"REGRA_VIOLADA","mensagem":"Algum lançamento selecionado mudou. Recarregue o fechamento"} 422` · `qa-exp-r4-w-devo|SETTLED|50.00|…/50.00:false,…/50.00:true` · após confirmar: `SETTLED|50.00|50.00:true,50.00:true` · `qa-exp-r4-e17|qa-exp-r4-e|Eu|50.00|SETTLED|50.00|50.00:false,50.00:true`.
- **Causa raiz:** a quitação por participante desconta só `settledAmount` (o confirmado), e não a soma dos pagamentos. O 422 da rodada 3 tratou o sintoma do lado de quem deve, mas a listagem continua oferecendo o título.
- **Correção sugerida:**
  - Extrair o cálculo do grupo (`restanteEmCentavos` e `quitarNoFechamento` de `fechamento.service.ts:165-231`) e usá-lo aqui. Do lado que confirma, confirmar os pendentes e gravar só o que falta. Do lado que declara, gravar só o que falta declarar.
  - Em `obterDadosFechamento`, somar e marcar pelo restante descontado do declarado, ou devolver `quitavel:false` para o título totalmente declarado, e usar isso no `quitavelNoFechamento`.
- **Teste de regressão:** "quitação por participante confirma a declaração pendente em vez de duplicar" e "título com declaração pendente total não bloqueia a quitação dos demais".
- **Assinatura:** `participantes.service.ts|quitarFechamento|declaracao-pendente-ignorada`

### EXP-026 · media · erro · privacidade
- **Categoria:** privacidade (o nome da conta de terceiro revelado pelo e-mail)
- **Onde:** `nomeDaFicha` em `apps/api/src/lib/nome-da-ficha.ts:30-38`, combinado com `vincularUsuario` (`apps/api/src/modules/people/people.service.ts:217-256`), que liga uma ficha a qualquer conta ativa pelo e-mail, sem aceite (decisão registrada em `Docs/compartilhamento.md`, "O vínculo com a ficha existente").
- **Passos:**
  1. Existe uma conta `qa-exp-r4-z@exemplo.test` com o nome "qa-exp-r4-z Nome Privado", sem relação nenhuma com a casa.
  2. O dono faz `POST /pessoas {"nome":"Eu"}` e depois `POST /pessoas/<id>/vinculo {"email":"qa-exp-r4-z@exemplo.test"}`.
  3. O dono faz `GET /pessoas`.
- **Esperado:** o vínculo por e-mail revela no máximo que a conta existe, o que já acontecia antes. O nome que a pessoa deu à própria conta não aparece para quem só sabe o e-mail dela. O próprio `nomeDaFicha` diz que existe para a ficha **do dono da casa** vista pelos outros membros (EXP-019).
- **Obtido:** a resposta do vínculo já vem com `"nome":"qa-exp-r4-z Nome Privado"`, e `GET /pessoas` mostra a ficha com esse nome para o dono e para todos os membros da casa. Trocando o e-mail, dá para descobrir o nome da conta de qualquer endereço cadastrado.
- **Evidência:** `vinculo: {"id":"f1ed48e8-…","nome":"qa-exp-r4-z Nome Privado",…,"usuarioId":"f77b0024-…"} 200` · `D ve: [('qa-exp-r4-z Nome Privado', 'f1ed48e8-…'), ('Eu', …)]`.
- **Causa raiz:** a regra troca o nome de **qualquer** ficha chamada "Eu" que esteja ligada a outra conta. O nome da ficha é escolhido livremente por quem a cria.
- **Correção sugerida:** só trocar quando a ficha é a ficha própria do dono da conta naquela casa: criada por ele (`ownerId === userId`), ou a ficha da conta numa casa de que ela é membro. A ficha que outra pessoa criou e chamou de "Eu" continua com o nome dado.
- **Teste de regressão:** "ficha chamada 'Eu' criada pelo dono e vinculada a terceiro não mostra o nome da conta do terceiro".
- **Assinatura:** `nome-da-ficha.ts|nomeDaFicha|vazamento-nome-da-conta`

## Não auditado
- **Front no navegador:** vetado por orientação. O laço do EXP-025 e a falta de `useEnvioUnico` na baixa (EXP-022) foram conferidos só no código.
- **Efeito de EXP-022 no saldo de conta bancária** (baixa com `contaId` duplicada): a confirmar.
- **EXP-024 com fechamento de dois períodos do mesmo grupo e uma quitação que mistura os dois.** Pela leitura do código não há ciclo de travas, mas não foi exercitado.
- **Ex-dono que transfere a casa e sai.** A ficha "Eu" dele passaria a mostrar o nome atual da conta, e as mudanças posteriores desse nome, para quem fica. Não exercitado.

## Dados de teste criados
- Contas `@exemplo.test`:
  - `qa-exp-r4-dono` (dono de `qa-exp-r4-casa` e de `qa-exp-r4-casa-dono1..3`);
  - `qa-exp-r4-e` e `qa-exp-r4-f` (editores);
  - `qa-exp-r4-g` (editor, retirado da casa);
  - `qa-exp-r4-x` (de fora, ligado a `qa-exp-r4-amigoX`);
  - `qa-exp-r4-z` (sem casa, ligado à ficha "Eu" do EXP-026).
- A "Casa de qa-exp-r4-dono" (padrão) recebeu, **pelo agente iniciante, com a minha sessão**:
  - as pessoas `qa-ini-r4 Amigo de Fora` e `qa-ini-r4 longo…`;
  - o membro `qa-ini-r4 Editor`;
  - E, F e G como editores (meu primeiro convite).
- Pessoas em `qa-exp-r4-casa`:
  - `qa-exp-r4-amigo1` e `qa-exp-r4-amigoX`;
  - "Eu" vinculada a `qa-exp-r4-z`;
  - as fichas de nome do EXP-020: emoji de família, persa e `qa-exp-r4 a`.
- Grupos `qa-exp-r4-*`: `t1`, `c1-1..5`, `c2-1..4`, `c3-1..3`, `c4-1..3`, `d1..5`, `s1..5`, `k1..6`, `e17`, `x1..20`, `b1..12` e `dc1..3`, com as obrigações e os acertos descritos (inclusive os duplicados das provas).
- Lançamentos:
  - `qa-exp-r4-q1..4-a/b` e `qa-exp-r4-acerto-q1..4`;
  - `qa-exp-r4-w-devo` e `qa-exp-r4-w-recebo`;
  - `qa-exp-r4-X-me-deve` e `qa-exp-r4-depois-da-saida`.
- Fechamentos por participante nº 1 a 6 em `qa-exp-r4-casa`.
- Recorrências `qa-exp-r4-rec-2100-12` e `qa-exp-r4-rec-1900-01`.
- Banco: só leitura (`SELECT`) para conferir os pagamentos. Nada foi escrito direto.
