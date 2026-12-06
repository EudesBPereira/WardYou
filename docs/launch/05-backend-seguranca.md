# 05 - Backend, seguranca e prontidao de infra (pre-lancamento)

Autor: agente backend/seguranca. Data: 2026-12-06. Escopo: `apps/api`, CI, plano de producao.
Convencao: **[V]** = verificado (executado ou lido no codigo/ferramenta), **[I]** = inferido, **[DECISAO]** = depende do fundador.

---

## 1. Resultado de typecheck e testes

| Comando | Antes das minhas mudancas | Depois |
|---|---|---|
| `npm run typecheck` (apps/api) | limpo [V] | limpo [V] |
| `npm test` (apps/api) | **FALHA**: `node: ../.env: not found` (o script usa `--env-file` e o arquivo nao existe fora da maquina do dev) [V] | 57/57 passam [V] (46 antigos + 11 novos) |

Achado de CI [V]: sem `apps/api/.env` o `npm test` morre antes de rodar qualquer teste; e mesmo que o arquivo exista, os testes importam `env.ts` (zod exige `DATABASE_URL` e `JWT_SECRET`), entao no GitHub Actions o passo "Test API" **nao tinha como passar**. Corrigido (secao 4, item 14).

O que NAO foi possivel: testar contra banco. O Docker Desktop esta instalado mas o daemon nao estava de pe, e e proibido escrever no QA. **Nenhuma das correcoes que mexem em consultas Prisma foi exercitada contra um Postgres** (so typecheck + testes das partes puras). Antes de deploy: rodar `e2e-kids.mjs`, `e2e-trips.mjs`, `e2e-approval-realtime.mjs` no QA.

Estado do QA hoje [V]: `https://wardyou-qa-api...azurecontainerapps.io/health` responde **404 "Azure Container App - Unavailable"** (2026-12-06 17:07Z; DNS resolve para 20.14.4.94). O app esta parado/sem revisao ativa. `az` esta com o login expirado (AADSTS50173), entao nao consegui ler o estado dos recursos. Consequencia: **cold start nao foi medido** (ver secao 6).

`npm audit --omit=dev --workspace apps/api` [V]: 7 vulnerabilidades (1 critica, 6 altas). Detalhe no achado A-11.

---

## 2. BLOQUEADORES (nao lancar sem resolver)

### B-1. "Excluir conta" nao exclui nada [V]
- `apps/api/src/services/privacyService.ts:49-52`: `requestAccountDeletion` so grava `AccountDeletionRequested` em `audit_logs` e devolve `{ requested: true }`. O comentario admite: "a exclusao real e um processo manual".
- App: `apps/mobile/app/privacy.tsx:62-77` chama o endpoint, mostra "pedido registrado" e **nao desloga**; a conta segue funcionando.
- Apple (5.1.1(v)) e Google Play exigem exclusao de conta iniciada no app que de fato apague, e o Play exige tambem uma **URL publica** de pedido de exclusao. Nada disso existe. Nao implementei (decisao de produto/escopo, conforme orientacao); o desenho completo esta na secao 5.

### B-2. Quem tem so o codigo de convite via o mapa da familia sem aprovacao [V, CORRIGIDO]
- `joinFamily` cria o membro como `pendingInvite`, mas `getFamilyMap` (`locationService.ts`), `GET /families/members`, `getFamily`, `getFamilyDevices`, `getLocationHistory`, zonas, consentimentos e as salas do Socket.IO filtravam por `Status != disabled`, ou seja, **incluiam pendente**.
- O codigo permanente da familia (`families.InviteCode`, 8 caracteres, nunca rotaciona, aparece em `GET /families`) circula por WhatsApp. Qualquer usuario registrado que o tivesse entrava como pendente e, **antes de qualquer aprovacao**, recebia posicao em tempo real, enderecos ("Rua X"), aparelhos, bateria e zonas ("Casa", "Escola" com coordenadas) de todos os que tinham consentimento. Como `LocationSharing` e **default-on** (`consentService.ts:50`), isso inclui todo mundo que nunca abriu a tela de consentimento, e criancas aprovadas ganham consentimento automatico.
- Correcao aplicada: so membro **ativo** le (secao 4, itens 1-3).

### B-3. Estado critico em memoria nao sobrevive a producao [V leitura; efeito I]
Vivem so na memoria do processo: tokens de redefinicao de senha (`lib/passwordReset.ts`), codigos do login Google (`lib/externalAuthCodes.ts`), limitadores (`lib/rateLimit.ts`, novo), teto de "cutucada" de viagem (`routes/trips.ts` `lastResumeNudgeAt`/`lastNudgeScanAt`), aviso de posicao (`locationService.ts` `ultimoAviso`), varredura de SOS (`sos.ts` `lastSweepAt`), dedupe do scheduler (`scheduler.ts` `fired`), e as **salas do Socket.IO** (`realtime.ts`).
- Com `min-replicas 0` (QA hoje) o link de "esqueci a senha" morre quando o container dorme, e o **scheduler de remedios/check-in do idoso nao roda** enquanto o app esta escalado a zero (so ha um `setInterval`). 
- Com **mais de uma replica**: o link de reset cai em outra replica ("link invalido"); `emitToUser` numa replica nao alcanca sockets conectados na outra (realtime e SOS em tela silenciosamente perdem eventos); o scheduler dispara push duplicado.
- Decisao minima para o lancamento: **`min-replicas 1` e `max-replicas 1`** ate resolver. Para escalar: adapter Redis no Socket.IO, tabela (ou Redis) para reset/OAuth codes, lider unico (Container Apps Job com cron) para o scheduler. **[DECISAO DO FUNDADOR]** aceitar replica unica no lancamento. Atencao: a troca de revisao no deploy tem janela com duas revisoes ativas.

### B-4. Dependencias com CVE alto/critico [V npm audit]
Instalado: `fastify 5.9.0`, `fast-jwt 6.2.4`, `socket.io 4.8.3` (engine.io), `ws`, `fast-uri`, `zod 3.25.76`.
- fastify <5.12.5: bypass de autenticacao por URL malformada chegando a not-found handler encapsulado, bypass de validacao (4 avisos altos), spoofing de `X-Forwarded-*` sob `trustProxy` por contagem de saltos (relevante para a secao de rate limit). Nao usamos not-found encapsulado nem schema JSON do Fastify (validamos com zod), entao a explorabilidade real e baixa [I], mas e correcao de rotina.
- fast-jwt <=6.3.3: classificado critico (confusao RSA->HS256) e outros; nos usamos HS256 com segredo simetrico, entao os vetores de RSA/JWK nao se aplicam [I]. O SUMMARY dizia "CVE critico do fast-jwt ja corrigido": **nao esta**, a versao instalada ainda esta na faixa afetada.
- engine.io/ws: 3 DoS altos no Socket.IO (memoria/upgrade). Exposto na internet.
- zod <4.6.6: DoS por colecoes grandes (correcao exige major 4; mitigado pelo `bodyLimit` de 1 MB).
- Acao: `npm audit fix --workspace apps/api` (nao-breaking cobre fastify, fast-jwt, engine.io, ws, fast-uri), rodar testes e e2e. **Nao rodei** porque altera `package-lock.json` e `node_modules` compartilhados com 7 agentes em paralelo. Zod 4 fica como divida planejada.

### B-5. Retencao e expurgo inexistentes (LGPD) [V]
Nada apaga `location_events` (ingestao a cada ~30 s por membro), `refresh_tokens` expirados, nem `audit_logs`. `docs/PRIVACY.md` secao 7 admite. Localizacao continua de criancas sem prazo e um risco regulatorio e de custo. Proposta na secao 5.4. **[DECISAO]** prazo numerico (recomendo 30 dias de historico de localizacao, 12 meses de auditoria).

---

## 3. Achados por severidade

Legenda de status: CORRIGIDO (aplicado, ver secao 4), PARCIAL, ABERTO.

### ALTO

**A-1. Responsavel removido continuava com poder total sobre criancas e idosos** [V, CORRIGIDO]
`parentalService.ts` (`requireTutorChild`, `getChildren`, `getTutorsForChild`, `getManagedChildIds`, `assertManagerOfChild`, `resolveDefaultManager`) e `elderService.ts` (`ensureManages`, `getElders`, `getManagerUserIds`) consultavam papel de admin/guardian **sem filtrar `Status`**. Como `rejectMember` marca o membro `disabled` (e e o unico caminho de "remover" alguem, inclusive ativo), um co-responsavel removido (ex.: separacao) mantinha: politica parental, pausa remota, tarefas, medicacao, historico de check-in, e seguia recebendo os pushes. Agora exige `Status = active`.

**A-2. Qualquer usuario podia disparar SOS para a familia de outro** [V, CORRIGIDO]
`routes/sos.ts` aceitava `familyId` do corpo sem checar pertencimento: push de alta prioridade "SOS acionado" + posicao para todos de uma familia alheia, so conhecendo o UUID. Agora, se nao for membro ativo, o SOS e criado **sem familia** (nunca se recusa pedido de socorro).

**A-3. Deduplicacao de SOS (commit 6012119) podia silenciar emergencias futuras e ainda tinha corrida** [V, CORRIGIDO]
- `jaAberto` incluia SOS **reconhecido** (`SOS_ACKNOWLEDGED`) e nada expira SOS reconhecido: um alerta "estou indo" nunca encerrado fazia todo SOS futuro daquele usuario devolver o antigo e **nao notificar ninguem**. Agora so deduplica dentro de 10 min.
- `findFirst` seguido de `create` nao e atomico (os quatro disparos no mesmo milissegundo que motivaram a mudanca passam todos pelo `findFirst`). Adicionado lock por usuario (`lib/keyedLock.ts`) em torno de procura+criacao. Vale dentro de 1 processo; com mais de uma replica so um indice unico parcial no banco fecha de vez **[DECISAO]** (exige DDL manual, o schema e congelado).

**A-4. JWT saia sem `iss`/`aud`** [V, CORRIGIDO]
Confirmado no codigo do `@fastify/jwt` 10.2.0 (`checkAndMergeOptions`: `options || defaultOptions`, opcoes por chamada **substituem**, nao somam) e por execucao: token assinado so com `expiresIn` nao tem `iss/aud`, e o verify com `allowedIss/allowedAud` **aceita** esse token. Agora `buildAuthResponse` passa `iss` e `aud`. Compativel: tokens antigos continuam validos [V]. Passo seguinte (apos 15 min do deploy): exigir os claims no verify (`requiredClaims: ["iss","aud"]` do fast-jwt) para a validacao passar a valer de verdade.

**A-5. Zero rate limit** [V, PARCIAL]
Login, registro, esqueci-senha, entrada por codigo de convite: tentativas ilimitadas (brute force de senha e do codigo de convite de 8 caracteres). Adicionado `lib/rateLimit.ts` (em memoria): falhas de login 10/15 min **por e-mail** (zera no sucesso), esqueci-senha 3/h por e-mail (resposta continua 200, sem revelar), codigo de convite errado 10/15 min por usuario, teto global de cadastros. **Por que por identidade e nao por IP**: atras do ingress do Container Apps, `request.ip` so e confiavel com `trustProxy` calibrado (numero de saltos) e um erro colapsa todos os usuarios num balde unico (auto-DoS no lancamento); alem disso o aviso GHSA-3m5p-2c4r-xxw2 do Fastify mexe justamente nisso. **Aberto**: limite por IP/ASN (idealmente no Front Door/WAF, secao 6), limite do `/refresh-token` e `/reset-password`, e persistencia (B-3). Efeito colateral: `request.ip` hoje provavelmente grava o IP do proxy em `user_consents.IpAddress` (evidencia de consentimento LGPD) [I]; calibrar `trustProxy` em producao e validar com um request real.

**A-6. Rotulo "ultimo lugar" vazava localizacao sem consentimento** [V, CORRIGIDO]
`mapMember` inclui `lastLocationLabel` ("Rua X, Bairro") e era enviado em `/families/members`, `/families/:id` e na base de `/families/map` mesmo com `canViewLocation=false`. Agora segue o mesmo portao (`redactLocationLabels`, e `getFamilyMap`). Bateria (`batteryLevel`/`status: alert`) continua exposta a toda a familia sem checar `BatteryStatus` **[DECISAO]**: o app mostra bateria na lista; gatear muda UX.

**A-7. Responsavel concede "consentimento de localizacao" em nome de adulto** [V, ABERTO] **[DECISAO]**
`grantFamilyConsent` (`consentService.ts`) deixa admin/guardian conceder `LocationSharing` para **qualquer** membro (adulto inclusive), e `getFamilyMap` faz OR entre consentimento do proprio usuario e o da familia: o adulto que **revogou** continua visivel porque o guardian re-concede por ele. Consentimento LGPD e do titular; para menor, do responsavel legal. Proposta: o consentimento em nome de terceiro so vale para papeis `child/elder/dependent`; revogacao explicita do proprio adulto vence. Muda comportamento de produto, entao nao apliquei.

**A-8. `LocationSharing` default-on** [V, ABERTO] **[DECISAO, ja registrada pelo fundador em 2026-09-13]**
`consentService.ts:50`. Ja era decisao consciente; registro que (a) combinada com B-2 era explorável (corrigido), (b) para adultos e o padrao oposto ao "opt-in" que a ANPD e as lojas esperam; (c) o proprio comentario diz que `docs/PRIVACY.md` e o aceite de entrada na familia precisam refletir isso antes de existir producao. Sugestao: manter default-on para dependentes (criancas/idosos geridos) e opt-in explicito, no onboarding, para adultos.

**A-9. Troca de conta no mesmo aparelho: push da conta antiga (inclusive SOS) continuava chegando** [V, CORRIGIDO no servidor; app precisa mandar `deviceId`]
O `logout` so revogava o refresh token; `devices.PushToken` ficava gravado. Alem disso, o token FCM identifica a instalacao: ao registrar o mesmo token para outro usuario, a linha antiga permanecia. Corrigido: (i) `PUT /devices/push-token` e `POST /auth/register-device` agora **soltam o token de qualquer outro device**; (ii) `POST /auth/logout` aceita `deviceId` opcional (uuid) e zera o `PushToken` daquele device (so se for do usuario). **O app precisa**: guardar o `deviceId` devolvido por `register-device` / `devices` e envia-lo em `POST /api/v1/auth/logout` junto do `refreshToken`: `{ refreshToken, deviceId }`. Sem o `deviceId` o logout nao sabe qual aparelho limpar (o refresh token e emitido com `DeviceId = null`), e a protecao (i) so age quando a nova conta registra o token. Nao zerei "todos os devices do usuario" para nao cortar o push do segundo aparelho dele.

**A-10. Token de reset de senha e codigo OAuth nos logs** [V, CORRIGIDO]
O logger padrao do Fastify grava a URL com a query: `GET /api/v1/auth/reset-password?token=...` (chave da conta por 30 min) e `/external/google/complete?code=...` iam em texto puro para o Log Analytics. Agora o serializer redige `token|code|state|password`. `lib/mailer.ts` tambem logava o corpo do e-mail (com o link) quando o ACS nao esta configurado: agora so fora de producao.

**A-11. Dependencias** ver B-4 (ABERTO).

**A-12. CI quebrado** [V, CORRIGIDO] ver secao 1.

### MEDIO

- **M-1. Login Google sem checar `email_verified`** [V, CORRIGIDO]: o find-or-create casa por e-mail; e-mail Google nao verificado permitia assumir a conta WardYou de outra pessoa. Agora rejeita `email_verified === false`.
- **M-2. `state` do OAuth sem vinculo com a sessao** [V, ABERTO]: `encodeState` gera um nonce que nunca e conferido na volta (login CSRF). Mitigado porque o resultado e um codigo de uso unico trocado pelo app; corrigir com cookie/nonce persistido (depende de B-3).
- **M-3. Socket.IO autentica so no handshake** [V, ABERTO]: o token (15 min) nao e revalidado; um socket aberto continua valido apos expirar/logout/exclusao da conta. Proposta: `setTimeout` por socket para derrubar no `exp`, e desconectar sockets ao logout/delecao. Sala de familia era estatica (CORRIGIDO: aprovar faz `socketsJoin`, rejeitar faz `socketsLeave`; antes um removido escutava eventos ate reconectar).
- **M-4. `ZodError` de `.parse()` solto virava 500** [V, CORRIGIDO] (`trips.ts` `/invites/:code/accept`); agora 400 no handler global.
- **M-5. Sem cabecalhos de seguranca** [V, CORRIGIDO]: `nosniff`, `Referrer-Policy: no-referrer` (a pagina de reset leva o token na URL), `X-Frame-Options`, HSTS, `no-store` em `/api/v1/auth/*`.
- **M-6. Exportacao de dados incompleta** [V, ABERTO]: `exportData` traz so 200 localizacoes, sem tarefas, auditoria, politicas, consentimentos de familia, viagens, nem as atividades que outros fizeram sobre voce (`getMyDataAccess`). LGPD art. 18 exige acesso completo. Subir o limite (paginar/streamar) e incluir todas as tabelas com dado do titular.
- **M-7. Janela de horario do consentimento em UTC** [V, ABERTO, latente]: `isAllowedNow` usa `getUTCHours()`, enquanto o resto do sistema usa hora local (`lib/localTime.ts`, America/Sao_Paulo). Hoje o app nao envia `allowedFromHour/ToHour` (grep no mobile: zero usos), entao nao ha efeito; ao ligar, desloca 3 h. Os testes existentes assumem UTC, entao nao alterei.
- **M-8. Nao existe "sair da familia"/"remover membro"** [V, ABERTO]: o unico caminho e `rejectMember` (que serve para pendentes e e exigido de admin). Um membro nao consegue sair sozinho (direito de cessar o compartilhamento) e nao ha transferencia de administracao.
- **M-9. `joinFamily` reentrada**: quem foi rejeitado/removido reentra com o mesmo codigo permanente quantas vezes quiser (assedio); codigo permanente nunca rotaciona nem tem endpoint de regenerar. **[DECISAO]** adicionar "regenerar codigo". Convite de uso unico marca `IsUsed` fora de transacao (duas pessoas podem usar o mesmo convite na corrida; ambas continuam pendentes de aprovacao, entao baixo impacto). `getOrCreateInvite` ignora o `email` pedido se ja existir convite ativo.
- **M-10. `setMemberAvatar` grava em `users.AvatarUrl` (global da conta)** e nao filtra membros `disabled`: o guardian altera a foto da conta da pessoa em todas as familias. Aceitavel para criancas; ruim para adultos/ex-membros.
- **M-11. Reset de senha**: token nao e vinculado ao hash atual da senha (um token ainda valido sobrevive a uma troca de senha por outro caminho), sem limite no `POST /reset-password`, e `password` sem teto de tamanho (so `min(8)`). Sem verificacao de senha vazada/fraca (8 caracteres, qualquer um).
- **M-12. Refresh token**: `logout` devolve 400 se o token nao existe (nao idempotente); tokens expirados/revogados nunca sao expurgados; reuso fora da janela de graca de 60 s apenas recusa, nao revoga a familia de tokens (sem deteccao de roubo).
- **M-13. Upload de foto**: aceita `https://` arbitrario como avatar (o aparelho de cada familiar busca essa URL: rastreio por IP) e data URI png/jpeg/webp ate 400 KB (valida so o prefixo, nao o conteudo). Nao ha armazenamento de blob (lado bom: sem upload multipart). Recomendo aceitar apenas data URI ou um host proprio.
- **M-14. N+1 / escala**: `getFamilyMap` faz 1-3 consultas de consentimento por membro; `evaluateLocation` faz `findFirst` por zona por ponto; o scheduler le **todas** as medicacoes e todos os idosos a cada minuto; `expireOverdueSos` varre SOS ativos a cada `/profile/me`. Aceitavel para centenas de usuarios; reavaliar com milhares.
- **M-15. Lat/long sem faixa no schema Zod** de `/locations`, `/devices/:id/location` e SOS (a faixa e checada no servico, exceto no SOS). Baixo.

### BAIXO

- `GET /travels/invites/:code` revela nome/datas da viagem a qualquer usuario autenticado que tenha o codigo (8 chars). Aceitavel.
- `GET /health` nao toca o banco (bom para liveness); falta um `/ready` com `SELECT 1`.
- `CORS_ORIGIN=*` vira `origin: true` com `credentials: true` (reflete qualquer origem). So o app nativo e o preview web legitimos; em producao listar origens.
- Timing/enumeracao: login faz PBKDF2 so quando o usuario existe (diferenca de tempo); `register` responde "e-mail ja cadastrado" (enumeracao inevitavel).
- `authenticate` nao consulta `IsActive`: conta desativada segue valida ate 15 min.
- `audit_logs` sem expurgo e sem metadado de IP; `writeAudit` engole erros (best-effort), logo falha de auditoria e invisivel: logar o erro.
- Uso de `JWT_SECRET` unico sem plano de rotacao.

### Itens que conferi e estao OK [V]
- **IDOR entre familias**: rotas de familia, zonas, consentimentos, dispositivos, viagens, tarefas, idosos e SOS exigem pertencimento/papel; `GET /sos/:id` filtra por `TriggeredByUserId`; `acknowledge/close` passam por `assertPodeAgirNoSos` (404, sem confirmar existencia). Viagens: `accessibleTrip`/`ownedTrip`. Dispositivos: `ownedDevice` (403).
- **Crianca chamando rotas de responsavel**: parental/elder/zonas/consentimento de familia exigem papel admin/guardian (com a ressalva A-1 agora corrigida). `joinFamily` impede auto-declarar admin/guardian.
- **Hash de senha e refresh token**: formatos load-bearing **intactos** (`lib/password.ts`, `lib/tokens.ts` nao foram tocados). `timingSafeEqual` usado.
- **Redirect OAuth**: allowlist (`OAUTH_REDIRECT_ALLOWLIST`), sem open redirect; codigo de uso unico com TTL de 2 min.
- **Landing de convite**: valida o codigo por regex antes de refletir (sem XSS).
- **Segredos no repositorio**: `git grep` por chaves Google/AIza, PEM, connection strings, SAS, `GOCSPX`, `AccountKey`, `ghp_`, `sk_live` na arvore atual: **nenhum**; historico (`git log -S`): sem PEM/AIza/GOCSPX/AccountKey; as ocorrencias de `client_secret`/`JWT_SECRET=` sao documentacao e `.env.example` (placeholder). `.env.qa` e gitignored (so `.env.example` versionado). A chave de Maps legada continua pendente de rotacao (SUMMARY).
- **Logs com dado pessoal**: auditoria nao grava coordenadas; erros do servidor logam o objeto de erro inteiro (`app.log.error(error)`), possivel PII em stack de Prisma [I].

---

## 4. Correcoes aplicadas (todas em `apps/api`, exceto o item 14 em `.github`)

Nenhum arquivo load-bearing de auth (`lib/password.ts`, `lib/tokens.ts`) foi alterado. Typecheck limpo e 57/57 testes apos as mudancas. Nada foi commitado.

1. **Pendente nao le a familia** (B-2). `services/locationService.ts` (`getFamilyMap`: visualizador ativo; membro pendente nunca tem posicao exposta; envio de `LocationUpdated` so de membros ativos), `routes/family.ts` (`/members` so para membro ativo), `services/familyService.ts` (`getFamily` ativo), `services/deviceService.ts` (`getFamilyDevices`, `getLocationHistory`), `services/consentService.ts` (`requireMembership`), `services/zoneService.ts` (`requireMembership`, `evaluateLocation`), `realtime.ts` (sala so para ativos).
2. **Rotulo de local com portao de consentimento** (A-6): `locationService.redactLocationLabels` (novo) + uso em `routes/family.ts` (`/members`, `/:familyId`) e em `getFamilyMap`.
3. **Sala em tempo real acompanha a aprovacao**: `realtime.ts` ganhou `joinUserToFamilyRoom`/`removeUserFromFamilyRoom`; chamados em `approveMember`/`rejectMember` (`familyService.ts`). Como pendente deixou de entrar na sala, aprovar tem que coloca-lo.
4. **Papel de gestao exige membro ativo** (A-1): `parentalService.ts` (6 consultas), `elderService.ts` (3 consultas + import de `STATUS`).
5. **SOS**: `routes/sos.ts` valida `familyId` (A-2), janela de dedup de 10 min (`SOS_DEDUP_WINDOW_MS`, `isDuplicateSosTrigger`) e lock por usuario (A-3); `lib/keyedLock.ts` novo.
6. **JWT com `iss`/`aud`** (A-4): `routes/auth.ts` (`buildAuthResponse`).
7. **Rate limit** (A-5): `lib/rateLimit.ts` novo; usado em `routes/auth.ts` (login, register, forgot-password) e `services/familyService.ts` (`joinFamily`).
8. **Google `email_verified`** (M-1): `routes/auth.ts` (`exchangeGoogleCode`).
9. **PushToken** (A-9): `services/authService.ts` (`registerDevice` solta o token de outros devices; `logout(userId, refreshToken, deviceId?)`), `services/deviceService.ts` (`updatePushToken` solta o token; `releasePushToken`, `clearDevicePushToken` exportados), `routes/auth.ts` (`logoutSchema` com `deviceId` opcional).
10. **Logs sem token** (A-10): `lib/logRedact.ts` novo, serializer de `req` em `server.ts`, `lib/mailer.ts`.
11. **Cabecalhos de seguranca** (M-5) e **ZodError -> 400** (M-4): `server.ts`. Edicao pontual; o agente do site ja havia registrado `registerContactRoutes` no mesmo arquivo e foi preservado.
12. **Testes novos** (11): `lib/security.test.ts` (limitador: teto, janela, reset; lock por chave: serializa, controle sem lock cria duplicado, falha nao envenena, chaves independentes; redacao de URL; janela de dedup do SOS) e `lib/jwtClaims.test.ts` (reproduz o bug de `iss/aud` perdidos, valida o token corrigido, rejeita issuer errado).
13. **`package.json`**: `npm test` usa `--env-file-if-exists` (nao morre sem `.env`).
14. **`.github/workflows/ci.yml`**: passo "Test API" ganhou `DATABASE_URL`/`JWT_SECRET` de teste (sem acesso a banco).

Mudancas de comportamento que o arquiteto precisa saber: (a) usuario **pendente** passa a receber 404/403 em `GET /families/:id`, `/zones`, `/families/:id/consents`, `/families/:id/devices` e lista vazia em `/families/members` e `/families/map` (a tela de pendente do app nao usa nenhuma dessas, verificado em `app/pending-approval.tsx`); (b) um SOS com `familyId` invalido continua sendo criado, mas sem alertar familia; (c) segundo disparo de SOS apos 10 min cria alerta novo.

---

## 5. LGPD no backend

### 5.1 Estado atual [V]
| Direito | Existe? | Observacao |
|---|---|---|
| Acesso/portabilidade | Parcial | `POST /privacy/export`: perfil, aparelhos, consentimentos, membros, **200** localizacoes, SOS. Falta o resto (M-6). |
| Revogar consentimentos | Sim | `POST /privacy/revoke-all-consents` e por tipo. |
| Historico de acesso | Sim | `GET /audit/my-data-access`, `/actions`. |
| **Exclusao** | **Nao** (B-1) | Apenas registra pedido. |
| Retencao | **Nao** (B-5) | Nada expurga. |
| Excluir conta de crianca gerida pelo responsavel | **Nao** | Nao ha fluxo. |

### 5.2 Desenho da exclusao de conta (B-1) - nao implementado
Abordagem: **anonimizar o usuario no lugar + apagar os dados pessoais dependentes**. Evita quebrar as FKs sem `ON DELETE` (a maioria das FKs para `users` nao tem cascade: `audit_logs`, `family_members`, `family_invites`, `sos_events.Ack/ClosedBy`, `travel_groups`, `family_consents.GrantedBy`, `task_completions`, etc.).

Endpoint sugerido: `DELETE /api/v1/privacy/account` com **reautenticacao** (senha, ou token OAuth recente para contas Google). Em uma transacao:

| Tabela | Acao |
|---|---|
| `users` | `FullName="Conta excluida"`, `Email="deleted-<id>@deleted.wardyou.invalid"` (UNIQUE preservado), `PhoneNumber=null`, `AvatarUrl=null`, `PasswordHash=<hash aleatorio invalido>`, `IsActive=false` |
| `refresh_tokens` | apagar todos do usuario (cascade ja existe) |
| `devices` | apagar (cascade: `location_events` do device, `app_usage_summaries`); `PushToken` some junto |
| `location_events` | apagar todos do `UserId` (cascade via users; sem cascade nas FKs `TravelGroupId`/`FamilyId`, mas o delete por `UserId` basta) |
| `user_consents`, `family_consents` (como titular) | apagar; as concedidas por ele a terceiros (`GrantedByUserId`, sem cascade): manter linha, anonimiza so a referencia ja anonimizada em `users` |
| `consent_grants`, `safety_zone_members`, `safety_zone_occupancies`, `medication_reminders`, `child_device_statuses`, `child_device_policies` (como filho), `child_tasks`, `app_usage_summaries`, `extra_time_requests` (como filho) | apagar (cascade existente) |
| `family_members` | `Status=disabled`, `UserId` mantido (FK sem cascade), `DisplayName="Conta excluida"`, `LastLocationLabel=null`, `RelationshipLabel=null`, `Age=null`, `BatteryLevel=null` |
| `travel_group_members` | apagar (cascade); `travel_groups` criadas por ele: encerrar e apagar (como ja faz `DELETE /travels/:id`) |
| `sos_events` | **reter** (seguranca/defesa legal) com a pessoa anonimizada; apagar `location_events` ligados (`LocationEventId` -> null) |
| `audit_logs` | anonimizar `MetadataJson` (nome, e-mail, notas, label de app); manter linha **sem identificar** (ator vira o usuario anonimizado). Prazo legal minimo de registros de acesso por Marco Civil (6 meses, art. 15) e questao para o juridico |
| `family_invites`, `travel_invites` | apagar os criados por ele nao usados |
| Familia | se ele e o **unico admin** e ha outros membros: bloquear com erro pedindo transferencia (`PUT /families/:id/members/:mid/role`) ou exclusao da familia; se e o unico membro: apagar a familia (cascade em members, consents, invites, zones) |
| Socket/push | desconectar sockets do usuario (`io.in("user:<id>").disconnectSockets()`) |

**Crianca gerida pelo responsavel**: a crianca tem conta propria (`family_members.UserId`), e o app nao a deixa operar fora de um responsavel. Proposta: (1) crianca **nao** exclui sozinha (nao ha tela de privacidade em modo crianca [I, verificar]); (2) um admin da familia pode excluir a conta de membro com papel `child/dependent` em `DELETE /families/:familyId/members/:memberId/account` (LGPD art. 14, responsavel legal), com as mesmas regras acima e auditoria; (3) idoso (`elder`) e adultos so excluem a propria conta; (4) quando o titular excluir, avisar os responsaveis por push.

**Prazo**: exclusao imediata do acesso (revoga tokens, `IsActive=false`, oculta da familia) + **expurgo definitivo em ate 7 dias** por job (janela para desfazer por e-mail), mais o que for retido por obrigacao legal. As lojas aceitam carencia curta desde que o app informe. **[DECISAO DO FUNDADOR + juridico]**.

**Esforco estimado [I]**: API + testes contra Postgres descartavel 3-4 dias; job de expurgo 1 dia; tela do app (confirmacao, reautenticacao, logout, modo crianca/admin) 1-2 dias; pagina web publica de pedido de exclusao (exigida pelo Play) 0,5 dia; revisao juridica em paralelo. Total ~1 semana de desenvolvimento.

### 5.3 Criterios de aceite para a exclusao
Apos excluir: login falha; `GET /profile/me` 401; nenhum push chega; nenhuma consulta de outra conta retorna nome/e-mail/posicao; `SELECT` direto no banco nao acha o e-mail original; e2e novo cobre o fluxo (titular, crianca via admin, ultimo admin).

### 5.4 Retencao proposta (B-5) **[DECISAO]**
Container Apps Job diario (SQL idempotente): `location_events` > 30 dias (exceto os de SOS aberto); `refresh_tokens` expirados ha > 30 dias; `safety_zone_occupancies` e `app_usage_summaries` > 90 dias; `audit_logs` > 12 meses (anonimizar, nao apagar, se o juridico exigir); `extra_time_requests` e `task_completions` > 12 meses. Atualizar `docs/PRIVACY.md` junto.

---

## 6. Plano de producao

### 6.1 O que diferencia de QA
| Item | QA hoje | Producao |
|---|---|---|
| Regiao | westus3 (EUA) | **Brazil South** (dados de menores e localizacao de brasileiros; ver 6.2) |
| Replicas | min 0 / max 2 | **min 1 / max 1** no lancamento (B-3); depois min 2 com Redis |
| Rede do banco | `AllowAzureServices-QA-ONLY` 0.0.0.0 | **VNet + acesso privado** (sem regra publica) |
| Segredos | secrets do Container App + `.env.qa` | **Key Vault** via identidade gerenciada |
| Banco | B1ms, 32 GB, backup padrao | tier dedicado, PITR 35 dias, protecao contra exclusao |
| Esquema | `prisma db push` | **DDL revisado e versionado** (nunca `db push` em producao) |
| Observabilidade | nenhuma | Application Insights + alertas |
| Dominio | FQDN do Azure | `api.wardyou.com` |

### 6.2 Regiao e LGPD [I, validar com o juridico]
A LGPD (arts. 33-36) permite transferencia internacional com salvaguarda (clausulas contratuais, adequacao), nao a proibe. Mas hospedar **localizacao em tempo real de criancas** nos EUA aumenta superficie de risco, prazo de resposta a incidente e peso do RIPD, e a Microsoft oferece **Brazil South** (Container Apps e PostgreSQL Flexible Server disponiveis [I, confirmar no portal; quota e SKU variam]). Recomendo Brazil South. Latencia para usuarios no Brasil tambem melhora (SOS). Cuidado: **backup geo-redundante do PostgreSQL copia os dados para outra regiao (fora do Brasil)**; use zona-redundante/local, ou aceite e documente a transferencia. FCM (Google) e ACS Email ja sao transferencias internacionais e ja estao listados em `docs/PRIVACY.md` secao 5.

### 6.3 Cold start
**Nao medido**: o QA esta fora do ar e o login do `az` expirou. Estimativa [I]: imagem `node:22-alpine` com Prisma, Container Apps Consumption escalando de 0: da ordem de **5-20 s** ate o primeiro byte (agendamento + pull da imagem + boot do Node + `PrismaClient` conectando). Um SOS nao pode esperar isso, e o scheduler de idosos nao roda a zero (B-3). **Producao: `min-replicas 1`.** Para medir de verdade quando o QA subir: `az containerapp update --min-replicas 0`, esperar escalar a zero (~5-10 min sem trafego), `curl -w "%{time_starttransfer}" /health` e repetir 5 vezes.

### 6.4 Passo a passo
1. **Fundacao**: subscription/RG `wardyou-prod` em `brazilsouth`; VNet com sub-redes (ACA delegada, PostgreSQL delegada); Log Analytics + Application Insights; Key Vault (soft-delete + purge protection); ACR proprio (nao reusar o de `cloudorin-qa`, nem o Container Apps env).
2. **Banco**: PostgreSQL Flexible Server 16 com **acesso privado (VNet integration)**; sem IP publico, **sem `AllowAzureServices`** e sem regra de introspeccao; `require_secure_transport=on`; retencao de backup **35 dias** (PITR); lock `CanNotDelete`; SKU General Purpose D2ds_v5 (ou Burstable B2ms para comecar); armazenamento com auto-grow; HA zona-redundante opcional (dobra o custo, ver 6.5). Criar o schema a partir de `prisma migrate diff --from-empty --to-schema-datamodel --script`, **revisado** e aplicado por um passo manual do pipeline; guardar o DDL no repo. Usuario de aplicacao com privilegios minimos (nao o admin).
3. **Aplicacao**: Container Apps env em workload profiles com VNet; `wardyou-prod-api` com **min 1 / max 1**, 0,5 vCPU / 1 GiB (subir se o p95 pedir), identidade gerenciada (AcrPull + Key Vault Secrets User), segredos por referencia ao Key Vault: `DATABASE_URL`, `JWT_SECRET` (novo, 48 bytes), `GOOGLE_OAUTH_CLIENT_SECRET`, `FCM_SERVICE_ACCOUNT_JSON`, `ACS_CONNECTION_STRING`. Variaveis: `NODE_ENV=production`, `JWT_ISSUER/AUDIENCE`, `CORS_ORIGIN` explicito, `PUBLIC_API_URL=https://api.wardyou.com`, `INVITE_BASE_URL`, `ELDER_TZ`.
4. **Sondas**: liveness e startup em `/health` (nao toca o banco, bom); criar `/ready` com `SELECT 1` para readiness. Startup com folga (boot ~10-20 s).
5. **Dominio e TLS**: CNAME `api.wardyou.com` para o FQDN do app + TXT de verificacao `asuid`; certificado gerenciado do Container Apps (gratuito); `app.wardyou.com` com `assetlinks.json`/AASA em `docs/deeplinks/`. Opcional: Azure Front Door/WAF na frente (rate limit por IP, bloqueio de bots; ~US$ 35+/mes) **[DECISAO]**. Se usar, calibrar `trustProxy` para o numero real de saltos.
6. **Outbound**: o banco privado dispensa a lista de IPs de saida do ACA (o problema que motivou a regra 0.0.0.0). Egress para FCM/Google/ACS por internet, sem restricao.
7. **Observabilidade**: Application Insights (OpenTelemetry `@azure/monitor-opentelemetry`) + logs do Container App no Log Analytics. Alertas: HTTP 5xx > 1% (5 min), p95 > 2 s, indisponibilidade do teste sintetico em `/health` (1 min, 2+ regioes), reinicios de replica, CPU/memoria > 80%, PostgreSQL (CPU > 80%, armazenamento > 80%, conexoes > 80%, falha de backup), **push FCM falhando** (hoje `sendPush` retorna "failed" em silencio: logar e contar), latencia SOS->push, taxa de 401/429 anomala. Destinatario: e-mail + canal de plantao do fundador.
8. **CI/CD**: GitHub Actions com OIDC para o Azure (sem segredo de longa duracao): build da imagem, push no ACR por digest, `az containerapp update --revision-suffix`, smoke test, rollback para a revisao anterior se falhar; ambiente `production` com aprovacao manual; `npm audit --omit=dev` como passo de aviso. QA vira staging (mesmo pipeline, outro ambiente). Migracao de esquema fora do deploy da imagem.
9. **Segredos/rotacao**: novo `JWT_SECRET` de producao; suporte a dois segredos (rotacao sem deslogar todos) e exigencia de `iss/aud` (A-4) antes do lancamento. Rotacionar a chave de Maps legada. Google OAuth: sair do modo Testing; cadastrar `wardyou://auth/callback` e o redirect de `api.wardyou.com`.
10. **Backups**: PITR 35 dias ligado desde o dia 1; **exercicio de restore** antes do lancamento (restaurar para um servidor novo e conferir contagens); export logico semanal (`pg_dump`) para um Blob com imutabilidade se o juridico exigir. Documentar RPO (minutos, PITR) e RTO (horas).
11. **Pre-lancamento**: pentest basico/ZAP no staging; carga curta (k6) em login, `/locations` e SOS; teste de falha (matar a replica) medindo a recuperacao; checklist de LGPD (RIPD, DPO, canal do titular).

### 6.5 Custo mensal estimado [I - valores de tabela publica aproximados, sujeitos a confirmacao no Azure Pricing Calculator; Brazil South costuma custar 15-30% mais que os EUA]
| Componente | Estimativa (US$/mes) |
|---|---|
| Container App, 0,5 vCPU/1 GiB, 1 replica sempre ativa (Consumption) | 20-40 |
| PostgreSQL Flexible: Burstable B2ms + 64 GB | 70-90 |
| ...ou General Purpose D2ds_v5 + 64 GB | 140-180 |
| ...HA zona-redundante (dobra a computacao) | + 70-140 |
| ACR Basic | 5 |
| Key Vault | 1-3 |
| Log Analytics + Application Insights (5 GB/mes gratis, depois ~US$ 2,7/GB) | 5-25 |
| VNet/private DNS | 1-3 |
| Azure Communication Services Email | ~1 por 10 mil e-mails |
| Front Door + WAF (opcional) | 35-60 |
| **Total sem HA, sem Front Door** | **~US$ 105-180** |
| **Total com GP + HA + Front Door** | **~US$ 280-450** |

FCM e gratuito. Atencao: a subscription Visual Studio tem teto de credito e ja hospeda o `cloudorin-qa`; **producao nao deve morar em subscription de beneficio de desenvolvedor** (termos de uso e teto) **[DECISAO]**.

### 6.6 Itens da "Postura de QA que nao pode ir para producao" (SUMMARY)
| Item | Status |
|---|---|
| Firewall `AllowAzureServices-QA-ONLY` 0.0.0.0 | Resolvido pelo desenho 6.4 (banco privado). Legado `mvp-sf`: regra 0.0.0.0 e `claude-introspect` seguem; o ambiente esta fora do ar, decidir **apagar o servidor legado** com dados reais de usuarios de teste [DECISAO]. |
| `min-replicas 0` | Producao `min 1` (6.3). |
| JWT sem `iss/aud` | **Corrigido na emissao**; falta exigir no verify apos 15 min do deploy. |
| Dev local contra banco "de producao" | Hoje nao ha producao; ao criar, o `apps/api/.env` do dev **nao pode** apontar para ela: dev usa banco proprio/QA. |
| Google OAuth em Testing, chave de Maps legada, `npm audit` | Itens do fundador; audit agora e B-4 (ha CVE alto/critico no runtime, nao so ferramenta de build). |

---

## 7. Pendencias por dono

- **Fundador**: decidir A-7, A-8, B-3 (replica unica), B-5 (prazos), regiao, subscription de producao, Front Door/WAF, desligar o servidor legado.
- **Juridico**: retencao de auditoria/SOS apos exclusao (Marco Civil art. 15), bases legais de localizacao de adultos, texto de exclusao e de transferencia internacional.
- **Mobile** (agente do app): enviar `deviceId` em `POST /auth/logout` (A-9); tela de exclusao real com reautenticacao e logout; pagina web de exclusao (Play).
- **Backend (proximo ciclo)**: implementar B-1 e B-5, `npm audit fix` e e2e (B-4), `requiredClaims` no JWT, mover estado em memoria (B-3), ampliar exportacao (M-6), "sair da familia" e regenerar codigo (M-8/M-9), `/ready`, e2e novo: pendente nao ve mapa; removido nao controla crianca; SOS com familyId alheio; troca de conta e push.
