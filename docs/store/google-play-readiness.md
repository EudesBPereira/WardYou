# WardYou na Google Play — auditoria de prontidão

> Data: **2026-12-11**. App `com.wardyou.app` (Expo SDK 56, Android). Esta auditoria **confere o estado
> atual do código e do binário** contra a política vigente da Play (páginas abertas hoje). Ela
> **complementa e atualiza** a rodada de 2026-12-06 em [docs/launch/02-lojas.md](../launch/02-lojas.md)
> (a maioria dos bloqueadores de código daquela rodada já foi corrigida; os que restam são de conta,
> publicação e declaração) e os textos prontos de [02b-play-console-rascunhos.md](../launch/02b-play-console-rascunhos.md).
>
> **Convenção:** **[verificado]** = li no código, no manifesto mesclado ou na página oficial hoje.
> **[inferido]** = conclusão minha, não escrita pela política. **[não verificável aqui]** = depende do
> Console, de um aparelho ou de uma decisão sua.
>
> **Binário analisado:** manifesto mesclado de release gerado em 2026-12-11 20:38
> (`apps/mobile/android/app/build/intermediates/merged_manifests/release/processReleaseManifest/AndroidManifest.xml`)
> e `app-release.apk` do mesmo horário (arm64, assinado com o debug keystore, **só teste**). Nenhum build novo foi gerado,
> nenhum aparelho tocado, nada publicado.

---

## 1. Resumo executivo

### Veredito: **NO-GO hoje** — o app é publicável, mas **não submetível** neste momento

O produto se enquadra no que a Play aceita (controle parental declarado + localização familiar +
antifurto), e o código já resolveu quase tudo que dependia de engenharia: divulgação em destaque,
`isMonitoringTool`, exclusão de conta real, remoção de `QUERY_ALL_PACKAGES`/microfone/câmera, `targetSdk 36`,
libs nativas de 16 KB, mecanismo de assinatura e de `versionCode`. **O que impede a submissão agora é
fora do código**: não há chave de upload, política de privacidade e página de exclusão **não estão no ar**,
não existe API de produção para o revisor testar, e as declarações do Console e os vídeos ainda não foram feitos.

### Bloqueadores (em ordem de ataque)

| # | Bloqueador | Por que bloqueia | Quem destrava |
|---|---|---|---|
| **B1** | **Não existe upload key** (`apps/mobile/android-signing/` só tem o README; nenhum `.jks`/`keystore.properties`) | Sem ela o `bundleRelease` **falha de propósito**; o APK atual é assinado com o debug keystore, que a Play recusa | Fundador: rodar `scripts/create-upload-key.ps1` e guardar o backup |
| **B2** | **Política de privacidade e página de exclusão de conta não estão publicadas**. `wardyou.com` **não resolve no DNS** (`getaddrinfo ENOTFOUND wardyou.com`, hoje). A política em `docs/legal/` tem **26 `[PREENCHER]` e 17 `[CONDICIONADO]`** e `site.config.json` tem razão social/CNPJ/endereço vazios | A Play exige URL pública da política (campo do Console **e** dentro do app) e **link web de exclusão de conta**; sem isso a submissão trava no Data safety | Fundador: registrar/apontar o domínio, dados da empresa, revisão do advogado; depois publicar o site (`apps/website`, já tem `dist/` com `/politica-de-privacidade/` e `/excluir-conta/`) |
| **B3** | **Não há backend de produção para o revisor**: `api.wardyou.com` não resolve; o app de teste aponta ao QA (`EXPO_PUBLIC_API_BASE_URL=https://wardyou-qa-api...`), que o SUMMARY registra como indisponível (token do `az` revogado). O `build-aab.ps1` **recusa** gerar AAB que não aponte para `https://api.wardyou.com` | O revisor da Play precisa logar e ver o app funcionando (e a declaração de localização/acessibilidade exige credenciais de teste que funcionem) | Fundador: `az login` + `deploy-prod.ps1` ([docs/launch/impl/D-producao.md](../launch/impl/D-producao.md)) |
| **B4** | **Conta de desenvolvedor Play** não definida/criada (tipo, identidade) | Conta **pessoal** criada após 13/11/2023 exige **teste fechado com ≥12 testadores por ≥14 dias seguidos** antes de pedir produção (§2.1) | Fundador: decidir pessoal × organização hoje; se pessoal, recrutar os testadores agora |
| **B5** | **Declarações do Console + vídeos não produzidos**: AccessibilityService, localização em segundo plano, 3× FGS `specialUse` + `location`, tela cheia | Cada uma é bloqueio de revisão; os vídeos precisam ser gravados **no AAB real** instalado pela trilha interna (depende de B1/B3/B4) | Fundador/QA com os textos de 02b |

### Riscos altos que não bloqueiam a submissão, mas podem derrubar a revisão

1. **Geofencing deixa de ser caso de uso aprovado de foreground service** (política de abril/2026; prazo **2027-01-27**).
   O app roda um FGS `location` 24 h (`presenceLocationTracking`) cujo benefício declarado inclui "alertas de zona".
   Ver §4, item R1.
2. **Rastreamento de adultos** (política de stalkerware: *"cannot be used to track anyone else (a spouse, for example) even with their knowledge and permission"*).
   O consentimento deixou de ser ligado por padrão (corrigido), mas a **ficha da loja e o fluxo precisam ser de "compartilhar a própria localização"**, nunca "monitorar adulto". Ver R2.
3. **Público-alvo**: a criança instala o app. A página de Families **não** trata de app parental; recomendação é declarar 18+ (responsáveis) — **sem confirmação oficial**, risco real. Ver R3.
4. **R8/minify desligado**: o APK tem **53 MB de DEX**; a política de otimização de DEX (**prazo 2027-02-15**) exige ≥25 % de cobertura para apps com >10 MB de DEX. Ver R4.

### O que já está pronto (resumo)

`targetSdk 36` · libs nativas 16 KB (ELF e zip) · `isMonitoringTool=child_monitoring` · sem `QUERY_ALL_PACKAGES`,
`RECORD_AUDIO`, `CAMERA`, `ACTIVITY_RECOGNITION`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK` · divulgações em destaque
no app (acessibilidade, acesso de uso, localização em segundo plano, Device Admin parental e do antifurto, push, localização) ·
exclusão de conta real no app (`DELETE /privacy/account`) · aceite de Termos/idade no cadastro (inclui Google) ·
mecanismo de assinatura/AAB/`versionCode` · card Premium escondido · aviso persistente de proteção · textos de loja e de Data safety em rascunho.

---

## 2. Checklist

Legenda: **pronto** = verificado hoje · **falta** = trabalho identificado, sem decisão polêmica · **bloqueante** = impede submissão/aprovação.

### 2.1 Conta, build e release

| Item | Status | Evidência | O que fazer |
|---|---|---|---|
| **AAB (não APK)** para app novo | **falta** (mecanismo pronto) | `apps/mobile/scripts/build-aab.ps1` gera `app-release.aab`, ABIs `arm64-v8a,armeabi-v7a`, recusa API não-prod e debug keystore. Política: [Android App Bundle](https://developer.android.com/guide/app-bundle) | Rodar o script depois de B1 e B3. O `android/` atual está no estado de **teste com API local** (manifesto tem `networkSecurityConfig=@xml/wardyou_local_api_network`; o script recusa) → rodar `npx expo prebuild --platform android --no-install` **sem** `WARDYOU_LOCAL_API` e apagar `android/app/.cxx` |
| **Assinatura de release / upload key** | **bloqueante (B1)** | `apps/mobile/android-signing/` só tem `README.md` [verificado]. `android/app/build.gradle` (gerado por `plugins/withReleaseSigning.js`): `assembleRelease` cai no debug keystore com WARNING; `bundleRelease` **lança GradleException** sem a chave. [Assinatura de apps](https://developer.android.com/studio/publish/app-signing): a Play não aceita certificado de debug | `powershell -File apps/mobile/scripts/create-upload-key.ps1`; backup em cofre + cópia offline; **eu não criei chave** (decisão sua) |
| **Play App Signing** | **falta** (config do Console) | Padrão para app novo; [D.md §2](../launch/impl/D.md) descreve o passo a passo | Ativar com chave gerada pelo Google ao criar o app |
| **Fingerprints após o 1º upload** (Maps, `assetlinks.json`, Firebase) | **falta** | `docs/deeplinks/.well-known/assetlinks.json` só tem o SHA-256 do **debug**; chave do Maps está em claro no manifesto (`com.google.android.geo.API_KEY`) — chave de API Android é pública no APK por natureza, **precisa estar restrita** por pacote+SHA-1 [não verificável aqui] | Depois do 1º upload copiar SHA-1/SHA-256 do **app signing key** (Play Console → Integridade do app) e incluir em: restrição da chave do Maps (senão **mapa cinza** na versão da loja), `assetlinks.json`, app Android do Firebase. Roteiro em [D.md §4](../launch/impl/D.md). Rotacionar a chave do Maps legada |
| **Target SDK** | **pronto** | Manifesto mesclado: `targetSdkVersion=36`, `minSdkVersion=24`. [Target API](https://support.google.com/googleplay/android-developer/answer/11926878): novos apps e atualizações devem mirar **API 36** desde 31/08/2026 | Nada. Acompanhar o próximo degrau anualmente |
| **versionCode / versionName** | **pronto** | `app.config.ts`: `version 1.0.0`; `versionCode` = minutos UTC desde 2026-01-01 (hoje 496770 no `build.gradle`, ~4,9×10⁵, teto da Play 2,1×10⁹); `build-aab.ps1` passa `-PwardyouVersionCode` por build, sem prebuild. Manifesto: `versionCode=496770 versionName=1.0.0` | Nada a corrigir. Dois builds no mesmo minuto repetem o código (a Play recusa o 2º). Confirmar se `1.0.0` é o número público que você quer |
| **16 KB page size** | **pronto** | Conferi o APK: **23 `.so`, todos com `p_align ≥ 16384`** nos segmentos `LOAD`, e **os 23 alinhados a 16 KB no zip** (script Python próprio sobre `app-release.apk`; NDK 27.1, `extractNativeLibs=false`). Requisito: [Page sizes](https://developer.android.com/guide/practices/page-sizes) — apps que miram API 35+ devem suportar 16 KB em dispositivos **64-bit**; a partir de **2027-02-01** atualizações sem suporte são bloqueadas | Quando o AAB existir: `bundletool dump config --bundle=app-release.aab \| grep alignment` deve mostrar `PAGE_ALIGNMENT_16K`. `armeabi-v7a` (32-bit) não entra na exigência. Não conferi o RELRO por `llvm-readelf` (só `p_align`) — rodar o `check_elf_alignment` ou APK Analyzer uma vez |
| **R8/minify e otimização de DEX** | **falta** (risco, ver R4) | `android.enableMinifyInReleaseBuilds` ausente (default `false`); DEX total do APK = **53,5 MB** (6 arquivos). [Prazos de política](https://support.google.com/googleplay/android-developer/answer/12253906): "Memory and DEX code optimization", **2027-02-15**, >10 MB de DEX exige ≥25 % de cobertura de otimização/shrink/ofuscação | Decisão técnica: ligar `android.enableMinifyInReleaseBuilds=true` (via `gradle.properties` pelo plugin, pois `android/` é gerado) e **revalidar no aparelho** (reflexão do módulo `app-block`/Expo precisa de keep rules). **Não mexi**: muda o binário e precisa de teste em aparelho |
| **Conta de desenvolvedor / teste fechado** | **bloqueante (B4)** | [Requisitos de teste](https://support.google.com/googleplay/android-developer/answer/14151465): conta pessoal criada após 13/11/2023 → **12 testadores opt-in contínuos por 14 dias**, depois "Apply for production" (~7 dias de análise). A página **não** menciona isenção para contas de organização; fontes secundárias dizem que existe — **confirme no seu Console** | Decidir tipo de conta **hoje**. Cronograma realista: criar conta → 14 dias de teste → ~7 dias de análise → produção |
| **Verificação de desenvolvedor Android (Brasil)** | **falta** | [Developer verification](https://developer.android.com/developer-verification): proteções valem desde **2026-09-30** para Brasil, Indonésia, Singapura e Tailândia em dispositivos certificados; a Play registra ~99 % dos apps automaticamente ([prazos](https://support.google.com/googleplay/android-developer/answer/12253906)) | Conferir na home do Console que `com.wardyou.app` aparece registrado. APKs de teste distribuídos por Blob/Firebase podem esbarrar nisso nos aparelhos certificados — **[não confirmado]** o alcance; migrar testadores para a trilha interna da Play resolve |
| **Assets da ficha** (ícone 512, feature graphic 1024×500, 2–8 screenshots) | **falta** | Não há feature graphic nem screenshots de loja no repo [verificado em 02 GP-40] | Produzir em pt-BR; textos em 02b §6 |
| **Classificação de conteúdo (IARC)** | **falta** (Console) | Questionário no Console | Responder com honestidade: compartilhamento de localização entre usuários, chat/UGC (se houver) |

### 2.2 Permissões e declarações (manifesto final)

Base: o manifesto mesclado de 2026-12-11. **Não removi nem alterei nenhuma permissão**; a coluna "Ação" é recomendação.

| Permissão / componente | Necessária? | Declaração da Play | Status | Evidência | Ação |
|---|---|---|---|---|---|
| `BIND_ACCESSIBILITY_SERVICE` (`AppBlockAccessibilityService`, `canRetrieveWindowContent=true`, sem `isAccessibilityTool`) | Sim — bloqueio de apps e de sites (lê só a barra de endereço) | **Formulário de declaração AccessibilityService + vídeo** + divulgação em destaque ([política](https://support.google.com/googleplay/android-developer/answer/10964491)) | Divulgação **pronta**; formulário/vídeo **bloqueante (B5)** | `src/features/disclosure/flows.ts` (`requestAccessibility` → `ensureDisclosure("accessibility")`, depois guia de "Configuração restrita" no Android 13+); `locales/*.json disclosure.accessibility`; nenhum caller abre os Ajustes sem passar por ali (grep) | Declarar como **não-ferramenta** (não marcar `isAccessibilityTool`; monitoramento/controle parental está na lista dos que não se qualificam). Vídeo **com fluxo de aceite E de recusa**. A divulgação **não pode** ser substituída pela `android:description` do serviço (a política diz isso literalmente). Declarar todos os usos: app, site (barra de endereço) e, se houver aparelho de criança, trava de tela |
| `ACCESS_BACKGROUND_LOCATION` (+ `FOREGROUND_SERVICE_LOCATION`, `LocationTaskService` tipo `location`) | Sim — mapa da família, trajetos, zonas, SOS | **Declaração de localização em segundo plano + vídeo ≤30 s** ([política](https://support.google.com/googleplay/android-developer/answer/9799150)): **um só recurso**; aprovação vale para o app todo | Divulgação **pronta**; declaração/vídeo **bloqueante (B5)**; risco **R1** | `locationService.ts` (`requestLocationAlways` com divulgação `backgroundLocation` antes de `requestBackgroundPermissionsAsync`, linha ~223); texto contém "location" + "mesmo quando o app está fechado ou não está em uso" (exigência literal) | Escolher **o recurso a declarar** (ver R1). Vídeo: ação → divulgação → prompt do sistema → recurso com o app em segundo plano. Fornecer credenciais de teste válidas |
| `PACKAGE_USAGE_STATS` | Sim — tempo de tela por app no aparelho da criança | Sem formulário próprio [inferido]; regra geral de divulgação em destaque | **pronto** (divulgação) | `requestUsageAccess` → `ensureDisclosure("usageAccess")` | Declarar "Atividade no app" no Data safety |
| `QUERY_ALL_PACKAGES` | **Removida** (era o alvo de recusa) | — | **pronto** | `modules/app-block/.../AndroidManifest.xml` usa `<queries>` com LAUNCHER/HOME/DIAL/SETTINGS/IME/browsers e 5 `<package>` de gerenciadores OEM; ausente do manifesto mesclado. Política: [QUERY_ALL_PACKAGES](https://support.google.com/googleplay/android-developer/answer/9888170) | Nada. Consequência aceita: app sem ícone de launcher/IME/browser não aparece na lista do responsável |
| `SYSTEM_ALERT_WINDOW` | Sim — tela "app bloqueado" quando a acessibilidade é suprimida pela OEM | Sem formulário; a política cita só como exemplo de permissão especial concedida pelos Ajustes | **pronto** | pedido por `requestOverlayPermission` (Ajustes do sistema) em `child-setup.tsx`/`protection-setup.tsx` | Mencionar na descrição de permissões da ficha |
| `USE_FULL_SCREEN_INTENT` | Sim — alerta de SOS/antifurto e tela de bloqueio com o app fechado | **Declaração no Console** + o app **não** é de alarme/chamada → **não** é concedida automaticamente a partir do Android 14 ([FGS/FSI](https://support.google.com/googleplay/android-developer/answer/13392821), [permissões](https://support.google.com/googleplay/android-developer/answer/9888170): "Don't use this permission for non-core or low-priority features") | **falta** (declaração); código **pronto** | `diagnostics.ts` pede `requestFullScreenIntentPermission` e degrada se negada (`canUseFullScreenIntent`) | Declarar **como não-core** e descrever a degradação; **não** alegar "app de alarme" só para ganhar a concessão automática |
| `FOREGROUND_SERVICE_SPECIAL_USE` + 3 serviços `specialUse` (`AppBlockShieldService`, `AppBlockSirenService`, `AppBlockAntifurtoService`) | Sim | **Declaração de FGS por tipo, com descrição, impacto se adiado e vídeo** ([FGS](https://support.google.com/googleplay/android-developer/answer/13392821)); `specialUse` só em "limited scenarios" e sujeito a revisão | **falta (B5)** | `<property PROPERTY_SPECIAL_USE_FGS_SUBTYPE>` já descreve cada uso em inglês no manifesto (o do Shield foi reescrito para a função percebida, não "keep-alive"). O Android 14+ exige tipo declarado no Console | 3 vídeos/capítulos: Shield (política aplicada → notificação permanente → app bloqueado com o app fechado), Antifurto (armar → notificação → arrancada), Sirene (disparo → sirene → só o dono desliga). Cada serviço é **iniciado/percebido pelo usuário** e tem notificação ([Device and Network Abuse](https://support.google.com/googleplay/android-developer/answer/9888379)) |
| `BIND_DEVICE_ADMIN` (`AppBlockDeviceAdminReceiver`, política só `force-lock`) | Sim — impedir desinstalação no aparelho da criança; `lockNow()` do antifurto no adulto | Sem formulário; a política só admite impedir desinstalar/desativar via API "authorized by a parent or guardian through a parental control app" ([permissões](https://support.google.com/googleplay/android-developer/answer/9888170)) | **pronto** | `deviceAdmin` e `antifurtoDeviceAdmin` têm divulgação própria e distinta (não reaproveita texto); texto do admin diz que o responsável desativa pelo app dele | Garantir que o caminho de remoção do responsável funciona e está na página de ajuda |
| `RECEIVE_BOOT_COMPLETED` (+ `MY_PACKAGE_REPLACED`) | Sim — reerguer proteção/antifurto após reinício | Sem formulário | **pronto** | `AppBlockBootReceiver` (exportado, filtro só de ações de sistema + watchdog interno) | Nada |
| `SCHEDULE_EXACT_ALARM` | Sim — watchdog do Shield e recuperação do Modo Guarda | Sem formulário; **não** usar `USE_EXACT_ALARM` (restrita a apps de alarme/timer) | **pronto** | Declarada a permissão certa; pedida ao usuário (`diagnostics.ts`) | Nada |
| `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` | Sim — proteção/trajeto/antifurto precisam sobreviver a Doze/OEM | [Doze](https://developer.android.com/training/monitoring-device-state/doze-standby) lista "Safety app: apps que mantêm usuários e famílias seguros" como **aceitável** | **pronto** | Pedido contextual (`protection-setup`, `sos.tsx`) | Manter contextual |
| `ACCESS_FINE/COARSE_LOCATION` | Sim | Declaração de **localização precisa** (minimum-scope) — [Localização foreground](https://support.google.com/googleplay/android-developer/answer/17033915): a declaração fica disponível em **dez/2026** e a conformidade é obrigatória em **2027-01-27** para apps que miram API 37+ | **falta** (acompanhar) | `targetSdk=36` hoje → não cai no "location button" agora; cai quando subir para 37 | Declarar "Rastreamento ao vivo / Ações por área" quando o formulário abrir |
| `POST_NOTIFICATIONS` | Sim | Sem formulário | **pronto** | Priming de push antes do prompt (`requestPushWithPriming`) | Nada |
| `INTERNET`, `ACCESS_NETWORK_STATE`, `WAKE_LOCK`, `VIBRATE`, `FOREGROUND_SERVICE`, `USE_BIOMETRIC` | Sim | Normais | **pronto** | — | — |
| `READ_EXTERNAL_STORAGE` (`maxSdkVersion=32`) | **Provavelmente não**: usada pelo seletor de foto de perfil em Android <13 | — | **falta** (opcional) | `app.config.ts` comenta que `pickAvatar` a pede no Android <13 | Se o seletor de fotos do sistema cobrir, remover com `tools:node="remove"`. **Recomendação** — decisão sua |
| `MODIFY_AUDIO_SETTINGS` | Dúvida: vem do template (`android/app/src/main/AndroidManifest.xml:11`) e do `expo-audio`. A sirene usa `AudioManager` no volume do alarme | — | **falta** (opcional) | merger-report: `ADDED from android/app/src/main/AndroidManifest.xml:11` | Confirmar se a sirene precisa; se não, `tools:node="remove"`. Normal, sem formulário |
| `USE_FINGERPRINT` | Não (depreciada; `USE_BIOMETRIC` basta) | — | **falta** (opcional, baixo) | vem de `expo-local-authentication` | Remover por `tools:node="remove"` se quiser manifesto enxuto |
| Permissões de **badge de launcher** (`com.sec.android.provider.badge...`, `com.htc.launcher...`, `com.huawei...`, `READ_APP_BADGE`, `me.everything...` etc., ~20 linhas) | Não | Normais/de terceiros; sem formulário | **falta** (opcional, cosmético) | vêm de `me.leolin:ShortcutBadger` (via `expo-notifications`) | Remover com `tools:node="remove"` para um manifesto limpo diante de um revisor de "app de monitoramento". Não é bloqueio |
| `BIND_GET_INSTALL_REFERRER_SERVICE`, `ACCESS_WIFI_STATE` | Não diretamente | — | informativo | vêm de `installreferrer` (Play Services) e `expo-network` | Aceitável; `ACCESS_WIFI_STATE` removível se `expo-network` não precisar de Wi-Fi |
| `RECORD_AUDIO`, `CAMERA`, `ACTIVITY_RECOGNITION`, `WRITE_EXTERNAL_STORAGE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK` | **Removidas** | — | **pronto** | Ausentes do manifesto mesclado; `app.config.ts` `blockedPermissions` + `expo-audio` com `enableBackgroundPlayback:false` | Nada |
| `isMonitoringTool=child_monitoring` | Obrigatório | [Stalkerware](https://support.google.com/googleplay/android-developer/answer/9888380): *"must use the IsMonitoringTool metadata flag"* | **pronto** | manifesto mesclado (`<meta-data android:name="isMonitoringTool" android:value="child_monitoring"/>`) | Esperar o **aviso do Play Protect** no aparelho da criança; o onboarding deve antecipar |
| Componentes exportados | — | — | **pronto** | Só `MainActivity`, o serviço de acessibilidade, o admin receiver, o `AppBlockBootReceiver`, e componentes de libs com permissão (`DUMP`, `c2dm.SEND`, `BIND_JOB_SERVICE`) | Nada |
| `allowBackup=true` | Aceitável | Data safety | **pronto** | regras de backup do SecureStore excluem credenciais | Nada |

### 2.3 Política de monitoramento / stalkerware, divulgação e consentimento

| Item | Status | Evidência | O que fazer |
|---|---|---|---|
| **Monitoramento só de criança (ou empresa); proibido rastrear outro adulto "mesmo com permissão"** | **falta** (posicionamento + validação) | [Stalkerware](https://support.google.com/googleplay/android-developer/answer/9888380) [verificado]. `consentService.ts`: `DEFAULT_ON_TYPES = {SosReceive}` — `LocationSharing` **deixou de ser ligado por padrão** (D4). Criança coberta por consentimento parental (`family_consents`); adulto só compartilha a **própria** posição por opt-in | Ficha, screenshots e vídeos **nunca** falam "acompanhe seu cônjuge". Modo idoso: o idoso precisa consentir e ver/controlar no próprio aparelho (D6). Validar em aparelho que **nenhum** fluxo expõe a posição de adulto sem opt-in dele. Alerta: a política descreve apps "exclusively designed and marketed for monitoring another individual (parental/enterprise)" — o WardYou é **misto** (família + parental); a Play tende a avaliar pela divulgação e pela flag. Ver R2 |
| **Notificação persistente sempre que monitorando** | **pronto** (validar em aparelho) | `AppBlockShieldService` ("Proteção WardYou ativa — Este aparelho está protegido pela sua família"), tarefa de presença e antifurto com notificação; política: *"persistent notification at all times when the app is running"* | Confirmar em aparelho que há notificação visível em **todos** os estados de monitoramento da criança (inclusive só localização) |
| **Ícone único, sem esconder o app** | **pronto** | Sem `setComponentEnabledSetting`/ocultação [verificado em 02 GP-14] | Nada |
| **Divulgar o monitoramento na descrição da loja; sem "espião/secreto"** | **falta** | Texto pronto em 02b §6 (seção "TRANSPARÊNCIA E MONITORAMENTO") | Publicar na ficha; revisar marketing e site |
| **Divulgação em destaque + ação afirmativa, dentro do app, antes do prompt** ([User Data](https://support.google.com/googleplay/android-developer/answer/10144311)) | **pronto** | `src/features/disclosure/` (`DisclosureHost`, `flows.ts`, `disclosureStore.ts`, textos `disclosure.*` nos 4 idiomas, aceite gravado no servidor — `user_consents` tipo 13 `PermissionDisclosure`). Cobre: acessibilidade, acesso de uso (+ lista de apps), localização em segundo plano, Device Admin (parental e antifurto), push, localização | Gravar vídeo mostrando **aceitar e recusar** (recusa não abre nada do sistema — é o contrato de `flows.ts`) |
| **Texto de localização tem "location" + frase de segundo plano** ([BG location](https://support.google.com/googleplay/android-developer/answer/9799150)) | **pronto** | `disclosure.backgroundLocation.intro`: "coleta dados de localização, mesmo quando o app está fechado ou não está em uso" | A lista de recursos (`does1..4`) precisa casar com o recurso declarado no Console e com a ficha |
| **Diagnóstico honesto na home** (regra do CLAUDE.md) | **pronto** | `diagnostics.ts` declara acessibilidade, tela cheia, alarmes exatos, hibernação, autostart OEM etc. | Manter ao adicionar permissão |
| **Antifurto num aparelho adulto sem acessibilidade (D10)** | **pronto** | `AppBlockLock.kt`: tenta `lockNow()` via Device Admin primeiro; acessibilidade só se **já** vinculada (aparelho da criança) e nunca pedida pelo antifurto | Isso mantém a declaração de acessibilidade restrita a "controle parental" — dizer isso no formulário |

### 2.4 Público-alvo, Families, dados e conta

| Item | Status | Evidência | O que fazer |
|---|---|---|---|
| **Público-alvo / Families** | **falta** (risco R3) | [Families](https://support.google.com/googleplay/android-developer/answer/17122218) [verificado]: "Apps that solely target children may not request location permission"; a página **não menciona apps parentais** nem onde cair quando a criança instala. O onboarding oferece "este aparelho é de uma criança" | Declarar **18+ (pais/responsáveis)**, ficha e screenshots voltados ao responsável (sem estética infantil), **não** escolher a categoria Kids. Conferir/abrir ticket com o suporte da Play antes de submeter — **sem confirmação oficial** de como apps parentais devem responder |
| **ECA Digital (Lei 15.211/2025) / Play Age Signals no Brasil** | **falta** (decisão + jurídico) | [Age Signals API](https://developer.android.com/google/play/age-signals/use-age-signals-api); sem integração hoje [verificado em 02 GP-34] | Não bloqueia a submissão [inferido], é risco regulatório no mercado inicial |
| **Política de privacidade — URL pública + link no app** | **bloqueante (B2)** | App: links para `/politica-de-privacidade/` e `/termos-de-uso/` em `src/lib/legal.ts`; `docs/legal/politica-de-privacidade.md` ainda **rascunho** (26 `[PREENCHER]`, 17 `[CONDICIONADO]`). Política da Play: URL ativa, pública, não-PDF, clara como política; deve citar localização, acessibilidade e dados de crianças | Revisão jurídica → publicar → preencher o campo no Console. Resolver os `[CONDICIONADO]` (descrevem coisas que o app "ainda precisa implementar" — conferir cada um contra o código atual) |
| **Exclusão de conta — caminho no app** | **pronto** | `app/privacy.tsx` + `DELETE /api/v1/privacy/account` (`accountDeletionService.ts`), caso da criança gerida (`/account/:childUserId`); e2e `launch` cobre exclusão própria e da criança (SUMMARY). [Política](https://support.google.com/googleplay/android-developer/answer/13327111) | Ressalva: a rota antiga `POST /privacy/delete-account-request` ainda existe e **só grava auditoria**; `queries.ts:83` mantém o hook — confirmar que nenhuma tela o chama (grep não achou chamador de UI) e remover a rota para não haver dois caminhos |
| **Exclusão de conta — link web** | **bloqueante (B2)** | `apps/website/dist/excluir-conta/` existe; domínio fora do ar. A política exige link funcional que cite o nome do app e permita pedir exclusão **sem reabrir o app**; prazo informado (`accountDeletionDays: 30`) | Publicar o site; informar a URL no Data safety (campo de exclusão) |
| **Data safety** | **falta** (preencher no Console) | Derivado do código — ver §3 | Preencher conforme §3; revisar quando a política final sair (precisa ser consistente com ela) |
| **Retenção/expurgo de dados** | **pronto** | `retentionService.ts` (D8: 30 dias de localização etc.), `5789825 test(retencao)` | Citar prazos na política |
| **Aceite de Termos/idade no cadastro** | **pronto** | `b1cb383`, `/consents/registration`, e2e launch 31/31 | — |
| **Cobrança** | **pronto** | Card Premium escondido em `settings.tsx` (D9); sem bens digitais à venda | Quando houver cobrança: Play Billing |
| **Login Google** | **pronto** (escondido) | `googleLoginEnabled = EXPO_PUBLIC_GOOGLE_LOGIN_ENABLED === "true"` (D14) | Se ligar: OAuth consent screen publicado + SHA-1 do app signing key |

---

## 3. Data safety — o que o código coleta (para preencher o formulário)

"Coletado" = sai do aparelho para o servidor. "Compartilhado" = vai para terceiro que não seja prestador de serviço
nem ação iniciada pelo usuário. Fontes: `apps/mobile/src/features/**`, `apps/api/src/routes/**`, `privacyService.exportData`.

| Categoria Play → tipo | Coletado | Compartilhado | Obrigatório? | Onde no código |
|---|---|---|---|---|
| Localização → **precisa** (+ aproximada) | Sim | Não¹ | Opcional (opt-in do adulto; consentimento parental p/ criança) | `location_events`; `tripLocationTracking`, `presenceLocationTracking`, SOS |
| Informações pessoais → nome, e-mail, telefone, IDs de usuário | Sim | Não | Nome/e-mail/ID obrigatórios | cadastro, `profileService` |
| Fotos e vídeos → fotos | Sim | Não | Opcional (avatar) | `pickAvatar` |
| Saúde → informações de saúde | Sim | Não | Opcional (modo idoso) | `routes/elder.ts` (remédios, check-ins) |
| Atividade no app → **apps instalados** | Sim | Não | Só aparelho de criança com política | `POST /parental/my-apps` |
| Atividade no app → interações / outras ações | Sim | Não | Opcional | `POST /parental/usage-summary` (tempo por app), tarefas, pedidos de tempo extra, SOS |
| Atividade no app → conteúdo criado pelo usuário | Sim | Não | Opcional | nomes de zonas, tarefas, lembretes |
| Navegação na Web → histórico | **Não** | — | — | O host lido na barra de endereço **não sai do aparelho**: a regra é baixada (lista de domínios) e comparada localmente; só há `POST /parental/usage-summary` e `/my-apps` em `enforcement.ts` [verificado]. Nenhum evento de bloqueio de site envia host |
| App e desempenho → diagnóstico | Sim | Não | Obrigatório no aparelho da criança | bateria, estado da proteção, heartbeat (`/parental/heartbeat`) |
| IDs de dispositivo ou outros | Sim | Não | Obrigatório | token FCM, `devices` |
| Mensagens, contatos, calendário, áudio, arquivos, finanças | Não | — | — | permissões removidas |

¹ Mostrar a posição à família é transferência **iniciada pelo usuário** — só se sustenta enquanto o compartilhamento for opt-in (por isso o fim do default ON foi essencial). Prestadores de serviço (não contam como "compartilhamento", citar na política): Azure (API/banco), Firebase Cloud Messaging, Google Maps Platform, provedor de e-mail transacional (ACS).

Respostas gerais: criptografia em trânsito **Sim** (HTTPS/WSS — confirmar que `EXPO_PUBLIC_API_BASE_URL` de produção é https; o AAB só sai assim); **exclusão: Sim + URL web** (depende de B2); Families: **não se aplica** (18+, ver R3). Textos completos em [02b §4](../launch/02b-play-console-rascunhos.md).

---

## 4. Riscos de política (não são "falta algo", são "pode ser recusado por")

**R1 — Geofencing como caso de uso de foreground service (prazo 2027-01-27).**
A [política de prazos](https://support.google.com/googleplay/android-developer/answer/12253906) e o [anúncio de 15/04/2026](https://support.google.com/googleplay/android-developer/answer/16926792) dizem: *"We're removing geofencing as an approved foreground services use case. Developers can instead use the Geofence API."* O app mantém um FGS `location` 24 h (`presenceLocationTracking.native.ts`, `foregroundService:{...}`) que alimenta mapa e alertas de zona; a página de [localização em segundo plano](https://support.google.com/googleplay/android-developer/answer/9799150) também diz que FGS de localização deve ser iniciado por ação do usuário e terminar com ela. Hoje a revisão aceita "child safety geo-fencing" como exemplo forte de background location, mas o FGS contínuo é o ponto frágil. **Recomendações (decisão sua/do time nativo):** (a) declarar no Console como **o** recurso de background location o *compartilhamento de localização com a família / trajeto / SOS*, não "geofencing"; (b) planejar a migração dos alertas de zona para a **Geofencing API (Play Services)** e deixar o FGS só para trajeto iniciado pelo usuário; (c) a descrição do FGS `location` no Console deve falar de trajeto/presença opt-in, com a notificação visível.

**R2 — Rastreamento de adultos e escopo da política de stalkerware.** O código já tem opt-in e consentimento do titular; falta (a) ficha/marketing/vídeos coerentes, (b) validação em aparelho do modo idoso e do mapa entre adultos, (c) nunca usar o argumento "o adulto sabe e permitiu" — a política o rejeita literalmente. Se a revisão considerar o app "misto" demais, a saída de menor risco é reforçar na ficha que o monitoramento de apps/sites é **só** de criança e que adultos apenas compartilham a própria posição.

**R3 — Público-alvo.** Declarar 18+ é o caminho do mercado de apps parentais, mas **não achei na política texto que o confirme**; a [página de Families](https://support.google.com/googleplay/android-developer/answer/17122218) só trata de apps que miram crianças. Se a Play entender que o app inclui crianças no público, as regras de Families se aplicam (sem localização para público exclusivamente infantil, SDKs de anúncio certificados etc.). O app **não tem anúncios nem SDK de publicidade** [verificado: nenhuma dependência de ads em `package.json`], o que reduz o dano. Tratar como risco aceito e **abrir consulta no suporte da Play** antes de submeter.

**R4 — Otimização de DEX (2027-02-15).** 53 MB de DEX sem R8. A página não diz a consequência do descumprimento; trate como risco de bloqueio de atualização. Ligar o minify é mudança de binário: exige keep rules (módulos Expo/`app-block` usam reflexão/JNI) e teste completo em aparelho. Fazer **antes** do primeiro upload evita uma segunda rodada de validação depois.

**R5 — Primeiro envio quase sempre volta.** App com AccessibilityService + localização em segundo plano + monitoramento costuma voltar ao menos uma vez para ajuste de declaração/vídeo [inferido]. Planejar 1–2 ciclos de revisão. Dica operacional: instalar pela Play (trilha interna) também elimina o bloqueio de "Configurações restritas" do Android 13+ para acessibilidade em APK de sideload.

**R6 — Chave do Maps e fingerprints** (ver 2.1): sem atualizar SHA-1 do app signing key o **mapa fica cinza** na versão da loja, e os App Links não verificam.

---

## 5. Ordem de ataque sugerida

1. **Hoje:** decidir tipo de conta Play (B4) e, se pessoal, abrir o teste fechado com 12+ testadores — é o caminho crítico (14 dias + ~7 de análise).
2. Criar a **upload key** (B1) e fazer o backup.
3. Registrar o domínio, preencher dados da empresa, fechar a revisão jurídica da política e **publicar o site** (B2); só então publicar a exclusão de conta web.
4. `az login` → deploy de produção (B3) → `build-aab.ps1` (prebuild limpo, sem API local).
5. Decidir R4 (R8) e R1 (recurso declarado/geofence) **antes** do primeiro AAB, para não revalidar em aparelho duas vezes.
6. Validação em aparelho do plano ([00-PLANO §3](../launch/00-PLANO-DE-LANCAMENTO.md)) no AAB/APK final.
7. Criar o app no Console, ativar Play App Signing, subir o AAB em **teste interno**; copiar os fingerprints (Maps, `assetlinks.json`, Firebase).
8. Gravar os vídeos no build instalado pela trilha interna; preencher declarações (acessibilidade, localização em segundo plano, FGS×4, tela cheia), Data safety, público-alvo, IARC, ficha.
9. Teste fechado ≥14 dias → produção.

---

## 6. O que não pude verificar

- Estado do Console/conta da Play (tipo de conta, app criado, registro de desenvolvedor).
- Se a chave do Maps está restrita por pacote/SHA-1 e se `assetlinks.json` está publicado (o domínio não resolve).
- RELRO dos `.so` (conferi `p_align` e alinhamento no zip, não o `GNU_RELRO`); alinhamento do **AAB** (só existe APK).
- Comportamento real da revisão para apps parentais com público 18+ (sem texto oficial).
- Isenção de contas de organização do teste fechado (a página oficial é omissa).
- Data exata da remoção de geofencing como caso de FGS: a página de prazos diz **2027-01-27**; um resultado de busca citou outra data — usar a página de prazos como referência e reconferir perto do lançamento.

## 7. Arquivos alterados nesta auditoria

Apenas este documento foi criado: `docs/store/google-play-readiness.md`. Nenhuma permissão, manifesto, configuração de build ou chave foi alterada. A configuração de `versionCode` já tem mecanismo (não havia lacuna mecânica a corrigir).

## 8. Fontes (acessadas em 2026-12-11)

- AccessibilityService API: https://support.google.com/googleplay/android-developer/answer/10964491
- Stalkerware / monitoramento: https://support.google.com/googleplay/android-developer/answer/9888380
- Localização em segundo plano: https://support.google.com/googleplay/android-developer/answer/9799150
- Localização foreground / minimum scope (dez/2026–jan/2027): https://support.google.com/googleplay/android-developer/answer/17033915
- Foreground service e full-screen intent: https://support.google.com/googleplay/android-developer/answer/13392821
- Permissões e APIs sensíveis (SAW, FSI, alarmes exatos, QUERY_ALL_PACKAGES): https://support.google.com/googleplay/android-developer/answer/9888170
- Device and Network Abuse: https://support.google.com/googleplay/android-developer/answer/9888379
- User Data (divulgação, política de privacidade, Data safety): https://support.google.com/googleplay/android-developer/answer/10144311
- Exclusão de conta: https://support.google.com/googleplay/android-developer/answer/13327111
- Families: https://support.google.com/googleplay/android-developer/answer/17122218
- Target API: https://support.google.com/googleplay/android-developer/answer/11926878
- Teste fechado (contas pessoais): https://support.google.com/googleplay/android-developer/answer/14151465
- Prazos de política: https://support.google.com/googleplay/android-developer/answer/12253906
- Anúncio de política de 15/04/2026: https://support.google.com/googleplay/android-developer/answer/16926792
- 16 KB page size: https://developer.android.com/guide/practices/page-sizes
- Verificação de desenvolvedor: https://developer.android.com/developer-verification
- App Bundle / assinatura: https://developer.android.com/guide/app-bundle · https://developer.android.com/studio/publish/app-signing
- Doze / isenção de bateria: https://developer.android.com/training/monitoring-device-state/doze-standby
