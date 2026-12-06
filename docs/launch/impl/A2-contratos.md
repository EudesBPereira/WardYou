# A2 — Contratos da API (ciclo de vida: exclusao, retencao, SOS, protecao)

Estado: **implementado** na API (typecheck + testes puros). Nenhuma mudanca de schema. Erros de dominio saem
como `{ message, code }` (mesmo formato do A1). **Importante para o app:** erros de senha usam **403**, nunca
401 — o cliente trata 401 como "token vencido" e desloga.

## K4 — Exclusao de conta

### Conta propria
`DELETE /api/v1/privacy/account` — auth: Bearer. Body (JSON, opcional): `{ "password"?: string }`. **204** sem corpo.

- Conta com senha: `password` obrigatoria. Ausente -> **400 `PASSWORD_REQUIRED`**; errada -> **403 `INVALID_PASSWORD`**
  (10 erros/15 min por conta, depois 429 `TooManyRequests`).
- Conta so-Google (criada pelo login Google e que nunca definiu senha): aceita sem `password`.
- Familia em que a pessoa e a UNICA administradora, com outros membros ativos:
  1. ha outro admin -> segue;
  2. senao o responsavel (`guardian`) mais antigo vira admin automaticamente; senao o adulto (`member`) mais antigo;
  3. senao, se so restam `child` -> **409 `CHILDREN_WITHOUT_GUARDIAN`** (nada e apagado). O app deve orientar:
     "exclua primeiro as contas das criancas (ou convide outro responsavel)";
  4. senao (so restam idoso/dependente) a familia e encerrada (os membros recebem push `family-dissolved`).
  Familia sem outros membros ativos e apagada.
- Efeito, numa transacao: tokens de refresh revogados/apagados, PushTokens dos aparelhos apagados (aparelhos apagados),
  localizacoes, consentimentos, zonas, remedios, tarefas, uso de apps, politicas parentais, pedidos de tempo extra,
  comandos remotos, viagens que a pessoa criou e participacoes em viagens, convites que ela criou — apagados.
  `users` e anonimizado (`FullName = "Conta excluida"`, e-mail `deleted-<id>@deleted.wardyou.invalid`, telefone/foto nulos,
  hash de senha invalido, `IsActive = false`). SOS permanece (sem coordenadas); `audit_logs` do usuario ficam sem metadado
  pessoal (so `ip`, `port`, `sosId` sobrevivem, para o registro de acesso do Marco Civil).
- Depois do commit: sockets do usuario sao derrubados e o access token deixa de valer na hora (401 em qualquer rota).
  O app deve **limpar a sessao localmente e voltar para o login** ao receber o 204.
- Os responsaveis da familia (se a conta era de crianca) recebem push `member-account-deleted`.

### Conta de crianca (pelo responsavel)
`DELETE /api/v1/privacy/account/:childUserId` — **204**. Sem senha extra (o responsavel ja esta autenticado; o app
deve pedir confirmacao/biometria como nas outras acoes sensiveis).

- So admin/guardian ATIVO. A conta alvo precisa ter papel `child` ativo em familia do chamador e **todas** as familias
  dela precisam ser geridas pelo chamador. Erros: 403 `Forbidden` (nao e responsavel dela), **409 `NOT_A_CHILD_ACCOUNT`**
  (a conta e adulta/idosa em alguma familia), **409 `CHILD_IN_OTHER_FAMILIES`** (a crianca tambem esta numa familia que o
  chamador nao gere), 400 se `:childUserId` nao e uuid, 404 `UserNotFound`.
- Mesmo efeito da exclusao propria. Outros responsaveis recebem push `member-account-deleted`.

### Legado
`POST /api/v1/privacy/delete-account-request` continua existindo so por compatibilidade (apenas registra auditoria; **nao
exclui**). O app deve migrar para o `DELETE` acima.

## K5 — SOS reconhecido ("Estou indo")

`PUT /api/v1/sos/:sosId/acknowledge` (existente; sem body). Efeitos novos:
- push a quem acionou, `highPriority`: `data = { type: "sos_acknowledged", sosId, byUserId, byName }`
  (antes era `type: "sos"` + `status`; **o handler de push do app precisa tratar `sos_acknowledged`**).
- realtime `SosUpdated` agora vem `{ id, status: "acknowledged", byUserId, byName }` para quem acionou e para a sala da familia.
- 2o reconhecimento continua no-op (o primeiro leva o credito); SOS encerrado/expirado nao e ressuscitado.

### Payload do SOS recebido (item 4)
- push `type: "sos"` data (todos strings): `sosId, familyId, triggeredAt (ISO), triggeredByUserId, triggeredByName,
  latitude?, longitude?, batteryLevel?` — `latitude/longitude` so existem se quem acionou mandou `sendLocation: true`.
  O **telefone NAO vai no push** (minimizacao); vem nos canais autenticados abaixo.
- realtime `SosTriggered`: `{ id, userId, triggeredByUserId, triggeredByName, triggeredByPhone, latitude, longitude, triggeredAt, batteryLevel }`.
- `GET /api/v1/sos/incoming` (por item): `id, status, triggeredAt, latitude, longitude, triggeredByUserId, triggeredByName,
  triggeredByPhone, batteryLevel, acknowledgedAt, acknowledgedByUserId, acknowledgedByName`. Campos novos podem ser `null`.
- `POST /api/v1/sos` aceita `batteryLevel?: int 0..100` (opcional). Sem ele o servidor usa a bateria do ultimo ponto do aparelho
  (ate 30 min) ou, na falta, a do cadastro de presenca.

## K6 — Status de protecao no POST de presenca

`POST /api/v1/locations` ganha o campo opcional:

```json
{ "...": "...", "protection": { "a11y": "running|granted_not_running|not_granted|unknown", "deviceAdmin": true, "usageAccess": true } }
```

- `a11y: "unknown"` = "sem noticia" (nao mexe no estado anterior, nao alerta).
- O servidor guarda o ultimo estado por aparelho (`deviceId` do mesmo POST; sem ele, por usuario) e, **na transicao**
  `running -> (not_granted | granted_not_running)` ou `deviceAdmin true -> false`, avisa os responsaveis ativos da crianca:
  push `type: "protection-off"`, `data = { type, childUserId, reason }` com `reason` em
  `accessibility | accessibility_stopped | device_admin | logout`, mais realtime `ChildProtectionChanged`.
  Uma vez por transicao (nao repete enquanto continua desligado; piso de 30 min contra oscilacao).
- Primeiro relato da vida do aparelho nunca alerta (nao ha "antes"). Perda de `usageAccess` e guardada mas nao alerta.
- Contas que nao sao crianca nao geram alerta (nao ha responsavel).
- Payload invalido em `protection` -> 400 (o resto do POST nao e processado).

### Silencio do aparelho da crianca
Varredura a cada 15 min no scheduler: crianca ativa cujo ultimo sinal (`family_members.LastSeenAt`) esta entre 6 h e 7 dias
atras recebe UM aviso aos responsaveis por silencio: push `type: "child-silent"`, `data = { type, childUserId, lastSeenAt }`
(normal priority). Nao alerta entre 22:00 e 07:00 (horario `ELDER_TZ`); o aviso sai na primeira varredura depois das 07:00.
Rearma quando a crianca volta a reportar.

### Logout de conta crianca
`POST /api/v1/auth/logout` (existente): se quem saiu e crianca ativa, os responsaveis recebem push
`type: "protection-off"`, `reason: "logout"`: "{nome} saiu da conta neste aparelho; a protecao foi desligada."

## Pedidos do B3 (SOS no app + exclusao)

- `GET /api/v1/sos/active` agora devolve alertas **Active e Acknowledged** do proprio usuario (so encerrado/expirado sai), cada um com:
  `acknowledged: boolean`, `acknowledgedAt: string|null`, `acknowledgedByUserId: string|null`, `acknowledgedByName: string|null`,
  `recipientCount: number` (alem de `id, status, triggeredAt, latitude, longitude`). O dono continua vendo o alerta e o botao de
  encerrar apos o "estou indo". A varredura de TTL so toca SOS `Active` sem `AcknowledgedAt`: reconhecido nunca expira sozinho.
- `recipientCount` (pessoas avisadas: familia que recebe SOS + companheiros de viagem, sem contar o proprio) vem tambem na
  resposta 201 de `POST /api/v1/sos` e na do disparo deduplicado. Fica na auditoria (`SosTriggered.recipientCount`), nao em coluna.
- `GET /api/v1/profile/me` ganha `hasPassword: boolean` — `false` so para conta criada pelo Google e que nunca definiu senha
  (mesma regra que `DELETE /privacy/account` usa para dispensar a senha). Conta Google antiga cujo registro de cadastro ja foi
  expurgado da auditoria (>12 meses) e lida como `hasPassword: true`; o caminho dela e "esqueci a senha" para definir uma
  (a retencao preserva so a marca `loginMethod` do cadastro justamente para evitar isso).

## Registro de acesso (Marco Civil art. 15)

Login, cadastro, login Google, refresh (no maximo 1 registro/h por usuario) e logout gravam em `audit_logs.MetadataJson`:
`{ ip, port, forwardedFor }`. `ip` e o IP do cliente resolvido com `trustProxy` por NUMERO DE SALTOS (env `TRUST_PROXY_HOPS`,
padrao **1** = o ingress do Container Apps; 2 se entrar Front Door/WAF; 0 desliga). Implementado como funcao
(`lib/clientAccess.ts: trustProxyHops`) porque o Fastify >= 5.12 (apos o `npm audit fix`) trata `trustProxy: <numero>` como "nao confia em ninguem". **`port` e `null` na maioria dos casos**: atras de proxy L7 a porta de origem do cliente nao
chega ao backend (so existe se o proxy a anexar no `X-Forwarded-For` como `ip:porta`). Ver docs/launch/impl/A2.md (riscos).
A acao nova `UserTokenRefreshed` (51) nao aparece em `/audit/my-data-access` nem `/audit/actions` (so na exportacao).

## Retencao

Diaria (e 1x apos o boot, com piso de 23 h): `location_events` > 30 dias (SOS: 12 meses), `refresh_tokens` expirados/revogados
> 30 dias, `audit_logs` > 12 meses, `app_usage_summaries` > 90 dias, `extra_time_requests` > 12 meses. Cada rodada loga
`[retention] { ... }` com as contagens.

## Exportacao (`POST /api/v1/privacy/export`)

Mesmo endpoint; resposta cresce (campos novos, os antigos permanecem): `medications`, `adherence`, `tasks`, `taskCompletions`,
`appUsage`, `installedApps`/`appRules`, `parentalPolicy`, `zones`, `zoneMemberships`, `trips`, `userConsents`, `familyConsents`,
`consentGrants`, `auditActions`, `accessedByOthers`, `recentLocations` (sem teto de 200: tudo o que a retencao de 30 dias guarda).

## Push types (resumo)

`sos` (recebido) · `sos_acknowledged` (novo) · `protection-off` (+`reason`) · `child-silent` (novo) ·
`member-account-deleted` (novo; `{ memberName, familyId }`) · `family-dissolved` (novo; `{ familyId }`) ·
`member-role-changed` (novo; `{ familyId, role: "admin" }`).

## Codigos de erro novos

`PASSWORD_REQUIRED` 400 · `INVALID_PASSWORD` 403 · `CHILDREN_WITHOUT_GUARDIAN` 409 · `NOT_A_CHILD_ACCOUNT` 409 ·
`CHILD_IN_OTHER_FAMILIES` 409 · `INVALID_PROTECTION_STATUS` 400.
