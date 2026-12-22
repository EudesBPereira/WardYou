# 08 - Escala para milhões, picos, ataques e camadas de segurança

Avaliação de 2026-12-21, feita lendo o código da API (`apps/api`) e medindo no QA.

**Veredito.** Para o teste fechado e para dezenas de milhares de usuários, a base aguenta: regras de
negócio corretas, consentimento verificado no servidor, autenticação sólida, SOS idempotente. **Para
milhões, não.** A API foi desenhada como um processo único, com estado na memória (réplica fixa em 1).
Os dados de posição moram numa tabela que só cresce, e o agendador relê tabelas inteiras a cada minuto.
Nada disso é reescrita: são cinco mudanças de infraestrutura, e a ordem delas está no fim.

Já corrigido em 2026-12-21, cada correção com teste e e2e no QA:

| Correção | Commit |
| --- | --- |
| A última posição (mapa, aparelhos, trajeto) lia o histórico inteiro e filtrava no Node | `715b242` |
| Cadastro limitado por rede de origem, não por um teto global de 600/h | `7689e72` |
| Consentimento do mapa decidido em lote; lista de trajetos sem escrita por leitura | `a72f3cb` |
| Telas consultam o servidor só de reserva enquanto o tempo real está conectado | `2c2478a` |

## 1. Carga esperada com 1 milhão de usuários (estimativa)

Premissas, a conferir com dados reais do teste fechado: 1 milhão de aparelhos ativos. Em média, cada um
envia a posição a cada 12 min. 5% estão com o app aberto ao mesmo tempo, e 1% está em trajeto.

| Origem | Conta | Pedidos/s |
| --- | --- | --- |
| Posição de fundo | 1.000.000 ÷ 720 s | ~1.400 |
| Telas abertas (mapa 20 s, SOS 20 s, SOS recebidos 30 s) | 50.000 × 0,13 | ~6.700 |
| Trajetos em movimento (lote a cada 30 s) | 10.000 ÷ 30 s | ~330 |
| **Regime normal** | | **~8.500** |
| Pico (manhã de escola, evento de massa, chuva forte com muitos SOS) | 5 a 10× | 40.000 a 85.000 |

Volume de dados: ~120 milhões de linhas de posição por dia. Com retenção de 30 dias, a tabela teria
~3,6 bilhões de linhas.

**O maior custo é a consulta periódica (polling) das telas, não o GPS.** Desde `2c2478a`, com o tempo
real conectado, o mapa consulta a cada 120 s e o SOS a cada 60 s. As telas abertas caem de ~6.700 para
~2.100 pedidos/s (50.000 × (1/120 + 1/60 + 1/60)), e o regime normal fica em **~3.800 pedidos/s**.

## Medido no QA (teste de carga, 2026-12-21)

40 usuários em 10 famílias, mistura de mapa, SOS ativo, SOS recebidos e envio de posição.

| Medida | Resultado |
| --- | --- |
| Vazão de uma réplica do QA (0,25 vCPU) | **~25 pedidos/s**, com 10 ou 160 conexões; acima disso só cresce a espera (p50 de 0,4 s para 6,6 s) |
| Quem satura | A CPU da API: 0,254 de 0,25 núcleo. O banco fica em 10% de CPU e 14 conexões |
| CPU por pedido | ~9 ms de núcleo no Azure; 5 ms numa máquina de desenvolvimento |
| Login | ~75 ms de núcleo cada (hash de senha com 100 mil iterações): 40 logins juntos levaram 7 a 12 s |
| Consultas ao banco por pedido | Mapa 7, posição 7, membros 6, perfil 5, SOS recebidos 4, trajetos 4, SOS ativo 2 |
| Prisma sem o motor Rust (adaptador `pg`) | **Pior**: 7,9 ms por pedido contra 5,0 ms e metade da vazão. Descartado |

O que isso significa:
- **Uma réplica não passa de ~100 pedidos/s por vCPU**, e o Node usa um núcleo só. Para ~3.800
  pedidos/s são **~40 vCPU, ou seja, ~40 réplicas de 1 vCPU**. Escalar na horizontal (item 2 abaixo) é
  obrigatório, não opcional. Reduzir consultas por pedido baixa esse número.
- **O login é o pedido mais caro.** Nunca invalidar todas as sessões de uma vez (trocar o segredo JWT
  sem o esquema de dois segredos): todos os usuários fariam login ao mesmo tempo. A renovação de sessão
  usa SHA-256 e é barata.
- **Produção:** o QA usa 0,25 vCPU. O `05` prevê 0,5 vCPU; medir de novo com o tamanho final.

Roteiro para repetir: script de carga com etapas de concorrência (scratchpad da sessão; vale guardá-lo em
`apps/api/scripts/` quando a produção existir) e métricas `UsageNanoCores` do Container App e
`cpu_percent` do PostgreSQL no mesmo intervalo.

## 2. O que impede escalar hoje

Ordem: do que quebra primeiro ao que quebra depois.

| # | Problema | Onde | O que acontece com escala | Correção |
| --- | --- | --- | --- | --- |
| 1 | **Teto GLOBAL de 600 cadastros por hora** (corrigido em parte, `7689e72`) | `routes/auth.ts` | Era: no dia de um anúncio, o cadastro 601 da hora era recusado, e 600 cadastros falsos de um endereço bloqueavam todos os reais. Agora são 60/h por rede (IPv4 ou /64), com teto global de 20.000. | Falta a borda: WAF e Play Integrity, contra muitos endereços ao mesmo tempo. |
| 2 | **Processo único, estado na memória** | `realtime.ts`, `lib/rateLimit.ts`, `lib/revokedUsers.ts`, `scheduler.ts`, `passwordReset.ts`, cutucadas do trajeto | Não dá para ter 2 réplicas. Com duas, o tempo real perde eventos, o agendador manda push em dobro e os limites de tentativa dobram. Uma réplica de 0,5 vCPU atende algumas centenas de pedidos/s. | Redis gerenciado para limites, revogação e códigos. Socket.IO com adaptador Redis, ou o Azure Web PubSub for Socket.IO, que segura milhões de conexões. Agendador fora da API (item 4). |
| 3 | **Posições numa tabela única que só cresce** | `location_events` | Cada gravação de posição faz cerca de 6 consultas (aparelho, evento, SOS sem posição, membros, último sinal, cercas). O mapa lê a última posição de cada membro. Com bilhões de linhas, o índice e o expurgo diário viram o gargalo. | (a) **Feito hoje:** a última posição sai do banco com `DISTINCT ON`. O `distinct` do Prisma lia tudo e filtrava no Node (3 posições pedidas, 1.943 linhas lidas). (b) Tabela `last_locations`, uma linha por pessoa, atualizada a cada posição, para o mapa ler uma linha por membro. (c) `location_events` particionada por dia: o expurgo apaga a partição inteira, sem DELETE. (d) Índice `(UserId, CapturedAt DESC)`. (e) "Último sinal" e cercas saem do caminho do pedido, por fila. |
| 4 | **Agendador relê tudo a cada minuto** | `scheduler.ts` | A cada 60 s, lê todos os remédios ativos e percorre cada idoso com consultas em série. Com 100 mil idosos, uma volta passa de 1 min. Também usa um fuso único (`ELDER_TZ`). | Guardar a próxima dose (`next_due_at`) e buscar só as vencidas, em lotes (`FOR UPDATE SKIP LOCKED`). Rodar num worker separado (Container Apps Job). Fuso por família. |
| 5 | **Push enviado um a um, dentro do pedido** | `lib/fcm.ts`, `pushRouter.ts` | Um SOS para 6 pessoas são 6 chamadas ao Google, sem fila nem nova tentativa organizada. Num pico, lembretes e SOS disputam a mesma saída. | Fila (Azure Service Bus) com duas faixas: **SOS primeiro**, o resto depois. Envio com concorrência controlada e respeito ao 429 do FCM. |
| 6 | **Banco pequeno, sem pool de conexões** | QA: PostgreSQL B1ms | O B1ms aceita ~50 conexões. Cada réplica abre o pool do Prisma. | General Purpose com PgBouncer (já embutido no Flexible Server). Uma réplica de leitura para mapa e histórico. Alta disponibilidade entre zonas. |
| 7 | **Sem observabilidade** | nenhuma | Um pico ou um ataque só aparece quando o usuário reclama. O QA ficou 54 dias fora do ar sem ninguém saber. | Application Insights, teste sintético a cada minuto e alertas (seção 6.4 do `05-backend-seguranca.md`). |

## 3. Picos: o SOS não pode cair junto

Num pico, o que pode atrasar é o mapa. O que não pode atrasar é o SOS.

- **Rota separada para o SOS.** O SOS já é idempotente: o servidor junta duplicados, e desde hoje o app
  insiste por 30 min sem rede. Falta prioridade: réplicas reservadas ou uma faixa própria, e push na
  fila prioritária.
- **Corte de carga.** Sob pressão, a API responde 503 com `Retry-After` às consultas periódicas, nunca
  ao SOS. O app já trata 5xx com nova tentativa.
- **Autoescala** por pedidos simultâneos, com `min-replicas 2` em zonas diferentes. Hoje é 0 (o
  primeiro pedido espera o container subir).
- **Teste de carga** (k6) antes de abrir ao público: login, posição, mapa e SOS. Teste de falha: matar
  uma réplica e medir a volta.

## 4. Ataques e camadas de segurança

### O que já existe

| Camada | Situação |
| --- | --- |
| Senhas | PBKDF2-SHA512 com 100 mil iterações |
| Sessão | Token de acesso de 15 min, refresh rotativo com hash SHA-256, revogação imediata na exclusão de conta |
| Socket | Token conferido na conexão; o socket cai quando o token vence |
| Entrada | Validação com zod em todas as rotas; erro do cliente vira 400, não 500 |
| Autorização | Consentimento de localização conferido no servidor; um adulto não decide por outro |
| Força bruta | Limites por identidade em login, senha, convite, SOS nativo e cercas |
| Cabeçalhos | HSTS, `nosniff`, `X-Frame-Options`, `no-referrer`, `no-store` na autenticação |
| Rastro | Auditoria das ações sensíveis; logs sem token na URL |
| LGPD | Retenção (posições 30 dias, auditoria 12 meses, uso 90 dias), exportação e exclusão de conta |
| Dependências | `fastify` 5.12.8 e `fast-jwt` 6.3.7, já fora das faixas com CVE apontadas no `05` |

### O que falta, por camada (de fora para dentro)

1. **Borda.** Azure Front Door Premium com WAF: regras gerenciadas OWASP, proteção contra bots e
   limite por IP. A proteção básica de DDoS (camadas 3 e 4) já vem com o Azure. Contra inundação de
   HTTP (camada 7), quem protege é o WAF. É a correção do problema 1.
2. **Prova de que é o nosso app.** Play Integrity API no cadastro, no login e na emissão dos tokens do
   antifurto e das cercas. Assim, um script fora do app não cria contas em massa nem simula aparelhos.
3. **Rede.** Banco sem IP público, só pela rede privada (VNet). No QA ele está aberto a qualquer
   serviço do Azure. Segredos no Key Vault, com identidade gerenciada.
4. **Chaves.** Dois segredos JWT ao mesmo tempo, para trocar a chave sem deslogar ninguém. Ou passar a
   assinar com chave assimétrica (ES256) guardada no Key Vault.
5. **Limites em toda a API**, não só no login: um teto por usuário em cada rota, guardado no Redis
   (hoje fica na memória do processo).
6. **Cadeia de software.** No CI: `npm audit`, CodeQL e varredura de segredos. Atualizar o zod para a
   versão 4, que corrige um DoS por coleções grandes (hoje mitigado pelo limite de 1 MB por pedido).
7. **Testes ofensivos.** Varredura OWASP ZAP no ambiente de homologação e um pentest externo antes do
   público aberto. O app cuida de crianças e mostra a posição delas, então esse é o alvo mais
   atraente.
8. **Resposta a incidente.** Plano escrito, contato do encarregado (DPO) e o prazo de aviso à ANPD.
   Exercício de restauração do backup.

## 5. Ordem recomendada

| Fase | Quando | O que entra | Aguenta |
| --- | --- | --- | --- |
| 0 | Antes do teste fechado | Já está pronto. O teste fechado da Play tem poucas centenas de pessoas. | Milhares |
| 1 | Antes do público aberto | Produção conforme o `05` (rede privada, Key Vault, `min-replicas 2`, observabilidade), Front Door + WAF, Play Integrity, limite de cadastro por IP, Redis com adaptador do Socket.IO, polling reduzido a reserva | ~100 mil |
| 2 | Ao passar de ~100 mil | Tabela `last_locations`, partição diária de `location_events`, agendador em worker com `next_due_at`, fila de push com faixa de SOS, PgBouncer e réplica de leitura | ~1 milhão |
| 3 | Rumo a vários milhões | Ingestão de posição por fila (Event Hubs), Web PubSub gerenciado, banco dividido por família (clusters elásticos do PostgreSQL Flexible Server, com Citus), várias regiões | Vários milhões |

As fases 1 e 2 cabem no desenho atual (Fastify + PostgreSQL). A fase 3 é a única que muda a forma do
sistema, e só vale com números reais de uso.

## Decisões do fundador

- Aceitar o custo da borda (Front Door Premium com WAF, da ordem de algumas centenas de dólares por
  mês) antes do público aberto.
- Confirmar as premissas do item 1 com os dados do teste fechado: posições por aparelho por hora e
  fração de apps abertos.
