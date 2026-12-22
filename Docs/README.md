# Documentação

Índice da documentação do projeto. Todo assunto relevante é documentado aqui, conforme o `README.md` da raiz.

| Documento                                                        | Assunto                                                                  |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------ |
| [arquitetura.md](arquitetura.md)                                 | Estrutura do monorepo, camadas da API e como as partes se conectam       |
| [modelo-de-dados.md](modelo-de-dados.md)                         | Entidades, a decisão da `Obligation` única e o que cada tabela resolve   |
| [lancamentos-e-orcamento.md](lancamentos-e-orcamento.md)         | As duas datas, recorrência e o orçamento do mês                          |
| [cartao-e-parcelamento.md](cartao-e-parcelamento.md)             | Fatura, importação em duas fases, classificação e parcelamento           |
| [importacao-csv.md](importacao-csv.md)                           | Layouts de CSV, leitura de OFX e a chave de deduplicação                 |
| [rateio-de-grupo.md](rateio-de-grupo.md)                         | Despesas do rolê, divisão em centavos e o fechamento com compensação     |
| [fechamento-por-participante.md](fechamento-por-participante.md) | Acerto de contas com uma pessoa, numeração e impressão                   |
| [categorias-contas-e-avisos.md](categorias-contas-e-avisos.md)   | Classificação, limite, saldo de conta, avisos derivados e busca          |
| [relatorios.md](relatorios.md)                                   | Os três modos, quais fichas entram e como o escopo é aplicado            |
| [autenticacao.md](autenticacao.md)                               | Sessão, os três guards e o modelo de permissão                           |
| [compartilhamento.md](compartilhamento.md)                       | Consentimento, convite por WhatsApp e o vínculo entre pessoa e conta     |
| [familia.md](familia.md)                                         | Espaço da família, papéis, privacidade, convites e solicitações          |
| [campos-e-paineis.md](campos-e-paineis.md)                       | Campo numérico, foco recortado e as cores da navegação                   |
| [deploy.md](deploy.md)                                           | Railway (API), Vercel (web), variáveis e o cookie entre domínios         |
| [app-instalavel.md](app-instalavel.md)                           | PWA: manifesto, ícones, service worker e o que fica fora do cache        |
| [seo.md](seo.md)                                                 | Superfície pública, pré-renderização e o que o host precisa fazer        |
| [lgpd.md](lgpd.md)                                               | Inventário de dados pessoais, base legal, retenção e direitos do titular |
| [legal/](legal/)                                                 | Termos de Uso e Política de Privacidade, versionados                     |

Os documentos são escritos conforme as fases avançam — cada fase entrega o seu.
