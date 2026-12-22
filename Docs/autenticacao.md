# Autenticação e permissões

## Sessão

JWT assinado, entregue em cookie **`controle_sessao`**: `httpOnly`, `sameSite=lax`,
`secure` em produção, validade de 7 dias (`JWT_EXPIRACAO_SEGUNDOS`).

O token vai em cookie e não em `localStorage` porque script injetado na página não lê
cookie `httpOnly` — é o que faz um XSS deixar de virar roubo de sessão. `sameSite=lax`
cobre o CSRF nas requisições que mudam estado.

O payload carrega só `sub` e `papel`. **O papel é relido do banco a cada requisição**, e o
do token serve apenas como pista. Confiar no token faria rebaixar ou desativar alguém só
ter efeito quando o token expirasse — até lá, a pessoa continuaria entrando como admin.

## Senhas

`bcrypt` com custo 12, atrás de `src/lib/hash.ts`.

Duas armadilhas tratadas ali:

- **Truncamento em 72 bytes.** O bcrypt ignora o que passa disso, em silêncio. O wrapper
  rejeita em vez de truncar, e conta **bytes**, não caracteres — acentuada ocupa 2 em UTF-8.
  O limite e a contagem vêm de `@controle/shared`, os mesmos do formulário.
- **Tempo de resposta.** `verifyPassword` compara contra um hash descartável quando não há
  usuário. Responder em 1ms para conta inexistente e 250ms para senha errada entregaria a
  lista de quem tem conta sem o atacante precisar acertar senha nenhuma.

Login devolve a mesma mensagem para senha errada, conta inexistente e conta inativa.

### Exigência de senha forte

`senhaSchema`, em `packages/shared/src/schemas/senha.ts`, cobra seis coisas: dez caracteres,
minúscula, maiúscula, número, símbolo e não estar na lista de senhas óbvias.

Três decisões que valem o registro:

- **`superRefine`, e não uma cadeia de `refine`.** A validação devolve **todas** as
  pendências de uma vez. Uma por vez transformaria a criação de senha em tentativa e erro,
  e o resultado prático seria a pessoa parando no mínimo que passa.
- **A lista de óbvias compara por igualdade, não por `includes`.** `RelatorioDeSenhas!7` é
  uma boa senha e seria reprovada por um `includes`. O que a lista precisa pegar é a senha
  que **é** a palavra, com ou sem os dígitos de sempre no fim — `Senha@123` cumpre as quatro
  classes e ainda assim é a primeira tentativa de qualquer dicionário. Por isso a comparação
  também considera a raiz, sem os dígitos finais, e reprova o caractere único repetido.
- **O login não valida força**, só `min(1)`. Aplicar a régua ali impediria de entrar quem
  cadastrou antes de a regra existir, e ainda revelaria a política para quem só está
  tentando adivinhar. Senha antiga continua entrando; a exigência vale para senha nova.

A régua é a mesma no formulário (`CampoDeSenha` mostra a lista enquanto a pessoa digita), na
API e no seed — inclusive na senha que o seed gera sozinho, que sem cuidado sairia às vezes
sem maiúscula e criaria um admin com uma senha que o próprio sistema recusaria.

## Os três guards

Em `src/plugins/auth.ts`, compostos por rota.

### `requireAuth`

Valida o cookie, relê o usuário e recusa conta inativa ou anonimizada. Preenche
`request.usuario`.

### `requireAdmin`

`requireAuth` + papel `ADMIN`. Aplicado como hook de escopo em `/usuarios`, para que rota
nova nasça protegida em vez de depender de alguém repetir o `preHandler`.

### `requireReportAccess`

Libera o relatório de outra pessoa quando:

1. o solicitante é o próprio dono, **ou**
2. o solicitante é `ADMIN`, **ou**
3. existe `ReportGrant` ativo — não revogado, não expirado — cujo escopo cobre o pedido.

Resolve o **escopo efetivo** e o grava em `request.escopoDeRelatorio`. A consulta do
relatório tem de usar esse valor, e não o que veio na query: filtrar depois de buscar
significaria trazer do banco linhas que a pessoa não pode ver, e basta um `select`
esquecido para elas vazarem na resposta.

Um grant `PAYABLE` recusa pedido `RECEIVABLE` e recusa também o pedido sem parâmetro, que
por padrão vale `BOTH` — omitir o escopo não pode ser um caminho para ver mais.

## Limite de tentativas

`plugins/limite-de-tentativas.ts`, com o `@fastify/rate-limit`. Uma resposta 429 (`MUITAS_TENTATIVAS`) diz quantos minutos esperar, e nada mais.

| Limite         | Chave           | Padrão         |
| -------------- | --------------- | -------------- |
| Login          | e-mail digitado | 10 em 15 min   |
| Login          | IP              | 30 em 15 min   |
| Cadastro       | IP              | 10 por hora    |
| Troca de senha | conta           | 10 em 15 min   |
| Qualquer rota  | IP              | 600 por minuto |

- **Por e-mail:** protege uma conta mesmo quando as tentativas vêm de muitos IPs. O custo é que alguém pode travar o login de outra pessoa por 15 minutos. Por isso a janela é curta, e não um bloqueio permanente.
- **Bloqueio vale também para a senha certa:** enquanto a janela não acaba, nem ela passa. Se passasse, um 200 no meio dos 429 diria ao atacante que ele acertou.
- **Corpo inválido não gasta tentativa:** os limites do login rodam no `preHandler`, depois da validação.
- **Contador na memória do processo:** com uma réplica (o caso do Railway hoje) a conta é exata. Com várias, cada uma conta a sua parte e o limite efetivo se multiplica; aí vale um store em Redis.

Os limites do login não usam o `app.rateLimit()` do plugin. Ele marca a requisição como já conferida, e como o limite geral roda antes, o do login era pulado em silêncio. As barreiras usam `createRateLimit`, que só conta.

Nos testes, `buildApp()` sobe sem trava (`LIMITES_SEM_TRAVA`), porque a suíte faz centenas de logins do mesmo `127.0.0.1`. O teste do limitador passa limites baixos.

## Erros

`src/lib/erros.ts` define os erros de domínio com status embutido; `plugins/error-handler.ts`
é o único ponto que traduz erro em resposta. Isso sustenta uma garantia de privacidade:
nenhuma mensagem carrega dado pessoal para fora. Violação de unique do Prisma vira
"Registro já existe" em vez da mensagem original, que cita coluna e valor e permitiria
descobrir se um e-mail tem conta só tentando cadastrá-lo.

## Rotas

| Rota                                                       | Guard          | O que faz                                                                             |
| ---------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------- |
| `POST /auth/login`                                         | —              | Autentica e emite o cookie                                                            |
| `POST /auth/cadastro`                                      | —              | Cria conta sem e-mail confirmado, `Person` espelho e aceite; manda o link. Sem cookie |
| `POST /auth/confirmar-email`                               | —              | Consome o link de confirmação e emite o cookie                                        |
| `POST /auth/reenviar-confirmacao`                          | —              | Manda link novo a conta não confirmada. Sempre `{ ok: true }`                         |
| `POST /auth/esqueci-senha`                                 | —              | Manda o link de redefinição. Sempre `{ ok: true }`                                    |
| `POST /auth/redefinir-senha`                               | —              | Consome o link, troca a senha e confirma o e-mail                                     |
| `POST /auth/logout`                                        | —              | Limpa o cookie com as mesmas opções com que foi criado                                |
| `GET /auth/eu`                                             | `requireAuth`  | Sessão atual, incluindo `precisaTrocarSenha` e `precisaAceitarTermos`                 |
| `POST /auth/aceitar-termos`                                | `requireAuth`  | Registra o aceite da versão vigente                                                   |
| `POST /auth/trocar-senha`                                  | `requireAuth`  | Exige a senha atual e recusa nova igual à anterior                                    |
| `GET /usuarios` · `POST /usuarios` · `PATCH /usuarios/:id` | `requireAdmin` | Administração de contas                                                               |
| `GET /eu/dados`                                            | `requireAuth`  | Exportação LGPD, como arquivo                                                         |
| `DELETE /eu`                                               | `requireAuth`  | Anonimização da conta — ver [lgpd.md](lgpd.md)                                        |

## Confirmação de e-mail e redefinição de senha

`modules/auth/emails-da-conta.ts` emite os links; `lib/envio-de-email.ts` manda pelo Resend.

- **Só o cadastro aberto nasce sem confirmação.** `User.emailVerifiedAt` tem `now()` como padrão, e só `/auth/cadastro` grava `null`. O seed, a conta criada pelo admin e a criada por convite chegam por um caminho em que alguém já respondeu pelo endereço. A migration marcou as contas existentes como confirmadas.
- **Login de conta não confirmada:** 403 `EMAIL_NAO_CONFIRMADO`, só depois de a senha conferir. Antes disso, a diferença revelaria quais endereços têm cadastro pendente.
- **Tokens** (`EmailToken`): 32 bytes aleatórios, só o sha256 no banco. Confirmação vale 24 h, redefinição 1 h. Um link novo invalida os anteriores do mesmo tipo, e o consumo é um `updateMany ... where usedAt: null`, que impede dois cliques de usarem o mesmo link.
- **Respostas neutras:** reenviar e esqueci-senha devolvem `{ ok: true }` para qualquer endereço, e o envio não segura a resposta, para o tempo também não denunciar quem tem conta. Falha do Resend vai para o log; a pessoa pede de novo.
- **Limite:** pedidos de link têm 5 por endereço e 20 por IP, por hora (`limitarPedidoDeLink`).
- **Sem `RESEND_API_KEY`:** fora de produção o e-mail vai para `caixaDeSaida` (os testes leem o link de lá) e o link para o log. Em produção a falta é registrada como erro a cada envio. A suíte nunca usa a chave, mesmo que ela esteja no `.env`.
- Redefinir a senha não derruba sessões abertas: o JWT não tem lista de revogação e expira sozinho em 7 dias.

## Senha confirmada na criação

Toda tela que cria senha — cadastro, convite, troca de senha e o cadastro feito pelo
administrador — usa `ParDeSenhas`, que pede a senha duas vezes. A tela de login não: ali a
senha já existe e errar custa uma nova tentativa.

O motivo é o momento em que o erro aparece. Uma senha nova é digitada às cegas e usada só no
acesso seguinte; um caractere trocado só se manifesta lá, quando já não há como saber o que
foi digitado. No cadastro por convite não existe nem recuperação de senha para consertar.

**A confirmação não é enviada ao servidor** e não tem `name`. Ela existe para a pessoa
conferir; mandá-la junto daria ao backend dois campos para comparar sem necessidade.

O bloqueio usa `setCustomValidity` no campo de confirmação, e não uma checagem no `onSubmit`
de cada tela. Assim o próprio navegador recusa o envio em qualquer formulário que use o
componente — uma verificação por tela é uma tela que um dia esquece de fazê-la.

Isso exigiu `forwardRef` no `Input`, que antes não repassava referência.

## Sair volta para a página inicial

E não para `/entrar`. Quem saiu terminou o que vinha fazer; o formulário de login logo em
seguida parece sessão expirada e convida a entrar de novo. Vale também depois de excluir a
conta, onde oferecer o login seria a porta de uma casa que acabou de ser fechada.
