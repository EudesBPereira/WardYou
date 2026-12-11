# WardYou na Apple App Store -- auditoria de prontidao

> Data: 2026-12-11. Escopo: auditoria somente-leitura (nenhum codigo/config alterado).
> Base: `apps/mobile/app.config.ts`, `apps/mobile/modules/app-block/`, `apps/api`, `docs/launch/02-lojas.md`
> (checklist Apple AP-01..AP-15 de 2026-12-06, aqui reverificado e ampliado) e documentacao da Apple
> consultada em 2026-12-11 (links na secao 7).
> Convencao: **[verificado]** = lido no codigo ou na pagina oficial da Apple hoje; **[inferido]** = deducao
> a partir da arquitetura conhecida das APIs da Apple ou de relatos de foruns; **[nao verificado]** = nao deu para confirmar.
> Status: **pronto** / **falta** / **bloqueante**.

---

## 1. Resumo executivo

**Veredito: NO-GO para publicar o WardYou "como esta" no iOS. GO condicional para um iOS reduzido
("Familia e Seguranca") como fase 2, estimado em 5 a 8 semanas de calendario** (boa parte e espera de
terceiros: conta Apple, Mac/EAS, revisao).

Hoje **nao existe um produto iOS**. Existe uma *configuracao* iOS minima no `app.config.ts` (bundle id,
Universal Links, 3 background modes) e codigo JS que cai em no-op no iOS. Nunca houve build iOS: nao ha
pasta `ios/`, `eas.json`, `GoogleService-Info.plist`, entitlements, nem teste em iPhone. [verificado]

O diferencial tecnico do produto (controle parental por AccessibilityService, UsageStats, overlay,
Device Admin, antifurto nativo com acelerometro + sirene + boot receivers) **e Android-only e nao tem
equivalente tecnico no iOS**. O modulo `app-block` declara `"platforms": ["android"]` em
`expo-module.config.json` e `index.ts` (usado no iOS) devolve no-op/`false`/`[]` em tudo. No iOS o
controle parental e outro produto (Screen Time API) e depende de um entitlement que a Apple libera
manualmente.

### Principais bloqueadores (ordem de ataque)

1. **Sem conta/infra de build iOS.** O build local e Windows; a Apple exige binario feito com Xcode 26 / SDK
   iOS 26 desde 28/04/2026. Precisa de Mac ou EAS Build + Apple Developer Program (de preferencia conta de
   organizacao). `eas.json` nao existe. [verificado]
2. **Push nao funciona no iOS (achado novo, nao estava no checklist anterior).** O app pega o token
   *nativo* (`getDevicePushTokenAsync` = token **APNs** no iOS, conforme a doc do Expo) e a API envia
   **somente via FCM HTTP v1** com esse token, sem bloco `apns` (`apps/api/src/lib/fcm.ts`). O FCM nao
   entrega a token APNs cru; a resposta cai em `"invalid-token"` e a API entao **zera o `PushToken` do
   aparelho** (`apps/api/src/services/pushService.ts:26-28`). Sem push nao ha SOS para a familia, nem
   lembrete de remedio, nem alerta de zona. [verificado no codigo]
3. **Sign in with Apple (4.8).** Obrigatorio se o login Google for oferecido. Hoje o botao Google fica
   escondido por flag (`EXPO_PUBLIC_GOOGLE_LOGIN_ENABLED`, padrao desligada), entao **da para submeter so
   com e-mail/senha** e cair na excecao "conta propria", desde que a flag continue desligada no iOS. [verificado]
4. **Escopo funcional / 4.2 / 2.3.** Sem controle parental, antifurto real e modo crianca com enforcement, o
   app so e defensavel se for descrito como "familia + localizacao + SOS + idoso" e com as telas
   Android-only escondidas. Hoje o gate por plataforma e **parcial** (varios `Platform.OS === "android"`,
   mas nao ha esconder sistematico do modo crianca/antifurto no iOS). [verificado]
5. **Strings de permissao** de localizacao em ingles, genericas ("viagens e emergencias") e desatualizadas
   frente ao rastreamento de presenca 24h: a Apple rejeita texto vago ou que nao descreve o uso real (5.1.1/5.1.5).
6. **Politica de privacidade publica + rotulos de privacidade + privacy manifest**: faltam.
7. **Falsa sensacao de seguranca**: um iPhone de crianca pareado ficaria sem nenhuma protecao parental. Precisa
   de aviso explicito ao responsavel (mesma logica da regra do card de protecao do CLAUDE.md).

### O que NAO e bloqueio
- **ATT: nao ha rastreamento.** Nenhum SDK de anuncios/analytics/crash de terceiros em
  `apps/mobile/package.json` nem `apps/api/package.json` (busca feita). Nao incluir
  `NSUserTrackingUsageDescription`; rotulo "nao rastreia". Revalidar se entrar Sentry/Crashlytics/analytics.
- **Exclusao de conta (5.1.1(v)) ja existe de verdade**: `DELETE /api/v1/.../account` (`routes/privacy.ts:31`) +
  `accountDeletionService.ts` e tela no app. Falta so validar a UX no iOS (e revogar token SIWA se houver SIWA).
- **Categoria Kids (1.3): nao usar.** O publico e o responsavel.
- Acelerometro cru (`expo-sensors`) nao pede `NSMotionUsageDescription` no iOS (so pedometro/atividade) [inferido]; confirmar no 1o build.

---

## 2. Existe build iOS? Configuracao atual

| Item | Status | Evidencia | O que fazer |
|---|---|---|---|
| `ios.bundleIdentifier` | pronto | `app.config.ts:20` = `com.wardyou.app` | -- |
| Pasta `ios/` (prebuild) | falta | so existe `apps/mobile/android/` | `expo prebuild --platform ios` em Mac/EAS e corrigir |
| `eas.json` / EAS Build | falta | nao existe; CLAUDE.md: Android local, "sem EAS" | Criar profile iOS ou usar Mac |
| Mac / Xcode 26 / SDK iOS 26 | bloqueante | build so Windows; Apple exige Xcode 26 desde 28/04/2026 e alvo iOS >= 13 desde 09/09/2026 | EAS Build (nuvem) e a via mais curta |
| Conta Apple Developer / App Store Connect | falta | nenhum Team ID no repo (AASA com placeholder, `docs/deeplinks/README.md`) | Fundador: inscrever (org, D-U-N-S/CNPJ) |
| Universal Links | falta | `associatedDomains: applinks:app.wardyou.com` (`:23`); AASA nao hospedada | Hospedar AASA com Team ID |
| Maps iOS | falta (conferir) | `ios.config.googleMapsApiKey` de `GOOGLE_MAPS_IOS_KEY` (`:7,24`); valor e restricao nao verificados | Chave restrita ao bundle id |
| `UIBackgroundModes` | falta | `["location","fetch","audio"]` (`:27`); nao ha `remote-notification` | Remover `fetch` e `audio`, manter `location` (ver 2.5.4) |
| Usage string de localizacao | falta | `expo-location`: Always e WhenInUse com **o mesmo texto em ingles**, "...during trips and emergencies" (`:110-113`) | Reescrever nos 4 idiomas (InfoPlist.strings) |
| Face ID string | falta | `faceIDPermission` em portugues (`:75`); demais em ingles | Padronizar/localizar |
| Fotos / camera / microfone | falta | `photosPermission` em ingles; camera e microfone nao desligados explicitamente (AP-08 do doc 02) | `cameraPermission:false`, `microphonePermission:false`; texto localizado |
| Motion / Tracking / outras strings | pronto | nenhuma configurada; nao ha uso | Confirmar no 1o build |
| Privacy manifest | falta | sem `ios.privacyManifests` (required-reason APIs obrigatorias desde 01/05/2024) | Gerar apos 1o build, declarar categorias |
| Push no servidor | **bloqueante** | `fcm.ts` so FCM HTTP v1, payload so com bloco `android`; sem cliente APNs; sem Firebase iOS SDK | Ver abaixo |
| `supportsTablet` | falta | `true` (`:19`) -> screenshots/revisao de iPad | `false` no 1o lancamento |
| Modulo nativo iOS `app-block` | n/a | `modules/app-block` so tem `android/`; `index.ts` no-op | Ver secao 3 |

### Push: opcoes
- O push silencioso (`dataOnly`: `trip-resume`, `parental-sync`) que acorda a tarefa headless
  (`pushBackgroundTask.native.ts`) exige `content-available:1` + `apns-push-type: background` +
  `remote-notification`, e o iOS **nao entrega** push silencioso a app encerrado pelo usuario e o limita por
  orcamento [inferido, conhecimento da plataforma]. **Nao depender dele** como no Android.
- Canais Android (`wardyou_sos_v2`) nao existem no iOS; o equivalente e `interruptionLevel`
  (`timeSensitive` / `critical`) por notificacao.
- **Opcao A (recomendada):** emissor **APNs HTTP/2 direto** na API (chave `.p8`, topico = bundle id), escolhido
  pelo campo `Platform` do aparelho (a API ja aceita `"iOS"`, `deviceService.ts:26`). Sem SDK novo no app. ~2-4 dias.
- **Opcao B:** Firebase iOS SDK (`@react-native-firebase/messaging`) + chave APNs no Firebase, mantendo o FCM. Mais peso e mais config nativa.
- Ambas so se validam em **iPhone real**.

---

## 3. Funcionalidade iOS, recurso a recurso

| Recurso WardYou | Android hoje | iOS | Notas |
|---|---|---|---|
| Cadastro e-mail/senha, familia, papeis | ok | **funciona** | JS puro; testar teclado/safe area no iPhone |
| Login Google | oculto por flag | so com SIWA (4.8) | ver secao 4 |
| Mapa da familia | ok | **funciona** | precisa chave Maps iOS |
| Localizacao em segundo plano (presenca 24h, trajetos) | `expo-location` + FGS | **degrada** | Possivel com **Always** + `UIBackgroundModes: location` + indicador azul (`showsBackgroundLocationIndicator: true` ja no codigo). Diferencas: usuario pode escolher "While Using"/"Allow Once" e o iOS volta a perguntar; **se o usuario encerra o app a forca, a entrega para ate abrir de novo** [inferido, Core Location]; atualizacao continua nao relanca o app apos encerramento pelo sistema -> para isso `startMonitoringSignificantLocationChanges` (exige Always, ~centenas de metros) ou regioes; o `expo-location` nao expoe significant-change -> modulo Swift pequeno. Nao ha isencao de bateria/autostart. |
| Zonas com push de entrada/saida | servidor calcula | **degrada** | depende da posicao chegar ao servidor + APNs; regioes nativas (`CLCircularRegion`, ate 20) seriam alternativa |
| Trajetos / viagem segura | ok | **degrada** | mesma ressalva; `trip-resume` por push silencioso nao e confiavel |
| SOS manual (segurar botao -> push familia) | ok | **funciona** (com APNs) | Respeita silencioso/Nao Perturbar; `timeSensitive` fura Foco; so **Critical Alert** fura silencio e volume |
| SOS antifurto nativo (servico -> API sem JS) | ok | **impossivel** | sem servico em primeiro plano, sem boot receiver; sensor nao roda com app suspenso |
| Antifurto: travar tela (Device Admin) | ok | **impossivel** | nao ha API publica; `lockScreen()` ja retorna false no stub |
| Antifurto: deteccao por acelerometro | servico nativo | **degrada a inutil** | `useRushDetection` no iOS e **so primeiro plano** (comentario do proprio arquivo); com tela apagada/no bolso nao detecta, justo o caso de furto |
| Antifurto: sirene alta | STREAM_ALARM no maximo | **impossivel de forma robusta** | `AVAudioSession playback` toca com a chave de silencio, mas **nao controla o volume do sistema** e so com o app vivo. Contornar silencio a partir de push exige **Critical Alerts** (entitlement sob pedido). Nao prometer sirene no iOS |
| Bloqueio de apps (AccessibilityService + overlay) | ok | **impossivel** (so via Screen Time API) | stub: `canDrawOverlays()`/`hasUsageAccess()` = false |
| Tempo de uso por app (UsageStats) -> servidor | ok | **impossivel no formato atual** | tokens opacos; relatorio so no aparelho (extensao `DeviceActivityReport`) |
| Lista de apps instalados / alerta de app novo | ok | **impossivel** | nao ha API publica |
| Filtro de sites / SafeSearch | AccessibilityService | **parcial, so via ManagedSettings** | exige FamilyControls `.child` |
| Tarefas e recompensas (credito de tempo de tela) | ok | **degrada** | tarefas/aprovacao funcionam; o credito so tem efeito com enforcement (fase 3) |
| Modo idoso: remedio + check-in | push do servidor (`scheduler.ts`) | **funciona** (com APNs) | lembretes sao push do servidor; nao ha `scheduleNotificationAsync` [verificado]. Adicionar notificacao local agendada como redundancia. Dado de saude -> rotulo "Saude" |
| Biometria (Face ID) | ok | **funciona** | string presente |
| Exclusao de conta | ok | **funciona** | validar UX |
| Deep links | ok | **funciona** apos AASA | |

### Screen Time API (FamilyControls): o que o WardYou teria que construir (fase 3)

Frameworks: `FamilyControls` (autorizacao e `FamilyActivityPicker`), `ManagedSettings` (escudos/bloqueio),
`DeviceActivity` (agenda, limites, relatorio).

- **Entitlement `com.apple.developer.family-controls`.** Desenvolvimento e distribuicao sao pedidos separados; a
  distribuicao (App Store/TestFlight) e pedida manualmente em
  <https://developer.apple.com/contact/request/family-controls-distribution>. Nos foruns oficiais (2026) os
  prazos relatados vao de **dias a mais de um mes**, com varios pedidos "Submitted" ha 2+ semanas e
  suporte sem resposta [relatos de desenvolvedores, sem SLA oficial]. Respostas atribuidas a staff nesses
  foruns dizem que, aprovado, o entitlement vale para o Team (sem pedir por bundle id) [forum]. A pagina
  oficial `Requesting the Family Controls entitlement` nao renderizou aqui.
- **Autorizacao `.child`** via **Compartilhamento Familiar** do iCloud: a crianca precisa estar no grupo
  Family Sharing da familia; `.individual` e para o proprio usuario. O pareamento "app unico + codigo" do
  WardYou passa a conviver com um vinculo real da Apple.
- **Extensoes Swift** (targets de App Extension): `DeviceActivityMonitor`, `ShieldConfiguration`,
  `ShieldAction` e `DeviceActivityReport`. Prebuild do Expo nao cria extensoes sozinho (plugin proprio ou `expo-apple-targets`).
- **Limites que redefinem o produto** [inferido da arquitetura da API]: o responsavel escolhe apps no
  `FamilyActivityPicker` e o app recebe **tokens opacos**; nao le nomes, minutos por app nem URLs; nao envia a
  lista ao servidor; nao trava a tela; impedir desinstalar so com `.child` ativo.
- **Diretrizes**: 2.5.1 (so APIs publicas) e 5.1.1/5.1.2/5.1.4 (dados de menores). 5.5 (MDM so para empresas e, "in limited cases, companies using MDM for parental control") nao se aplica a Screen Time, mas e o que **impede** substituir isso por MDM proprio; 5.4 (VPN so por organizacao, sem dados a terceiros) impede "filtro web por VPN".
- **Esforco**: 6-10 semanas de 1 dev iOS/Swift + backend, fora a espera do entitlement.
  **Recomendacao: pedir o entitlement agora**, em paralelo, so para nao ficar na fila depois.

### Critical Alerts e SOS
Entitlement separado (`com.apple.developer.usernotifications.critical-alerts`), pedido por formulario, avaliado a mao e
normalmente concedido a saude/seguranca/emergencia; prazos de semanas, sem SLA [foruns/guia de terceiros;
sem pagina oficial lida]. Sem ele, usar `interruptionLevel: timeSensitive` (fura Foco, **nao** a chave de
silencio). O Expo SDK 56 expoe `InterruptionLevel.critical` e `allowCriticalAlerts` [verificado na doc Expo].

---

## 4. Riscos nas App Review Guidelines (versao de 16/10/2026)

| Diretriz | Risco no WardYou | Status | Evidencia | O que fazer |
|---|---|---|---|---|
| **4.8 Login Services** | Login social na conta principal exige opcao equivalente (nome/e-mail, e-mail privado, sem rastreio publicitario = SIWA). Excecao: app que usa so conta propria | **bloqueante se Google ligado** | `GoogleSignInButton.tsx` retorna `null` sem `EXPO_PUBLIC_GOOGLE_LOGIN_ENABLED`; usado em `login.tsx` e `register.tsx` | A: Google desligado no iOS (so e-mail/senha). B: SIWA (`expo-apple-authentication`, validar identity token na API, colunas/identidade nova no banco legado, revogar token na exclusao): ~1 semana |
| **5.1.1(v) Exclusao de conta** | Iniciar exclusao no app, apagar conta e dados, sem exigir e-mail/telefone; avisar prazo | pronto (validar) | `routes/privacy.ts:31`, `accountDeletionService.ts`, `features/privacy/deleteAccount.ts` | Conferir texto de prazo/confirmacao; revogar token SIWA se B |
| **5.1.1(i) Politica de privacidade** | Link no App Store Connect e dentro do app | falta | `docs/legal/politica-de-privacidade.md` existe; URL publica e link in-app nao verificados | Publicar em URL e linkar em Ajustes e no cadastro |
| **5.1.1 / 5.1.2 coleta e uso** | Localizacao precisa, contato, foto, **saude (remedios)**, SOS, dados de menores; nao repropor dados sem consentimento | falta | tipos de dado conforme `docs/launch/02-lojas.md` GP-32/AP-09 | Rotulos: Localizacao precisa, Contato (nome, e-mail, telefone), Conteudo do usuario (foto), Identificadores (user id, device id, push token), Saude (remedios/adesao), vinculados ao usuario, **sem** rastreamento |
| **5.1.1(iv) / 5.1.5 Strings e localizacao** | Uso de localizacao tem de ser diretamente relevante e descrito com verdade | falta | `app.config.ts:110-113` generica/ingles; app rastreia 24h (`presenceLocationTracking.native.ts`) | Reescrever (pt/en/es/fr): posicao compartilhada **com a familia, inclusive com o app fechado**, desligavel em Ajustes; divulgacao em destaque antes do "Always" |
| **5.1.4 Kids / 1.3 Kids Category** | Papel crianca e aparelhos de menor; Kids proibe analytics/ads de terceiros e links externos sem parental gate | falta (decisao) | sem SDK de terceiros [verificado] | **Nao** marcar Kids; publico = responsavel; manter sem SDK de terceiros; links externos fora da tela da crianca ou atras de gate; privacidade de menores (LGPD/ECA Digital) valem igual |
| **2.5.4 Background modes** | Modos devem ter uso real | falta | `["location","fetch","audio"]`; unico `registerTaskAsync` e o de push (`pushBackgroundTask.native.ts:66`); sirene iOS so toca em primeiro plano | `location`: justificavel (presenca/trajeto + indicador azul). `fetch` e `audio`: **remover** [inferido: sem uso real]. `remote-notification` so se usar push silencioso |
| **5.4 VPN / 5.5 MDM** | Nao ha VPN nem MDM no WardYou | pronto | busca no codigo | Nao introduzir NEVPN/MDM para filtro web; 5.4 exige organizacao e proibe dados a terceiros; 5.5 limita MDM |
| **4.2 Minimum Functionality** | Maioria das features Android-only + UI com telas mortas -> 4.2/2.1/2.3 | falta | `index.ts` no-op; gate parcial | Esconder por plataforma; metadados e screenshots so do que existe; notas ao revisor. O escopo "familia+localizacao+SOS+idoso+tarefas" tem valor proprio |
| **2.1 / 2.3 Completude e metadados** | Placeholder "Premium em breve"; descricao que prometa bloqueio/antifurto; revisor nao consegue testar pareamento | falta | card Premium em `settings.tsx` (AP-12) | Esconder Premium; descricao sem bloqueio/antifurto; **conta demo pre-populada** (responsavel + idoso) e notas detalhadas (2.3.1: descricoes genericas sao rejeitadas) |
| **3.1.1 IAP** | Assinatura futura | futuro | -- | StoreKit/RevenueCat; sem link para Stripe no app |
| **ATT** | Nao ha rastreamento | pronto | sem SDK ads/analytics; `facebookAppId` em `env.ts` e config de OAuth, sem SDK | Sem `NSUserTrackingUsageDescription`; revalidar se entrar analytics/crash |
| **Privacy manifest** | Obrigatorio para required-reason APIs (inclui SDKs) | falta | sem `ios.privacyManifests` | 1o build, ler avisos ITMS-91053, declarar |
| **Classificacao etaria** | Questionario novo obrigatorio (desde 31/01/2026) | falta | upcoming-requirements | Responder honestamente (2.3.6) |
| **Monitoramento de pessoas (adultos)** | Apple trata com seriedade (nao li regra especifica hoje); o produto ja foi redesenhado com consentimento do adulto | a validar | SUMMARY (rodada 2026-12-06) | Garantir que consentimento e divulgacao aparecam tambem no iOS |

---

## 5. Checklist consolidado

| Item | Status | Evidencia | O que fazer |
|---|---|---|---|
| Conta Apple Developer (org) + App Store Connect | bloqueante | sem Team ID | Fundador inscreve (D-U-N-S/CNPJ), US$ 99/ano |
| Mac ou EAS Build + `eas.json` | bloqueante | build so Windows | Criar profile iOS / usar EAS |
| Prebuild/build iOS compila (RN 0.85 + modulos) | falta | `ios/` nao existe; modulo `app-block` e `platforms:["android"]` (autolinking ignora, bom) | Rodar 1o prebuild e corrigir |
| Push iOS (APNs) | bloqueante | `fcm.ts` so FCM; token APNs; PushToken e zerado em erro | Emissor APNs na API (A) ou Firebase iOS (B); `aps-environment`; teste em aparelho |
| Push silencioso confiavel | impossivel | iOS nao entrega com app encerrado | Nao depender |
| `UIBackgroundModes` limpo | falta | `location,fetch,audio` | Remover `fetch`/`audio` |
| Localizacao Always (fluxo + strings + relancamento) | falta | strings genericas | 4 idiomas, divulgacao previa, tratar downgrade, avaliar significant-change |
| SIWA ou Google oculto no iOS | falta | flag desligada por padrao | Decidir A ou B |
| Exclusao de conta | pronto | `DELETE /account` | Validar UX iOS |
| Politica de privacidade (URL + link in-app) | falta | doc existe | Publicar e linkar |
| Rotulos de privacidade | falta | -- | Preencher (secao 4) |
| Privacy manifest | falta | -- | Gerar apos 1o build |
| Esconder UI Android-only no iOS + aviso "crianca sem protecao no iOS" | falta | gate parcial | Flag por plataforma |
| Metadados honestos, conta demo, notas ao revisor | falta | -- | Preparar |
| `supportsTablet` | falta | `true` | `false` |
| Universal Links (AASA) | falta | TEAMID placeholder | Hospedar com Team ID |
| Chave Maps iOS | falta | valor nao verificado | Restringir ao bundle id |
| Entitlement Family Controls (distribuicao) | falta (fase 3) | nenhum pedido | Pedir agora |
| Critical Alerts | falta (opcional) | -- | Pedir se SOS furando silencio for prioridade |
| Categoria / idade | falta | -- | Estilo de vida/Utilidades; nao Kids; questionario novo |
| ATT | pronto | sem tracking | Nenhuma acao |
| IAP / Premium | futuro | card placeholder | Esconder card |
| Testes em iPhone real | bloqueante | zero | >= 1 aparelho (push e background location nao validam no simulador) |

---

## 6. Recomendacao: escopo MVP do iOS

### iOS 1.0 -- "WardYou Familia & Seguranca"
**Entra:** cadastro e-mail/senha (Google oculto ou SIWA), familia com papeis (responsavel, adulto, idoso,
viajante), mapa da familia, localizacao em segundo plano (Always + indicador azul), trajetos/viagem segura, zonas
com push, **SOS manual** com push `timeSensitive` (Critical Alert depois), **modo idoso** (remedio e check-in por
push com notificacao local como reforco), tarefas e aprovacao (sem credito de tempo de tela), biometria,
exclusao de conta, consentimentos.

**Fica Android-only (dizer na loja e esconder no iOS):** bloqueio de apps/sites, tempo de uso por app, alerta
de app novo, antifurto (sensor, sirene, travar tela), credito de tempo de tela, modo crianca com enforcement,
diagnostico de protecao Android. Ao parear um iPhone de crianca, mostrar aviso claro ao responsavel de que o
controle de apps ainda nao existe no iPhone, para nao criar falsa sensacao de protecao.

**Fase 3 (opcional):** Screen Time / FamilyControls, so depois do entitlement de distribuicao.

### Esforco aproximado (1 dev React Native)
| Etapa | Esforco |
|---|---|
| Conta Apple (org), EAS/Mac, 1o prebuild iOS, corrigir build | 3-5 dias (+ ate ~2 semanas de espera da conta) |
| APNs na API (emissor, escolha por plataforma, `interruptionLevel`, testes) | 2-4 dias |
| Gate por plataforma na UI + aviso de crianca sem protecao | 3-5 dias |
| Location Always: fluxo, strings i18n, divulgacao, significant-change (Swift pequeno) | 4-7 dias |
| SIWA (opcional) ou so e-mail/senha | ~5 dias / 0 |
| Privacy manifest, rotulos, politica, metadados, screenshots, conta demo | 3-5 dias |
| QA em iPhone real + 1-2 ciclos de revisao | 1-2 semanas |
| **Total sem FamilyControls** | **~5-8 semanas de calendario** |
| Fase 3 FamilyControls (Swift + 3 extensoes + backend + QA) | +6-10 semanas, + espera do entitlement |

### Ordem recomendada
1. Fundador: conta Apple (org); **pedir ja** Family Controls (distribuicao) e, se quiser, Critical Alerts.
2. Decidir: Google oculto no iOS 1.0 (recomendado) em vez de SIWA.
3. EAS/Mac + 1o build; APNs na API (maior risco tecnico).
4. Esconder Android-only, reescrever strings/rotulos, privacy manifest.
5. TestFlight interno, depois externo, depois submissao com notas ao revisor.

### Riscos de reprovacao a vigiar
- Descricao/screenshots mencionando bloqueio de apps ou antifurto (2.3).
- Telas mortas no iOS (4.2/2.1).
- Pedido de localizacao Always sem justificativa clara ou com texto vago (5.1.1/5.1.5).
- Link de privacidade ausente (5.1.1(i)) ou exclusao de conta que exija e-mail (5.1.1(v)).
- Revisor sem como testar pareamento familia/idoso (2.1): conta demo pre-populada.

---

## 7. Fontes (acesso em 2026-12-11)

- App Review Guidelines (atualizadas em 16/10/2026): <https://developer.apple.com/app-store/review/guidelines/> (lidas: 1.3, 2.1, 2.3, 2.5.1, 2.5.4, 4.2, 4.8, 5.1.1, 5.1.2, 5.1.4, 5.1.5, 5.4, 5.5)
- Exclusao de conta e revogacao SIWA: <https://developer.apple.com/support/offering-account-deletion-in-your-app/>
- Requisitos (Xcode 26, iOS >= 13, classificacao etaria, privacy manifest, ATT): <https://developer.apple.com/news/upcoming-requirements/>
- Expo notifications (token nativo = APNs no iOS; `InterruptionLevel`, `allowCriticalAlerts`): <https://docs.expo.dev/versions/v56.0.0/sdk/notifications/>
- Family Controls (paginas nao renderizaram; resumo por conhecimento previo): <https://developer.apple.com/documentation/familycontrols>, <https://developer.apple.com/documentation/familycontrols/requesting-the-family-controls-entitlement>
- Pedido do entitlement e relatos de prazo (foruns): <https://developer.apple.com/forums/thread/809190>, <https://developer.apple.com/forums/thread/826340>, <https://developer.apple.com/forums/thread/826427>, <https://developer.apple.com/forums/thread/818553>
- Critical Alerts (foruns): <https://developer.apple.com/forums/thread/794822>, <https://developer.apple.com/forums/thread/792320>
- Core Location em segundo plano (pagina nao renderizou; conhecimento previo): <https://developer.apple.com/documentation/corelocation/handling-location-updates-in-the-background>
- Auditoria interna anterior: `docs/launch/02-lojas.md` (secao 3, AP-01..AP-15) e `docs/launch/00-PLANO-DE-LANCAMENTO.md`.

### Nao verificado nesta rodada
Texto oficial de FamilyControls, Critical Alerts e Core Location (paginas nao carregaram); se o prebuild iOS compila (nunca
rodado); valor e restricao da chave Maps iOS; URL publica da politica; se o botao Google estara desligado nos builds iOS
(depende da env). Nenhum build, adb, deploy ou comando git de escrita foi executado.
