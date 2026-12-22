---
agente: experiente
rodada: 3
data: 2026-12-21
escopo: família
ambiente: http://localhost:4000 (provas por curl/urllib, cookie jar próprio) — web não usada
linha_de_base: "vitest api 548/548 · web 83/83 · shared 47/47 · tsc ok · eslint ok (informado pelo orquestrador) · prettier 33 antigos · audit não rodado"
achados_erro: 7
achados_decisao: 0
achados_sugestao: 0
---

# Relatório — auditoria técnica — rodada 3

## Resumo
EXP-009 a EXP-014 estão **fechados e provados no sistema**. Na amostragem, EXP-001, 003, 005, 006 e 008 continuam fechados. A regra "cada um quita o que é seu" funciona no caminho feliz: o fechamento parcial quita só o que é de quem fecha, o acerto nasce pendente ou confirmado conforme o lado e o estorno funciona.

O fechamento parcial abriu furos novos, todos de coerência do rateio. Nenhum vaza dado de outro membro.
1. **Dois fechamentos ao mesmo tempo duplicam o pagamento de acerto** (EXP-015). Aconteceu em 6 de 6 tentativas: dois membros fechando juntos, ou o mesmo membro com dois cliques.
2. **O estorno do acerto deixa uma obrigação aberta num período `CLOSED`.** A prévia oferece "Fechar" e o POST recusa com 422 (EXP-016).
3. **O autor exclui a despesa depois que outro membro já fechou a parte dele.** O acerto some, e o fechamento fica "Parcial" para sempre, com um plano que não existe mais (EXP-017).

O nome "Eu" da ficha do dono aparece para os outros membros como contraparte, em Pessoas e no plano do fechamento (EXP-019). As outras três são `baixa`.

## Linha de base
Não rodada, por orientação do orquestrador (`linha-de-base.md`).

| Comando | Resultado |
|---|---|
| `pnpm test` (api) | 548/548 (informado) |
| `pnpm test` (web) | 83/83 (informado) |
| `pnpm test` (shared) | 47/47 (informado) |
| `pnpm typecheck` / `pnpm lint` | ok (informado) |
| `npx prettier --check` | 33 arquivos antigos, fora do escopo |
| `pnpm audit` | não rodado |

## Reteste das rodadas anteriores no sistema

| ID | Resultado | Evidência (respostas reais) |
|---|---|---|
| EXP-009 | **Fechado** | No grupo `qa-exp-r3-g1`, o editor E, **sem** liberação, fecha 2026-11: `201`, com `fechado:false`, `obrigacoesQuitadas:4` e `obrigacoesEmAberto:2`. O a receber do dono contra `amigo1` continua `OPEN`, sem pagamento. As quitações viraram `Payment`, e o estorno funciona: dono `DELETE /lancamentos/<id>/baixa` → `200`, título `OPEN`. |
| EXP-010 | **Fechado** | E lança despesa paga por F para o dono (`qa-exp-r3-imposta`) → `422 "Você precisa pagar ou participar…"`. Paga pelo dono para F (`imposta2`) → `422`. |
| EXP-011 | **Fechado** | Despesa paga por `amigo1` (sem conta) e lançada por E: dono `404`, F `404`, **E `200`**. |
| EXP-012 | **Fechado** | O amigo de fora (`qa-exp-r3-x`) vê `qa-exp-r3-devo-ao-X` com `podePedirAlteracao:false`. `POST /solicitacoes` → `422 "Ninguém desta casa… pode decidir"`. |
| EXP-013 | **Fechado** | X declara 60,00 (pendente). `DELETE …/pagamentos/<pag>` → `200`; o estorno da própria declaração pendente → `200`. Depois que o dono confirma: remover → `422`, estornar → `422`. `podeRemover` muda de `true` para `false`. |
| EXP-014 | **Fechado** | Com a visão liberada, E abre `mes=2031-07`: 0 parcelas de `qa-exp-r3-aluguel` geradas no extrato do dono. |
| EXP-001 | Fechado (amostra) | Editor `POST /pessoas/<amigo2>/vinculo` → `403`. |
| EXP-003 | Fechado (amostra) | Dono e F excluem a despesa lançada por E → `404`. |
| EXP-005 | Fechado (amostra) | Aprovar e recusar ao mesmo tempo → `[200, 409]`. |
| EXP-006 | Fechado (amostra) | Três pedidos simultâneos → `[201, 409, 409]`. |
| EXP-008 | Fechado (amostra) | Editor com liberação: `PATCH`, `DELETE`, `/baixa` e `/adiar` → `404`. Saída com `somenteLeitura:true`, `podeDeclararPagamento:false` e `podePedirAlteracao:true`. |

### Prioridade 2 e 3: provado sem defeito
- **Fechamento parcial em sequência.** Depois de E, o dono fecha: `fechado:true`, `obrigacoesQuitadas:2`. O acerto pendente de E foi **confirmado**, e não duplicado. A lista registra `fechado:true` com `fechadoEm`. Novo fechamento → `422 "Este período já foi fechado"`. F, sem nada seu, recebe `422`, e a prévia dele diz `obrigacoesSuas:0`.
- **Acerto pendente × confirmado.**
  - Quem fecha como devedor de outra conta (E → dono) gera o acerto `confirmado:false`.
  - Quem fecha como credor (E ← F) ou como devedor de ficha sem conta (E → `amigo1`) gera `confirmado:true`.
- **Despesa sem autor** (`createdByUserId` anulado só nas minhas despesas `qa-exp-r3-g5-*`):
  - Despesa paga por `amigo1` e dividida com `amigo2` e E: dono e F → `404`.
  - Despesa do dono dividida com E e F: E e F → `404`, o dono → `200`.
  - O fechamento do dono quitou a obrigação `amigo2 → amigo1` da despesa sem autor. Está documentado ("de qualquer despesa sem autor gravado").
- **`podePedirAlteracao` coerente com o 422.** O colaborador com liberação vê o privado do dono com `podePedirAlteracao:true`, e o pedido dá `201`. Proposta com `vencimento` aprovada → `200`, data aplicada.
- **Autorização do fechamento.** `x-espaco` alheio → `403`. Grupo de outra casa → `404`. Colaborador fechando ou lançando despesa → `403`.
- **`dataSchema` com o que o front envia.** Todos responderam `201`:
  - `2026-12-21`;
  - `2026-12-21T00:00:00.000Z`;
  - `2026-12-21T23:30:00-03:00`;
  - ` 2026-12-21 ` (com espaços);
  - `1900-01-01` e `2100-12-31`.

  Recusados com `400 "Data inválida"`: `2026-02-29`, `2101-01-01`, `1899-12-31` e `2026-12-21 10:00`.

  O front envia `String(campo date)` em lançamento, baixa, rolê e quitação do fechamento por participante (`painel-de-lancamento.tsx:227`, `lista-de-lancamentos.tsx:740`, `grupo.tsx:347` e `painel-quitacao.tsx:78`). Importação de CSV e relatório continuam com `z.coerce.date()` e não passam pelo `dataSchema`. Nenhuma rota que o front usa passou a dar 400.
- **`nomeLimpo`.** Preservados sem mudança:
  - `Zé`, `José Ñandú`, `Lu` e `D'Ávila-Souza`;
  - `José` escrito com acento combinante;
  - `Ana 🙂`, `👍🏽` e `🇧🇷 Brasil`.

  `🙂🙂`, só de emoji, é recusado (decisão registrada no código). Nomes de um caractere (`A`, `Ø`, `李`) são recusados pelo `min(2)`, que **já existia** antes da família. Por isso não viraram achado. Ver EXP-020 para o que é alterado.

## Achados

### EXP-015 · media · erro · concorrencia
- **Categoria:** concorrencia (acerto em dobro no fechamento de grupo)
- **Onde:** `POST /grupos/:id/fechamento`, `fecharPeriodo` em `apps/api/src/modules/groups/fechamento.service.ts:294-331` e `quitarNoFechamento` em `:180-212`.
- **Passos:**
  1. Grupo com a despesa "dono paga 100, divide com E". Gera E → dono, 50,00.
  2. Dono e E fazem `POST /grupos/<id>/fechamento {"periodo":"2026-10"}` ao mesmo tempo.
  3. Segunda variante: E fecha a parte dele (o `Settlement` fica `OPEN`). Depois, o dono dispara dois `POST` iguais ao mesmo tempo (duplo clique). Despesa "dono paga 90, divide com E e `amigo1`".
- **Esperado:** o resultado de um fechamento só. Cada obrigação recebe um acerto, e o segundo pedido recebe 422 ("nada em aberto") ou 409.
- **Obtido:** 3 de 3 tentativas em cada variante.
  - Variante 1: `[201 (fechado:true), 201 (fechado:false)]`. O título de 50 ficou com **dois pagamentos de 50**, um confirmado (do dono) e um pendente (de E), sobre um título já `SETTLED`.
  - Variante 2: `[201, 201]`. O título `amigo1 → dono` de 30 ficou com **dois acertos confirmados de 30**, ou seja, 60 pagos. Os dois responderam `obrigacoesQuitadas`, e a tela anuncia a quitação duas vezes.
- **Evidência:** `corrida1 0 [(201,(True,1)),(201,(False,1))]` · `qa-exp-r3-c1-0|REC|qa-exp-r3-e|50|SETTLED|liq=50|pags=[('50',True),('50',False)]` · `corrida2 0 [(201,(True,1)),(201,(True,2))]` · `qa-exp-r3-c2-0|REC|qa-exp-r3-amigo1|30|SETTLED|liq=30|pags=[('30',True),('30',True)]`.
- **Causa raiz:**
  - A checagem `jaFechado` fica fora da transação.
  - `apurar` lê as obrigações e os pagamentos sem trava. As duas transações (READ COMMITTED) veem "sem pagamento" e cada uma grava o `restante` inteiro.
  - Quando o `Settlement` já existe, o `upsert` não colide, e nada barra a segunda.
- **Correção sugerida:**
  - Dentro da transação, travar antes de apurar: `SELECT … FROM "Obligation" WHERE id IN (…) FOR UPDATE`, ou a linha do `Settlement`, criada antes com `ON CONFLICT DO NOTHING` e depois travada. Mesmo padrão de `solicitacoes.service.ts:criar`.
  - Recalcular o `restante` depois da trava.
- **Teste de regressão:** "dois fechamentos simultâneos do mesmo período geram um acerto por obrigação".
- **Assinatura:** `fechamento.service.ts|fecharPeriodo|concorrencia-acerto-duplicado`

### EXP-016 · media · erro · regra-de-negocio
- **Categoria:** regra de negócio (obrigação aberta em período `CLOSED`, sem caminho de volta pelo grupo)
- **Onde:** `fecharPeriodo` em `apps/api/src/modules/groups/fechamento.service.ts:294-301`, e `preverFechamento` em `:248-273`. Na tela, `grupo.tsx:244-256` e `:401-416`.
- **Passos:**
  1. Grupo `qa-exp-r3-g1`, período 2026-11 fechado por inteiro (`fechado:true`).
  2. O dono estorna o acerto do a receber contra `amigo1` (`DELETE /lancamentos/<id>/baixa` → `200`, título `OPEN`).
  3. `GET /grupos/<id>/fechamento?periodo=2026-11` e `POST` do mesmo período.
- **Esperado:** "Estornar baixa desfaz o fechamento daquela obrigação" (`Docs/rateio-de-grupo.md`, "O que o fechamento grava"). O período volta a `OPEN`, para quem está na obrigação fechá-la de novo, ou pelo menos a prévia não oferece um fechamento que vai ser recusado.
- **Obtido:**
  - A prévia diz `obrigacoesSuas:1, obrigacoesEmAberto:1`. A tela então mostra **"Fechar nov. de 2026"** com "Fechar quita 1 conta, todas suas, e o mês fica fechado".
  - O `POST` responde `422 "Este período já foi fechado"`.
  - `GET /fechamentos` continua dizendo `fechado:true`, com o plano antigo.
  - O mesmo acontece com uma despesa lançada **depois** do fechamento num rolê do período: `201` na criação, prévia `obrigacoesSuas:1`, fechar → `422`. Esse caminho já existia antes da família, mas a causa é a mesma.
- **Evidência:** `D estorna acerto amigo1 200 …|OPEN|liq=0|pags=[]` · `previa D apos estorno 200 1 1` · `fechamentos apos estorno [('2026-11', True)]` · `D refecha apos estorno 422 "Este período já foi fechado"` · `despesa em periodo CLOSED 201` · `previa 1 2` · `fecha 422`.
- **Causa raiz:** o status do `Settlement` só é recalculado dentro de `fecharPeriodo`, e `fecharPeriodo` recusa período `CLOSED` antes de olhar se sobrou obrigação aberta. Estornar ou lançar despesa no período não reabre o `Settlement`.
- **Correção sugerida:**
  - Decidir "fechado" pela contagem de obrigações abertas, e não pelo status gravado. Ou reabrir o `Settlement` (`OPEN`, `closedAt` nulo) quando o estorno atinge um pagamento de acerto do fechamento ou quando entra despesa nova no período.
  - Alternativa: recusar despesa nova em período `CLOSED`, e fazer a prévia devolver `obrigacoesSuas:0` com `fechado:true`.
- **Teste de regressão:** "estornar o acerto de um período fechado permite fechá-lo de novo" e "prévia de período fechado não oferece fechar".
- **Assinatura:** `fechamento.service.ts|fecharPeriodo|estorno-periodo-fechado`

### EXP-017 · media · erro · regra-de-negocio
- **Categoria:** regra de negócio (exclusão de despesa já acertada por outro membro)
- **Onde:** `excluirDespesa` em `apps/api/src/modules/groups/groups.service.ts:440-450`.
- **Passos:**
  1. Grupo `qa-exp-r3-g4`: o dono lança "paga 100, divide com E". Gera E → dono, 50,00.
  2. E fecha a parte dele em 2026-08 (`201`, `fechado:false`). O título ganha o acerto **pendente** de E.
  3. O dono (autor) faz `DELETE /despesas/<id>`.
- **Esperado:** "Só quem lançou exclui a despesa, e não depois que algo dela foi acertado (no fechamento ou por baixa)" (`Docs/rateio-de-grupo.md`, "Restrições"). Deveria dar 422.
- **Obtido:**
  - `200 {"ok":true}`. A obrigação e o acerto de E somem, porque o pagamento sai em cascata.
  - O `Settlement` de 2026-08 fica `OPEN` ("Parcial") para sempre, com a transferência `qa-exp-r3-e → Eu 50`, num período cuja prévia agora diz `totalDoPeriodo 0.00`.
  - Não dá para fechar de novo, porque não há nada em aberto (422).
- **Evidência:** `E fecha parte 201 (False, 1)` · `D …|qa-exp-r3-e|50|OPEN|liq=0|pags=[('50', False, True)]` · `D exclui despesa com acerto pendente do E 200` · `fechamentos [('2026-08', False, [('qa-exp-r3-e','Eu','50')])]` · `previa D 0.00 0`.
- **Causa raiz:** `jaAcertada` conta só `status: 'SETTLED'` ou `settledAmount > 0`. Pagamento pendente (o acerto de quem fecha devendo a outra conta, ou a declaração do devedor) não entra no `settledAmount`, então não bloqueia.
- **Correção sugerida:**
  - Bloquear também quando existe qualquer `Payment` em obrigação da despesa (`payments: { some: {} }`).
  - Ao excluir, recalcular ou apagar o `Settlement` do período que fica sem obrigações.
- **Teste de regressão:** "autor não exclui despesa com acerto pendente de outro membro".
- **Assinatura:** `groups.service.ts|excluirDespesa|acerto-pendente-ignorado`

### EXP-018 · baixa · erro · regra-de-negocio
- **Categoria:** regra de negócio (a prévia promete o que o fechamento recusa)
- **Onde:** `preverFechamento` em `apps/api/src/modules/groups/fechamento.service.ts:268-270`, e `quitarNoFechamento` em `:196-212`.
- **Passos:** E fecha a parte dele em `qa-exp-r3-g4`. A obrigação dele com o dono fica `OPEN`, com o acerto pendente. Depois, `GET /grupos/<id>/fechamento?periodo=2026-08` como E.
- **Esperado:** `obrigacoesSuas:0`, porque não há mais o que E possa fazer.
- **Obtido:** `obrigacoesSuas:1`. A tela mostra "Fechar agosto de 2026" de novo, e o `POST` dá `422 "Você não tem nada em aberto neste período…"`. Isso dura até o dono confirmar.
- **Evidência:** `previa E apos fechar 200 suas 1 abertas 1` · `E fecha de novo 422`.
- **Causa raiz:** a prévia conta pelo `ehDeQuemFecha`, sem descontar o que já foi declarado. O fechamento só conta o que `quitarNoFechamento` mexeu (`restante > 0`).
- **Correção sugerida:** na prévia, contar só as obrigações com `restante > 0` ou com pendência que quem pede confirmaria. É o mesmo cálculo de `quitarNoFechamento`, extraído numa função.
- **Assinatura:** `fechamento.service.ts|preverFechamento|obrigacoesSuas-pendente`

### EXP-019 · media · erro · privacidade-apresentacao
- **Categoria:** apresentação de dado entre membros (a ficha "Eu" do dono vista pelos outros)
- **Onde:** `criarEspacoPessoal` em `apps/api/src/modules/spaces/espaco-pessoal.ts:13-33` e `criar` em `spaces.service.ts:61`. A ficha do dono nasce com `name: 'Eu'`, e esse nome é servido sem mudança aos outros membros: contraparte em `entries.service.ts` `paraSaida`, `GET /pessoas`, membros do grupo, `saldos` e `transferencias` do fechamento.
- **Passos:** casa `qa-exp-r3-casa`, do dono, com E como editor.
  1. Como E, `GET /pessoas`.
  2. A lista de a pagar de E.
  3. A prévia do fechamento do grupo.
- **Esperado:** cada membro vê os outros pelo nome. "Eu", na tela de E, deveria ser o próprio E.
- **Obtido:**
  - `GET /pessoas` de E: `[('Eu', True), …, ('qa-exp-r3-e', True), …]`. O dono aparece como "Eu", e E aparece pelo nome.
  - O a pagar de E sobre `qa-exp-r3-d1` diz `contraparte: "Eu"`, o que se lê como "devo a mim mesmo".
  - O plano do fechamento visto por E diz "qa-exp-r3-e paga **Eu** 85,00". `Docs/rateio-de-grupo.md` usa o mesmo plano para "quem paga quem".
  - O amigo de fora (`qa-exp-r3-x`) vê a dívida dele com `contraparte: "Eu"`.
- **Evidência:** `E ve pessoas [('Eu', True), ('qa-exp-r3-amigo1', False), …, ('qa-exp-r3-e', True), ('qa-exp-r3-f', True)]` · `qa-exp-r3-d1|PAY|Eu|100|OPEN` (lista de E) · `transferencias: [{"de":"qa-exp-r3-e","para":"Eu","valor":"85.00"}]` · `X ve qa-exp-r3-X-me-deve|PAY|Eu|60`.
- **Por que agora:** antes da família, a ficha "Eu" só aparecia ao próprio dono, salvo no caso do amigo ligado. Com a casa compartilhada, ela vira cadastro de todos e aparece em toda obrigação entre membros. O seletor do front (`seletor-de-pessoa.tsx:115`) já usa "Eu" como rótulo da ficha própria, o que reforça a leitura errada.
- **Correção sugerida:** gravar a ficha com o nome da conta e mostrar "Eu" só quando `usuarioId === eu`, no front ou na saída da API. Ou trocar, na saída, o nome de qualquer ficha ligada a outra conta pelo nome da conta. Migrar as fichas "Eu" existentes.
- **Teste de regressão:** "membro vê o dono pelo nome, e não como 'Eu', em pessoas, lançamentos e fechamento".
- **Assinatura:** `espaco-pessoal.ts|criarEspacoPessoal|nome-eu-compartilhado`

### EXP-020 · baixa · erro · validacao
- **Categoria:** validação (a limpeza altera texto legítimo)
- **Onde:** `INVISIVEIS` em `packages/shared/src/texto.ts:15-16`, usado por `limparTexto`, `textoLimpo` e `nomeLimpo`.
- **Passos:** `POST /pessoas` com `qa-exp-r3 👨‍👩‍👧 Família` (com U+200D) e com um nome persa com U+200C (`می‌خواهم`). `POST /lancamentos` com a descrição `qa-exp-r3 festa 👨‍👩‍👧`.
- **Esperado:** o texto gravado igual ao digitado. O U+200D compõe o emoji de família, de pele e de profissão; o U+200C é ortografia obrigatória em persa e em línguas indianas.
- **Obtido:** `201`, mas gravado como `👨👩👧` (três emojis soltos) e com o persa sem o U+200C. O resultado é **ALTERADO** nos três casos.
- **Causa raiz:** a classe `\u200B-\u200F` inclui o U+200C (ZWNJ) e o U+200D (ZWJ), que só são invisíveis quando estão sozinhos.
- **Correção sugerida:** tirar U+200C e U+200D da remoção. A regra "precisa ter algo visível" (`VISIVEL`) já recusa o texto feito só deles.
- **Assinatura:** `texto.ts|limparTexto|remove-juncao-legitima`

### EXP-021 · baixa · erro · datas
- **Categoria:** datas (mês de referência sem o intervalo do `dataSchema`)
- **Onde:** `mesDeReferenciaSchema` em `packages/shared/src/schemas/cartao.ts:16-18`, usado em `?mes=` de `GET /lancamentos` e em `inicioEm`/`fimEm` da recorrência. Também `gerarParcelasDoMes` em `apps/api/src/modules/entries/recorrencias.service.ts:295`, com `Date.UTC` em `:92-94`.
- **Passos:**
  1. O dono abre `GET /lancamentos?mes=2101-01` com uma recorrência ativa.
  2. Edita a parcela pelo formulário, que sempre reenvia `vencimento` (`painel-de-lancamento.tsx:227`).
  3. Cria uma recorrência com `inicioEm: "0001-01"` e abre `mes=0001-01`.
- **Obtido:**
  - É gerada a parcela com vencimento `2101-01-05`. O `PATCH` com o corpo do front responde `400 "Data inválida"` (campo `vencimento`), e só um `PATCH` de descrição isolada passa. Pela tela, a parcela não se edita.
  - A recorrência `0001-01` é aceita (`201`), e a parcela nasce em **`1901-01-05`**. `Date.UTC` trata anos de 0 a 99 como 1900+.
- **Correção sugerida:** limitar `mesDeReferenciaSchema` a `ANO_MINIMO`–`ANO_MAXIMO`, como o `dataSchema`. Isso fecha também a sugestão da janela de meses do EXP-014.
- **Assinatura:** `recorrencias.service.ts|gerarParcelasDoMes|mes-fora-do-intervalo`

## Não auditado
- **Front no navegador:** vetado por orientação. Os botões do fechamento foram conferidos só no código (`grupo.tsx`, `acoes-do-lancamento.ts`). `fechamento.tsx`, `solicitacoes.tsx` e `familia.tsx` não foram abertos.
- **EXP-002, 004 e 007:** não reamostrados nesta rodada.
- **Despesa sem autor:** só pelo meu próprio dado, com `createdByUserId` anulado no banco nas três despesas `qa-exp-r3-g5-*`. Existem 7 despesas antigas sem autor no banco de desenvolvimento, e não toquei nelas.
- **Corrida com 3 ou mais membros fechando juntos**, e fechamento simultâneo a um estorno.
- **Relatórios (`ReportGrant`) e exportação LGPD** com fichas em várias casas.

## Dados de teste criados
- Contas `@exemplo.test`:
  - `qa-exp-r3-dono` (dono da casa `qa-exp-r3-casa`);
  - `qa-exp-r3-e` e `qa-exp-r3-f` (editores);
  - `qa-exp-r3-c` (colaborador);
  - `qa-exp-r3-x` (de fora, ligado à ficha `qa-exp-r3-amigoX`).
- Pessoas: `qa-exp-r3-amigo1`, `qa-exp-r3-amigo2` e `qa-exp-r3-amigoX`. As pessoas de teste de nomes foram criadas e apagadas.
- Grupos:
  - `qa-exp-r3-g1` (2026-11 `CLOSED`, com o acerto de `amigo1` estornado e a despesa `qa-exp-r3-pos-fechamento`);
  - `qa-exp-r3-g4` (2026-08 `OPEN` órfão);
  - `qa-exp-r3-g5` (despesas sem autor);
  - `qa-exp-r3-c1-0..2` e `qa-exp-r3-c2-0..2` (corridas, com acertos duplicados).
- Lançamentos:
  - `qa-exp-r3-devo-ao-X`;
  - `qa-exp-r3-X-me-deve` (quitado);
  - `qa-exp-r3-privado-D` (valor 100 e vencimento 30/12 após o pedido aprovado; um pedido pendente das corridas).
- Recorrências `qa-exp-r3-aluguel` (parcelas de 2099-01 e 2101-01, esta com a descrição `qa-exp-r3-aluguel-x` e baixa) e `qa-exp-r3-rec-0001` (parcela de 1901-01).
- Liberações de visão do dono para C e para E.
