# WardYou — Rascunho do formulário "Segurança dos dados" (Google Play)

> **RASCUNHO derivado do código em 2026-12-11.** Não é aconselhamento jurídico. As respostas precisam ser
> conferidas contra a política de privacidade final (`docs/legal/politica-de-privacidade.md`, ainda rascunho) e contra
> o texto atual do formulário no Play Console (não foi possível abrir o Console daqui — rótulos exatos
> podem variar). O que não deu para provar no código está marcado **[a confirmar]**.
>
> Referência de política: [User Data](https://support.google.com/googleplay/android-developer/answer/10144311),
> [Data safety](https://support.google.com/googleplay/android-developer/answer/10787469),
> [Stalkerware](https://support.google.com/googleplay/android-developer/answer/9888380).
> Complementa `docs/store/google-play-readiness.md` §3 (que é a visão resumida desta mesma tabela).

---

## 0. Premissa que sustenta as respostas (política de stalkerware)

As respostas "compartilhado = não" só se sustentam enquanto estas regras valerem **no servidor** (não só na tela):

| Regra | Onde está no código |
|---|---|
| Posição/bateria de um **adulto** só é visível a outros enquanto **ele mesmo** mantiver o consentimento `LocationSharing` ligado; consentimento "em nome de" adulto é ignorado na leitura e recusado na escrita (`ADULT_OWN_CONSENT_REQUIRED`) | `apps/api/src/services/consentService.ts` (`decideShareWithFamily`, `canShareForRole`, `grantFamilyConsent`) |
| **Criança** = papel `child` **e** ano de nascimento declarado < 18; quem declarou 18+ é tratado como adulto (o consentimento parental deixa de valer) | `consentService.ts` (`isTreatedAsChild`), `familyService.ts` (`childRoleBlockedByAge`, recusa `CHILD_ROLE_REQUIRES_MINOR` ao aprovar/trocar papel) |
| Localização do adulto **nasce desligada** (sem linha = não compartilha); o adulto desliga a qualquer momento no próprio app | `consentService.ts` (`DEFAULT_ON_TYPES` só tem `SosReceive`), `apps/mobile/app/consents.tsx`, `apps/mobile/app/profile.tsx` |
| Idoso: aceite próprio no primeiro uso, revogável; sem aceite, nada aparece (inclusive bateria) | `apps/mobile/app/elder-consent.tsx`, `elderService.getElders` |
| Viagem: o compartilhamento é ação do próprio viajante e **termina com a viagem** | `apps/api/src/lib/tripVisibility.ts`, `apps/api/src/routes/trips.ts` |
| SOS: só sai a posição que a própria pessoa decide enviar ao acionar; some da lista quando encerrado | `apps/api/src/routes/sos.ts` |
| Monitoramento de apps/sites/tempo de uso é só do aparelho de criança com política | `apps/api/src/services/parentalService.ts` — ver pendência P1 abaixo |

---

## 1. Coleta e compartilhamento — por tipo de dado

Legenda: **Coletado** = sai do aparelho para o servidor (`apps/api`). **Compartilhado** = enviado a terceiro que não seja
prestador de serviço agindo por nossa conta, nem transferência iniciada/dirigida pelo usuário. "Efêmero" = só processado
em memória, sem gravar (nenhum dado é efêmero aqui: tudo que chega ao servidor é gravado).

### 1.1 Localização

| Tipo (Play) | Coletado | Compartilhado | Opcional? | Finalidade (Play) | Evidência |
|---|---|---|---|---|---|
| **Localização precisa** | Sim | Não (ver nota L1) | Opcional para adulto (opt-in; revogável). Na criança vale o consentimento do responsável (nota L2) | Funcionalidade do app (mapa da família, zonas seguras, SOS, trajetos) · Segurança, prevenção de fraude e conformidade (SOS, antifurto) | Envio: `apps/mobile/src/services/location/presenceLocationTracking.native.ts`, `tripLocationTracking.native.ts`, `usePresenceLocationBroadcast.ts`. Gravação: `apps/api/src/services/locationService.ts` (`recordLocation`), `routes/trips.ts` (`POST /travels/:id/location`), `routes/sos.ts` (`/sos`, `/sos/antifurto/location`), `deviceService.addDeviceLocation` |
| **Localização aproximada** | Sim | Não | Opcional | Funcionalidade do app | Dispositivos com `SharePreciseLocation=false` arredondam a 3 casas na leitura (`deviceService.round3`); o dado gravado é o mesmo |

- **Acesso em segundo plano**: sim (`ACCESS_BACKGROUND_LOCATION`), com divulgação em destaque antes do pedido
  (`apps/mobile/src/features/disclosure/`, aceite gravado no servidor como `PermissionDisclosure` em `user_consents`).
- **Retenção**: posições apagadas após **30 dias**; as de SOS após 12 meses (`apps/api/src/services/retentionService.ts`).
- **Quem vê o quê**: ver §0. No formulário, a posição só é "coletada"; a exibição à família é função do app, não venda/cessão.

**Nota L1 — por que "compartilhado: não".** Mostrar a posição a outro membro da família é transferência iniciada pelo próprio
usuário (adulto que liga o compartilhamento) ou exigida por consentimento parental (criança). Prestadores de serviço
(Azure, Firebase Cloud Messaging, Google Maps) não contam como compartilhamento, mas **devem constar na política de privacidade**.
Se o revisor entender o caso da criança como "compartilhamento", a alternativa conservadora é marcar Localização como
*compartilhada* (finalidade: funcionalidade do app) — **decisão do fundador/jurídico [a confirmar]**.

**Nota L2 — "opcional" na criança.** Para o adulto a localização é sempre opcional. Para a criança, a aprovação pelo responsável
grava o consentimento parental e o `LocationSharing` familiar juntos (`familyService.recordParentalConsent`) e a criança não
desliga sozinha (`consentService.revoke`, `CHILD_CANNOT_REVOKE`). Na prática é "obrigatório no aparelho de criança". **[a confirmar]**
como responder: o formulário é por app, não por papel — a opção mais segura é marcar a localização como **opcional** e explicar na
política que, para menores, é o responsável quem decide.

### 1.2 Informações pessoais

| Tipo | Coletado | Compartilhado | Opcional? | Finalidade | Evidência |
|---|---|---|---|---|---|
| **Nome** | Sim | Não | Obrigatório (conta) | Funcionalidade do app · Gerenciamento de conta | `routes/auth.ts` `registerSchema.fullName`; apelido (`family_members.DisplayName`) |
| **Endereço de e-mail** | Sim | Não | Obrigatório (conta) | Funcionalidade do app · Gerenciamento de conta · Comunicações (redefinir senha) | `routes/auth.ts` |
| **ID do usuário** | Sim | Não | Obrigatório | Funcionalidade do app · Gerenciamento de conta | `users.Id`, JWT `sub` |
| **Número de telefone** | Sim, só se informado | Não | Opcional (a API aceita; a UI atual de cadastro não pede) | Funcionalidade do app (aparece ao responsável no SOS) | `routes/auth.ts` `phoneNumber`; `routes/sos.ts` (`triggeredByPhone`) |
| **Ano de nascimento (idade)** | Sim | Não | Obrigatório no cadastro | Conformidade (separar menor de adulto, ECA Digital/LGPD) | `consentService.recordRegistrationConsents` (`AgeDeclaration`) — o Play não tem tipo "idade"; declarar em **Outras informações** |
| Raça, orientação, religião, política | Não | — | — | — | — |

Senha: guardada só como hash PBKDF2-SHA512 (`apps/api/src/lib/password.ts`); login com Google está **desligado** na build
(`EXPO_PUBLIC_GOOGLE_LOGIN_ENABLED`, readiness D14) — se ligar, nome/e-mail vêm do Google.

### 1.3 Saúde e fitness

| Tipo | Coletado | Compartilhado | Opcional? | Finalidade | Evidência |
|---|---|---|---|---|---|
| **Informações de saúde** (lembretes de remédio, adesão, check-in diário) | Sim | Não | **Opcional** — só no modo idoso, só com aceite `HealthData` do próprio idoso | Funcionalidade do app | `apps/api/src/services/elderService.ts` (`ensureHealthConsent`), `routes/elder.ts`, `app/elder-consent.tsx` |
| Fitness | Não | — | — | — | — |

### 1.4 Fotos e vídeos

| Tipo | Coletado | Compartilhado | Opcional? | Finalidade | Evidência |
|---|---|---|---|---|---|
| **Fotos** (foto de perfil) | Sim | Não | Opcional | Funcionalidade do app (avatar) | `apps/mobile/src/features/profile/pickAvatar.ts`, `routes/profile.ts` `PUT /me/avatar` (guardada em `users.AvatarUrl`). Seletor do sistema; sem permissão de câmera |
| Vídeos, áudio, arquivos | Não | — | — | — | Permissões `RECORD_AUDIO`/`CAMERA` removidas (readiness §1) |

### 1.5 Atividade no app

| Tipo | Coletado | Compartilhado | Opcional? | Finalidade | Evidência |
|---|---|---|---|---|---|
| **Apps instalados** | Sim — **só de aparelho com papel criança** | Não | Obrigatório nesse aparelho (é o recurso de controle parental) | Funcionalidade do app | `POST /api/v1/parental/my-apps` (`routes/parental.ts`, `parentalService`), módulo nativo `apps/mobile/modules/app-block`. Sem `QUERY_ALL_PACKAGES` |
| **Interações no app / tempo de uso por app** | Sim — idem | Não | Idem | Funcionalidade do app | `POST /parental/usage-summary` (`app_usage_summaries`, retenção 90 dias) |
| **Conteúdo gerado pelo usuário** (nomes de zonas, tarefas, apelidos, nome de viagem) | Sim | Não | Opcional | Funcionalidade do app | `zoneService`, `parentalService` (tarefas), `routes/trips.ts` |
| Ações de SOS / pedidos de tempo extra / tarefas cumpridas | Sim | Não | Opcional | Funcionalidade do app · Segurança | `routes/sos.ts`, `parentalService` |
| **Histórico de navegação / sites visitados** | **Não** | — | — | — | O host lido pelo bloqueio é comparado **localmente** com a lista baixada; nada é enviado (`apps/mobile/src/features/parental/enforcement.ts`, readiness §3) |
| Pesquisas no app, outros conteúdos | Não | — | — | — | — |

Observação (P1): a rota `GET /parental/children` lista também o papel `member` (adulto) como gerenciável — ver §4.

### 1.6 App e desempenho / Dispositivo e outros IDs

| Tipo | Coletado | Compartilhado | Opcional? | Finalidade | Evidência |
|---|---|---|---|---|---|
| **Diagnósticos / estado do aparelho** (bateria, estado das proteções, "visto por último") | Sim | Não | Obrigatório no aparelho de criança com política; no adulto vai junto com a posição | Funcionalidade do app · Segurança | `POST /parental/heartbeat`, `POST /locations` (`protection`), `family_members.BatteryLevel/LastSeenAt`, `child_device_statuses` |
| **Logs de falhas / desempenho** | **Não** | — | — | — | Nenhum SDK de crash/analytics em `apps/mobile/package.json` (sem Sentry/Crashlytics/Analytics) [verificado em 2026-12-11] |
| **ID de dispositivo / token de push** | Sim | Não (prestador: Firebase Cloud Messaging) | Obrigatório p/ notificações | Funcionalidade do app (push, SOS) | `devices` (`PushToken`, `DeviceName`, `Platform`); envio via FCM HTTP v1 (`apps/api/src/lib/fcm.ts`, `services/pushService.ts`) |
| **Endereço IP** (+ data/hora) | Sim | Não | Obrigatório (registro de acesso, Marco Civil art. 15) | Segurança, prevenção de fraude e conformidade | `apps/api/src/lib/clientAccess.ts`, `audit_logs`, `user_consents.IpAddress`; retenção 12 meses. **[classificação no Play a confirmar]**: tipicamente "ID de dispositivo ou outros" |

### 1.7 Não coletado

Contatos, calendário, mensagens (SMS/e-mail/chat), áudio/microfone, câmera, arquivos do usuário, informações financeiras
e de pagamento (sem cobrança no app — card Premium oculto, readiness D9), biometria enviada ao servidor (a biometria é só
local: `expo-local-authentication`, nada sai), histórico de navegação.

---

## 2. Perguntas gerais do formulário

| Pergunta | Resposta | Evidência / observação |
|---|---|---|
| O app coleta ou compartilha algum dado de usuário obrigatório? | **Sim** (nome, e-mail, ID, e — no aparelho de criança — estado do aparelho e apps) | §1 |
| Os dados são criptografados em trânsito? | **Sim** — HTTPS (API) e WSS (Socket.IO em `/realtime`) | `apps/mobile/.env.example`: produção `https://api.wardyou.com`. Cleartext só no build de **teste** com `WARDYOU_LOCAL_API=1` (`apps/mobile/plugins/withLocalApiCleartext.js`), que `build-aab.ps1` recusa (readiness §2.1). Conferir no AAB final que o manifesto **não** tem `networkSecurityConfig` de teste |
| Os usuários podem pedir a exclusão dos dados? | **Sim** | Em app: `DELETE /api/v1/privacy/account` (`routes/privacy.ts`, `services/accountDeletionService.ts`; `app/privacy.tsx`) e, para criança, `DELETE /privacy/account/:childUserId`. A exclusão apaga posições, dispositivos, consentimentos, zonas, remédios, tarefas, viagens, tokens. **URL web de exclusão**: `apps/website/dist/excluir-conta/` — **pendente de publicar o domínio (B2)**; informar a URL no formulário |
| Prazo de exclusão informado | 30 dias (`accountDeletionDays` em `apps/website/site.config.json`) | A exclusão no app é imediata; a página web promete até 30 dias |
| Exclusão parcial (apagar só alguns dados sem apagar a conta)? | **Sim**: revogar consentimentos (`POST /privacy/revoke-all-consents`, `consents.tsx`) interrompe o compartilhamento; as posições expiram em 30 dias (`retentionService`) | — |
| Exportação de dados | Disponível: `POST /privacy/export` (`privacyService.exportData`) — não é pergunta do formulário, mas sustenta a política | — |
| Prática de segurança: revisão independente (MASA)? | **Não** | Sem auditoria externa |
| Segue a política Families do Play? | **Não** — público 18+ (responsáveis); a criança é usuária gerida | readiness R3 — decisão pendente, consultar suporte da Play |
| O app é usado por crianças? | Declarar público-alvo **18+**; o app tem modo criança gerido por responsável | readiness R3 |
| Dados para publicidade / venda | **Não**: sem SDK de anúncios; nada é vendido | `apps/mobile/package.json` |

---

## 3. Propósitos — resumo para marcar no Console

- **Funcionalidade do app**: localização, nome, e-mail, ID, saúde (idoso), fotos, apps instalados/uso (criança), conteúdo, ID de dispositivo/push, diagnósticos.
- **Gerenciamento de conta**: nome, e-mail, ID do usuário.
- **Comunicações do desenvolvedor**: e-mail (redefinição de senha; contato do site é pelo site, fora do app).
- **Segurança, prevenção de fraude e conformidade**: IP/data-hora (Marco Civil), SOS, antifurto, ano de nascimento (menor × adulto).
- **Publicidade/marketing, análise, personalização**: **nenhum**.

Prestadores de serviço a citar na política (não são "compartilhamento"): Microsoft Azure (API e banco), Firebase Cloud Messaging
(push), Google Maps Platform (mapas), Azure Communication Services (e-mail transacional, quando configurado).

---

## 4. Pendências e decisões que afetam estas respostas

| # | Pendência | Por que importa |
|---|---|---|
| **P1** | `parentalService.CHILD_ROLES = {child, member}` — o responsável pode aplicar política (bloqueio de apps, uso, apps instalados) também a um adulto de papel `member`. Não é localização, mas é monitoramento de adulto e a política de stalkerware só admite menor. **Não alterei** (decisão de produto): sugestão é restringir ao papel `child` (e menor declarado) | Se persistir, "apps instalados"/"uso" não podem ser declarados como "só de criança" |
| **P2** | `POST /privacy/revoke-all-consents` também revoga o consentimento **parental** da criança (`family_consents`) quando chamado pela própria criança — contorna D11 (criança não desliga a localização) | Integridade do consentimento parental; não afeta a conformidade de adulto |
| **P3** | Presença (online/offline e "visto por último") de um adulto que **não** compartilha continua visível aos outros membros (`getFamilyMap`, `getFamilyDevices`, `GET /families/members`); coordenadas, rótulo de lugar e bateria não | Decidir se "visto por último" conta como dado de localização no formulário/política |
| **P4** | Retenção, contato do site e e-mail transacional dependem de configuração de produção (`ACS_CONNECTION_STRING`, `CONTACT_TO`) | Política de privacidade deve listar o prestador |
| **P5** | URL web de exclusão de conta e política de privacidade pública (B2) | Campos obrigatórios do formulário |
| **P6** | Idade só por ano de nascimento (ano civil): quem faz 18 anos antes do fim do ano é tratado como adulto até 12 meses antes (falha para o lado seguro) | Documentar na política |
