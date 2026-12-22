---
agente: iniciante
rodada: 3
data: 2026-12-21
escopo: familia
ambiente: http://localhost:5173 + http://localhost:4000
campos_inventariados: 35
campos_com_t1: 35
campos_com_t2: 35
testes_extras: [T3, T4, T5, T6, T7, T8, T9]
achados_erro: 10
achados_decisao: 0
achados_sugestao: 2
---

# Relatório — usuário iniciante — rodada 3

## Resumo
Os itens INI-001 a INI-009 da rodada 2 estão corrigidos. O grave agora é clique duplo ao fechar: tanto o fechamento do grupo quanto a quitação por participante gravam pagamentos em dobro, e a quitação ainda cria dois títulos de acerto. O nome do rolê não tem limite (a página do grupo chega a 45637 px) e os formulários do grupo falham em silêncio e duplicam. Os campos de grupo e fechamento não tinham sido inventariados nas rodadas anteriores.

## Rodada 2 conferida
INI-001 (membros em "Para quem", tela), INI-002 (A pagar em 375 px, sem estouro), INI-003 (invisíveis recusados em casa e mensagem; `\u202E` é removido), INI-004 (textos), INI-005 ("+ Cadastrar" ausente para colaborador), INI-006 (nome da pessoa no pedido), INI-007 (ajuda "Hoje é" quebra), INI-008 (datas: 400 "Data inválida"), INI-009 (`-()`, `+++`, `()` recusados): todos corrigidos.

## Cobertura

"tela+API" em lista fechada quer dizer: valores forjados pela API e controle conferido na tela ou no código. "✅ API" sem tela nesta rodada: a tela foi conferida na rodada 2 e o componente não mudou.

| Tela | Campo | Arquivo | T1 | T2 | Extras |
|---|---|---|---|---|---|
| Família › Renomear | Nome da casa | `familia.tsx` | ✅ API | ✅ API | T7 |
| Família › Minhas casas | Nova casa | `familia.tsx` | ✅ API | ✅ API | T7 |
| Família › Convidar | E-mail | `familia.tsx` | ✅ API | ✅ API | T6 T7 |
| Família › Convidar | Papel | `familia.tsx` | ✅ API | ✅ API | — |
| Família › Convidar | WhatsApp | `familia.tsx` | ✅ API | ✅ API | T6 T7 |
| Família › Convidar | Vincular pessoa | `familia.tsx` | ✅ API | ✅ API | — |
| Família | Papel do membro | `familia.tsx` | ✅ API | ✅ API | — |
| Família | Visão | `familia.tsx` | ✅ API | ✅ API | — |
| Família | Tornar padrão | `familia.tsx` | ✅ API | ✅ API | T8 |
| Seletor de casa | `x-espaco` | `seletor-de-espaco.tsx` | ✅ API | ✅ API | T8 |
| Convite público | Nome | `convite-familia.tsx` | ✅ API | ✅ API | T7 |
| Convite público | Senha/Repita | `convite-familia.tsx` | ✅ API | ✅ API | T7 |
| Convite público | Aceites | `convite-familia.tsx` | ✅ API | ✅ API | — |
| Solicitações | Observação da decisão | `solicitacoes.tsx` | ✅ API | ✅ API | T8 |
| Pedir alteração | O que está errado | `painel-de-lancamento.tsx` | ✅ tela+API | ✅ tela+API | T3 T4 T7 T8 |
| Pedir alteração | Descrição | idem | ✅ tela+API | ✅ tela+API | T7 |
| Pedir alteração | Valor | idem | ✅ API | ✅ API | T6 |
| Pedir alteração | Vencimento | idem | ✅ API | ✅ API | T6 |
| Pedir alteração | Forma | idem | ✅ tela+API | ✅ tela+API | — |
| Pedir alteração | Observação | idem | ✅ API | ✅ API | T8 |
| Pedir alteração | Categoria | `seletor-de-categoria.tsx` | ✅ API | ✅ API | — |
| Pedir alteração | Para quem | `seletor-de-pessoa.tsx` | ✅ tela+API | ✅ tela+API | T8 T9 |
| Grupo | Mês | `grupo.tsx` | ✅ tela+API | ✅ tela+API | T8 |
| Grupo › Adicionar | Pessoa | `grupo.tsx` | ✅ tela+API | ✅ tela+API | T7 |
| Grupo › Novo rolê | Nome | `grupo.tsx` | ✅ tela+API | ✅ tela+API | T3 T4 T7 T8 |
| Grupo › Novo rolê | Data | `grupo.tsx` | ✅ tela+API | ✅ tela+API | T6 T7 |
| Fechamento | Mês (URL) | `fechamento.tsx` | ✅ API | ✅ API | — |
| Fechamento | Caixas de inclusão | `fechamento.tsx` | ✅ tela+API | ✅ tela+API | T8 |
| Fechamento | Acertar todo mês | `fechamento.tsx` | ✅ tela+API | ✅ tela+API | T7 |
| Fechamento | Dia do mês | `fechamento.tsx` | ✅ tela+API | ✅ tela+API | T7 |
| Quitação | Data | `painel-quitacao.tsx` | ✅ API | ✅ API | T8 |
| Quitação | Lançar diferença | `painel-quitacao.tsx` | ✅ tela+API | ✅ tela+API | T4 |
| Quitação | Descrição do acerto | `painel-quitacao.tsx` | ✅ tela+API | ✅ tela+API | T3 T4 T7 T9 |
| Quitação | Vencimento | `painel-quitacao.tsx` | ✅ API | ✅ API | T8 |
| Quitação | Forma | `painel-quitacao.tsx` | ✅ API | ✅ API | T8 |

## Achados

### INI-001 · critica · erro · T4
- **Campo:** Confirmar fechamento (quitação em lote) — `apps/api/src/modules/entries/participantes.service.ts:399-475` e `apps/web/src/features/participantes/painel-quitacao.tsx:197`
- **Camadas:** botão só com `disabled={quitar.isPending}` (sem `useEnvioUnico`) · a API lê os títulos abertos FORA da transação (linha 408) e não os trava.
- **Passos:** 1. Fechamento com um participante. 2. "Quitar N contas". 3. Dois cliques em "Confirmar fechamento".
- **Esperado:** um fechamento; o segundo é recusado ("Algum lançamento selecionado mudou").
- **Obtido:** dois 200, fechamentos nº 5 e nº 6 com 7 quitados cada e DOIS títulos de acerto. Pela API em paralelo, um título de R$ 70 ficou com pagamentos `['70','70']` e surgiram dois acertos de R$ 70.
- **Evidência:** respostas `{"numero":5,"quitados":7,...}` e `{"numero":6,"quitados":7,...}` no clique duplo pela tela; listagem de lançamentos.
- **Correção sugerida:** ler e travar (`FOR UPDATE`) dentro da transação, e usar `useEnvioUnico` no painel.
- **Assinatura:** `apps/api/src/modules/entries/participantes.service.ts|quitar-fechamento|T4-duplo`

### INI-002 · critica · erro · T4
- **Campo:** "Fechar mês" do grupo — `apps/api/src/modules/groups/fechamento.service.ts` (`fecharPeriodo`/`quitarNoFechamento`) e `apps/web/src/pages/grupo.tsx:383`
- **Passos:** 1. Grupo com despesa no mês. 2. "Fechar a minha parte". 3. Dois cliques em "Fechar mês".
- **Esperado:** um pagamento por obrigação.
- **Obtido:** dois 201; cada obrigação de R$ 30 ficou com dois pagamentos de R$ 30. Repetido pela API em paralelo: obrigação de R$ 20 com `['20','20']`. A lista mostra "Pagamentos (2)".
- **Evidência:** dois `POST /grupos/:id/fechamento 201` na rede; `GET /lancamentos?situacao=TODAS`.
- **Correção sugerida:** travar o grupo/obrigações na transação e `useEnvioUnico` no botão.
- **Assinatura:** `apps/api/src/modules/groups/fechamento.service.ts|fechar-periodo|T4-duplo`

### INI-003 · critica · erro · T1
- **Campo:** Nome do rolê — `packages/shared/src/schemas/grupo.ts:27`, `apps/web/src/pages/grupo.tsx:172`
- **Camadas:** front sem `maxLength` · API `z.string().trim().min(2)` sem máximo, sem `textoLimpo` · banco text.
- **Passos:** criar rolê com 5000 `a`; abrir o grupo em 375×812. Também `\u0000ab`, `\u3164\u3164`, `\u200B\u200B`.
- **Esperado:** limite com mensagem; invisíveis recusados; texto quebra no cartão.
- **Obtido:** 5000 salvo (201) e a página passa a ter `scrollWidth` 45637 px; `\u0000` → 500 "Erro interno"; nomes só de invisíveis → cartões em branco.
- **Evidência:** `INI-001-role-longo.jpg`; respostas da API.
- **Correção sugerida:** `nomeLimpo(...max(80))`, `maxLength={80}` e `wrap-anywhere`/`truncate` no cartão. O nome do grupo e a descrição da despesa (`grupo.ts`) usam o mesmo `trim()` cru (a confirmar).
- **Assinatura:** `packages/shared/src/schemas/grupo.ts|nome-do-role|T1-tamanho`

### INI-004 · alta · erro · T7
- **Campo:** formulários e botões do grupo — `apps/web/src/pages/grupo.tsx:319,347`
- **Passos:** (a) Novo rolê com nome "a" ou dois espaços › Criar. (b) Como colaborador ou leitor: Novo rolê/Adicionar › enviar. (c) Dois cliques em Criar.
- **Esperado:** mensagem junto do campo; botões ausentes para quem não pode; um rolê só.
- **Obtido:** (a) 400 "Informe o nome do rolê" e a tela não mostra nada; (b) 403 e nada na tela; "Adicionar", "Novo rolê" e "Fechar" aparecem para colaborador (`usePapel` não é usado); (c) dois rolês criados.
- **Evidência:** rede: 400, 403, 403, dois 201; painel inalterado sem `role="alert"`.
- **Correção sugerida:** mostrar o erro da mutação, `useEnvioUnico`, `disabled`, e esconder por `podeEditar`.
- **Assinatura:** `apps/web/src/pages/grupo.tsx|role-membro|T7-sem-erro`

### INI-005 · media · erro · T1
- **Campo:** Descrição do acerto — `packages/shared/src/schemas/fechamento.ts` (`novoTituloDoAcertoSchema`), `painel-quitacao.tsx`
- **Camadas:** front sem `maxLength` · API `z.string().trim().min(2)` · o lançamento criado tem limite de 120 na edição.
- **Passos:** quitar com descrição de 5000 caracteres (ou 310 pela tela); depois editar o título criado sem mudar nada. Testar `\u0000ab` e `\u3164\u3164`.
- **Esperado:** limite de 120; invisíveis recusados.
- **Obtido:** 200 e título com 5009 caracteres; `PATCH` dele → 400 "Use até 120 caracteres" (não dá para salvar a edição); `\u0000` → 500; só invisíveis → título em branco.
- **Evidência:** respostas da API.
- **Correção sugerida:** `textoLimpo(z.string().min(2).max(120))` e `maxLength={120}`.
- **Assinatura:** `packages/shared/src/schemas/fechamento.ts|descricao-do-acerto|T1-tamanho`

### INI-006 · media · erro · T8
- **Campo:** nome do participante no Fechamento — `apps/web/src/pages/fechamento.tsx:186,332`
- **Passos:** pessoa com nome de 80 caracteres sem espaço (dentro do limite); abrir o fechamento em 375 px e "Quitar".
- **Esperado:** o nome quebra.
- **Obtido:** `scrollWidth` 663 px; título e saldo cortados; o painel de quitação fica com 662 px.
- **Evidência:** `INI-fechamento-nome.jpg`.
- **Correção sugerida:** `wrap-anywhere` no `h1`, no resumo e na descrição do `Painel`.
- **Assinatura:** `apps/web/src/pages/fechamento.tsx|nome-do-participante|T1-tamanho`

### INI-007 · media · erro · T7
- **Campo:** Dia do mês — `apps/web/src/pages/fechamento.tsx` (`Agenda`)
- **Passos:** ligar "Acertar todo mês", digitar 45 e sair do campo.
- **Esperado:** aviso "Use um valor até 31".
- **Obtido:** `PUT .../agenda` 400, o campo continua mostrando 45, sem mensagem; o salvo continua 1.
- **Evidência:** rede e DOM sem `role="alert"`.
- **Assinatura:** `apps/web/src/pages/fechamento.tsx|dia-do-mes|T7-sem-erro`

### INI-008 · media · erro · T9
- **Campo:** ficha do dono vista pelos outros membros — `apps/api/src/modules/spaces/espaco-pessoal.ts` (ficha criada como "Eu")
- **Passos:** convidar um colaborador; como ele, abrir A receber, "Pedir alteração" › "De quem", e o grupo.
- **Esperado:** o nome do dono.
- **Obtido:** o dono aparece como "Eu": "Eu · Avulso" no lançamento, opção "Eu" no seletor (ao lado de "Ninguém"), "colab paga Eu" no fechamento do grupo. Quem lê entende que é ele mesmo, e pode escolher o dono no lugar de si.
- **Evidência:** texto das telas na sessão do colaborador; `GET /pessoas` → `"nome":"Eu"` com o `usuarioId` do dono.
- **Correção sugerida:** em casa com mais de um membro, exibir o nome da conta para a ficha de outro membro que ainda se chama "Eu".
- **Assinatura:** `apps/api/src/modules/spaces/espaco-pessoal.ts|ficha-eu|T9-nome-ambiguo`

### INI-009 · baixa · erro · T6
- **Campo:** datas de carimbo — `apps/web/src/lib/utils.ts:14` (`formatarData` em UTC), usado em Solicitações (`pediu em`, `decidida em`), Fechamentos anteriores e "Lançado"
- **Passos:** criar um pedido às 22:46 de 21/12 (horário local, UTC-4).
- **Obtido:** "pediu em 22/12/2026", "Fechado em 22/12/2026".
- **Esperado:** 21/12 (UTC só para datas de calendário).
- **Evidência:** `date` local × texto da tela.
- **Assinatura:** `apps/web/src/lib/utils.ts|carimbo-de-data|T6-fuso`

### INI-010 · baixa · erro · T7
- **Campo:** textos do fechamento do grupo — `apps/web/src/pages/grupo.tsx`
- **Obtido:** confirmação diz "As outras 1 ficam em aberto"; "Fechamentos anteriores" mostra "Dezembro De 2026" (classe `capitalize`).
- **Esperado:** "A outra conta fica..." e "Dezembro de 2026".
- **Assinatura:** `apps/web/src/pages/grupo.tsx|texto-do-fechamento|T7-texto`

### INI-011 · baixa · sugestao · T7
- **Campo:** Convidar (e-mail e WhatsApp) — `apps/web/src/pages/familia.tsx` (rodada 2 INI-010, sem mudança no código)
- **Obtido:** o erro continua sob o campo até o próximo envio.
- **Assinatura:** `apps/web/src/pages/familia.tsx|convite-erro|T7-erro-persiste`

### INI-012 · baixa · sugestao · T2
- **Campo:** Categoria e Pessoa da solicitação — `solicitacoes.service.ts` (rodada 2 INI-011, ainda ocorre)
- **Obtido:** id inexistente aceito no pedido (201).
- **Assinatura:** `apps/api/src/modules/spaces/solicitacoes.service.ts|categoria-pessoa|T2-id-alheio`

## Não testado
- Aceite do convite pela tela (só pela API); T5 (recarregar no meio) nesta rodada.
- "Só leitura" e remoção de pagamento declarado por quem está fora da casa: não exercitados pela tela.
- Tela do rolê (`role.tsx`, despesas): fora da lista do escopo.
- Impressão do fechamento.

## Dados de teste criados
- contas `qa-ini-r3-dono`, `-colab`, `-editor`, `-viewer`, `@exemplo.test` (o `-novo` ficou só como convite pendente); senha apagada
- casa do dono (`dcac7242-32ac-462f-9315-ac23d30ae826`, renomeada `qa-ini-r3 casa`) e uma casa `qa-ini-abc`
- grupo `qa-ini-r3 grupo` com rolês (inclusive o de 5000 caracteres, que estoura a tela) e despesas; fechamentos de 2026-12 (parcial) e 2027-01
- pessoa `qa-ini-r3 amigo zzz…`, lançamentos `qa-ini-r3 …`, fechamentos nº 1 a 6, solicitações, convites pendentes
- evidências: `INI-001-role-longo.jpg`, `INI-fechamento-nome.jpg`
