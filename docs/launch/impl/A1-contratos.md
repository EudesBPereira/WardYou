# A1 — Contratos da API (modelo de consentimento)

Estado: **implementado** na API (typecheck + testes). Tudo sem mudar o schema: os tipos novos
usam a coluna `Type` (int) das tabelas de consentimento. Erros de dominio saem como
`{ message, code }` com o status HTTP indicado.

Tipos de consentimento (nomes aceitos em `/api/v1/consents/:type/*`, em `GET /consents` e no campo `type`):

| id | nome | quem concede | onde fica |
|---|---|---|---|
| 1 | `LocationSharing` | o PROPRIO titular (adulto). Crianca: o responsavel, via parentalConsent/consent familiar | `user_consents` / `family_consents` |
| 5/6/... | `DeviceStatus`, `BatteryStatus`, ... | idem LocationSharing | idem |
| 8 | `SosReceive` | o proprio usuario (continua default-ON) | `user_consents` |
| **9** | **`HealthData`** (K3) | so o proprio idoso, no aparelho dele | `user_consents` |
| **10** | **`TermsAndPrivacy`** | o proprio usuario (cadastro) | `user_consents` (Version = versao do texto) |
| **11** | **`AgeDeclaration`** | cadastro (Version = ano de nascimento) | `user_consents`; NAO aparece em `GET /consents` |
| **12** | **`ParentalConsent`** | o responsavel que aprova a crianca | `family_consents` (Version = versao do texto) |

## K1 — Cadastro com aceite

`POST /api/v1/auth/register`

```json
{ "fullName": "...", "email": "...", "password": "...", "confirmPassword": "...", "phoneNumber": "...",
  "acceptedTermsVersion": "2026-12-06", "birthYear": 1990 }
```

- `acceptedTermsVersion` (string, 1-32 chars) **obrigatorio**. Ausente -> 400 `TERMS_ACCEPTANCE_REQUIRED`.
  Grava `user_consents` tipo `TermsAndPrivacy` (versao, IP, data/hora) + audit `ConsentGranted`.
- `birthYear?` (inteiro 1900..ano atual). Invalido -> 400 `INVALID_BIRTH_YEAR`. Grava `AgeDeclaration`
  (Version = o ano). Nao ha idade inventada: so o ano declarado.
- Resposta 201 igual a de hoje (AuthResponse) + campo opcional novo `isMinor?: boolean` (so quando
  `birthYear` veio; `true` = menor de 18 pela declaracao). O servidor tambem usa a declaracao na aprovacao (K2).
- Cadastro via Google (flag `EXPO_PUBLIC_GOOGLE_LOGIN_ENABLED`, padrao off) NAO passa por aqui.

## K2 — Aprovacao de crianca com consentimento parental

`POST /api/v1/families/:familyId/members/:memberId/approve`

```json
{ "role": "child", "parentalConsent": { "textVersion": "2026-12-06" } }
```

- `role?` continua opcional; se omitido vale o papel pretendido gravado no convite/pedido (K8).
- `parentalConsent?.textVersion` (1-32 chars) e **obrigatorio** quando o papel FINAL e `child`, ou quando o
  membro declarou ser menor de 18 no cadastro (qualquer papel). Senao -> 400 `PARENTAL_CONSENT_REQUIRED`.
- Efeito: grava `family_consents` tipo `ParentalConsent` (FamilyId, UserId = crianca, GrantedByUserId = quem
  aprovou, Version = textVersion, IP, data/hora) e **concede o `LocationSharing` familiar** da crianca
  (mesma versao). Audit `ConsentGranted` com `{ type: "ParentalConsent", textVersion }`.
- **Aprovar idoso nao concede mais nada** (era `auto-dependent-1`; removido — D6).
- Aprovar adulto nao concede localizacao: o adulto liga por conta propria (D4).

## K3 — Consentimento do idoso/adulto (endpoints existentes)

- `POST /api/v1/consents/LocationSharing/accept` e `/revoke` — o adulto/idoso liga/desliga a propria posicao.
  **Deixou de ser default-ON**: sem linha = nao compartilha. `GET /consents` nao mais devolve o
  `default:LocationSharing` sintetico (`SosReceive` continua default-ON).
- `POST /api/v1/consents/HealthData/accept` body `{ "version": "..." }` — dados de saude (remedios/adesao).
  `/revoke` desliga. Id do tipo: **9** (`HealthData`).
- Sem `HealthData` ativo do idoso, o cuidador recebe **403 `ELDER_CONSENT_REQUIRED`** em:
  `GET/PUT /elder/:elderUserId/medications` e `GET /elder/:elderUserId/adherence`. O idoso le/escreve o proprio
  (`/medications/my`, `/adherence/my`, `/medications/:id/taken`) sem restricao. Evento realtime/audit de
  "tomou o remedio" so e emitido ao cuidador se houver consentimento.
- Check-in diario ("estou bem") nao e dado de saude: continua sem gate.

## Regra de visibilidade da localizacao (D4) — vale para mapa, lista, aparelhos, zonas, realtime

Para ver o alvo `T` na familia `F`:
1. o proprio `T` sempre ve;
2. `T` ativo e papel **crianca**: vale consentimento de `T` (user) **OU** consentimento familiar do responsavel;
3. `T` ativo e papel **adulto** (admin/guardian/member/elder): vale **somente** o `LocationSharing` do proprio
   `T` (user-level, dentro da janela de horas). Consentimento familiar concedido por terceiro e ignorado.
   Revogou -> ninguem ve.

`POST /families/:id/members/:userId/consent` (conceder consentimento familiar): alvo adulto -> **403
`ADULT_OWN_CONSENT_REQUIRED`**. Tipos aceitos: LocationSharing, LiveLocation, DataAccess, Notifications,
DeviceStatus, BatteryStatus, PreciseLocation, SosReceive (os de sistema ficam de fora -> 400).

**Novo:** `POST /api/v1/families/:id/members/:userId/consent/:type/revoke` — admin revoga qualquer consentimento
familiar; guardian so os que ele concedeu. 200 `{ "revoked": <n> }`; nada ativo -> 404 `ConsentNotFound`.

## D11 — Crianca nao desliga a propria localizacao

`POST /api/v1/consents/LocationSharing/revoke` por quem tem papel crianca ativo em qualquer familia ->
**403 `CHILD_CANNOT_REVOKE`**. (Adulto/idoso revogam livremente; o responsavel e avisado como hoje.)

## K7 — Entrar numa viagem

`POST /api/v1/travels/invites/:code/accept` body ganha `consent: true` (**obrigatorio**).
Sem isso -> 400 `TRIP_CONSENT_REQUIRED`. Grava `consent_grants` (Subject = quem entra, GrantedTo = organizador,
TravelGroupId, SourceType 2 = viagem) com `consent_grant_scopes` pelo que o usuario marcou:
scope 2 = localizacao ao vivo, 6 = bateria, 8 = receber SOS (mesmos numeros do enum de consentimento).
Os campos `shareLiveLocation`, `shareBatteryStatus`, `receiveSosAlerts` continuam como hoje.
Criar a propria viagem (`POST /travels`) nao pede `consent`: o organizador ja esta agindo por conta propria.

## K8 — Convite com papel

- `GET /api/v1/families/:id/invites/current?role=child` e `POST /api/v1/families/:id/invites` body
  `{ "role": "child|elder|member|guardian" }` (opcional; so admin cria). Resposta ganha `role: string|null`.
- O papel vai **dentro do codigo**: convite com papel tem 11 caracteres e o 1o e o papel
  (`C` child, `E` elder, `M` member, `G` guardian); convite sem papel segue com 10. O link nao muda
  (`...?familyInvite=CODE`), entao o app so precisa repassar o codigo. O servidor decodifica; o campo `role`
  do body de `POST /families/join` so vale quando o convite NAO traz papel (e continua proibido pedir admin/guardian).
- O membro pendente guarda o papel pretendido (`family_members.Role` com `Status = pending`); a resposta de
  `POST /families/join` ja devolve `role`. A aprovacao (K2) confirma ou troca.

## Troca de papel de membro ATIVO

`PUT /families/:id/members/:memberId/role`: adulto ativo (admin/guardian/member/elder) -> `child`/`elder`/
`dependent` => **409 `ROLE_CHANGE_NEEDS_MEMBER_CONSENT`**. Entre papeis adultos (member<->guardian<->admin) e
de crianca/idoso para adulto continua permitido. Para tornar alguem idoso/crianca: convite novo com o papel
(K8) e aprovacao. Um fluxo "pedido de troca aceito pelo proprio membro" ficou fora (precisaria de tela no app).

## Codigos de erro novos (resumo)

`TERMS_ACCEPTANCE_REQUIRED` 400 · `INVALID_BIRTH_YEAR` 400 · `PARENTAL_CONSENT_REQUIRED` 400 ·
`TRIP_CONSENT_REQUIRED` 400 · `CHILD_CANNOT_REVOKE` 403 · `ELDER_CONSENT_REQUIRED` 403 ·
`ADULT_OWN_CONSENT_REQUIRED` 403 · `ROLE_CHANGE_NEEDS_MEMBER_CONSENT` 409 · `INVALID_CONSENT_TYPE` 400.
