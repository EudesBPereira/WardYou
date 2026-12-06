# C - Camada nativa Android: o que foi feito (2026-12-06)

Escopo: `apps/mobile/modules/app-block/**`, ponte JS, `app/antifurto-triggered.tsx`, e edicoes pontuais em arquivos alheios (registradas ao final).
Legenda: **[V]** verificado no codigo/manifest, **[I]** inferido, **[NM]** nao medido em aparelho. Nada aqui foi executado num telefone (regra desta rodada).

## 1. Resultado da compilacao

`gradlew.bat :app-block:compileReleaseKotlin --no-daemon -q` (JDK 17, ANDROID_HOME=C:\Android, a partir de `apps/mobile/android`): **exit 0, nenhum `e:` nem `w:`**. Isto e a PRIMEIRA compilacao do Kotlin editado na rodada anterior (07 §6) mais as edicoes desta. Nao cobre manifesto mesclado/aapt2 (so o prebuild + assemble cobrem): por isso validei os XMLs do modulo com parser estrito (ver 3). `npm run typecheck` em `apps/mobile`: limpo.

**Fora do escopo C, registrado a pedido do arquiteto:** a mensagem sobre a tela "Excluir a conta de <nome>" (K4, hook `useDeleteChildAccount` do B3) chegou a mim, mas e trabalho de UI do B4; NAO feito por mim.

## 2. O que foi feito

### 2.1 E10 - QUERY_ALL_PACKAGES removida, `<queries>` no lugar

Mapeei TODO uso de PackageManager no modulo antes de remover [V, `grep` por `packageManager|queryIntent|getApplicationInfo|getLaunchIntent|resolveActivity`]:

| Uso | Onde | Como funciona sem QUERY_ALL_PACKAGES |
|---|---|---|
| Listar apps do filho | `AppBlockModule.getInstalledAppsJson` | `queryIntentActivities(MAIN+LAUNCHER)` ja era a fonte; coberto por `<intent MAIN/LAUNCHER>` |
| Teclados (IME) na lista | idem (`enabledInputMethodList` + rotulo) | `<intent action android.view.InputMethod>` torna os IMEs visiveis (sem isso o rotulo caia no palpite) |
| Launchers (essenciais, anti-loop de Home) | `AppBlockAccessibilityService.essentialAllow` | `<intent MAIN/HOME>` |
| Discador / botao de chamada | idem | `<intent DIAL>` (com e sem `tel:`), `<intent CALL_BUTTON>` |
| Settings do aparelho | idem (`ACTION_SETTINGS`) | `<intent android.settings.SETTINGS>` |
| Navegadores (bloqueio de site) | `browserPackages()` | `<intent VIEW + BROWSABLE + http/https>` |
| Rotulo do app bloqueado | `showBlockedOverlay`, `resolveLabel` | so enxerga apps visiveis acima; para o resto cai num palpite legivel ("Gms"), nunca o id com pontos (corrigi o painel, que usava o id cru) |
| Salto direto a gerenciadores de autostart das OEMs | `openAutostartSettings` (Intent explicito com `setClassName`) | **Intent explicito para pacote invisivel falha.** Declarei `<package>` para `com.miui.securitycenter`, `com.huawei.systemmanager`, `com.coloros.safecenter`, `com.vivo.permissionmanager` e `com.android.settings` |
| `getLaunchIntentForPackage` / `getApplicationIcon` | servicos e overlay | so o proprio pacote: sempre visivel |

Efeitos reais, para nao serem surpresa [I, NM]:
- App **sem icone no launcher**, que nao e IME nem navegador, deixa de aparecer na lista que o responsavel ve. Em firewall ele continua sendo CHUTADO (o servico compara string de pacote vinda do evento de janela; isso nao depende de visibilidade). Impacto pratico: baixo (nao ha o que o responsavel liberar com um clique de icone).
- `getUsageTodayJson` mostra, para pacote invisivel, o nome palpitado em vez do rotulo.
- **Nada exigiu QUERY_ALL_PACKAGES.** Teste que decide: lista de apps do Redmi igual a de antes (menos o que nao tem icone), Gboard com rotulo, trocar de launcher sem loop, Chrome com site bloqueado.

### 2.2 Tipos de FGS

| Servico | Tipo declarado | Usado? | Acao |
|---|---|---|---|
| `AppBlockShieldService` | `specialUse` | sim (enforcement parental) | **subtype reescrito** (GP-19b): descreve a funcao percebida (aplica as regras do responsavel, notificacao permanente, so enquanto ha politica), nao "keep-alive" |
| `AppBlockAntifurtoService` | `specialUse` | sim (detector do Modo Guarda) | subtype refinado (so quando o usuario arma, notificacao permanente, para quando desarma) |
| `AppBlockSirenService` | `specialUse` | sim | subtype refinado. **A sirene NAO usa mediaPlayback** (toca em `MediaPlayer`/`STREAM_ALARM` nativo; o servico so existe para dar prioridade ao processo). Mantive `specialUse` de proposito: um tipo `mediaPlayback` reabriria a declaracao que estamos tirando |
| `LocationTaskService` (expo-location) | `location` | sim | nada |
| `AudioControlsService` (expo-audio) | `mediaPlayback` | **nao**: nada chama `setActiveForLockScreen`; a sirene Android e nativa | **removido** via `app.config.ts` (ver 4): `["expo-audio", { enableBackgroundPlayback: false }]` tira o servico e a permissao `FOREGROUND_SERVICE_MEDIA_PLAYBACK` do Android; iOS continua com audio em segundo plano porque `"audio"` entrou em `UIBackgroundModes` a mao |

Declaracoes a fazer na Play Console (02b §1.5): `specialUse` x3 (Shield, Siren, Antifurto) + `location`. **Sem** `mediaPlayback`.

### 2.3 D10 - Modo Guarda trava via Device Admin, nao via acessibilidade

- `AppBlockLock.lockNowVia()`: 1) `DevicePolicyManager.lockNow()` se o admin esta ativo **e** a politica `force-lock` foi concedida (`hasGrantedPolicy`); 2) so se o servico de acessibilidade **ja estiver rodando** (aparelho de crianca), `GLOBAL_ACTION_LOCK_SCREEN`. Devolve QUAL caminho travou, ou `null`. `lockNow()` booleano continua para o resto do codigo. O XML do admin ja pede so `force-lock` [V].
- **Resultado logado, nao intencao**: `pedido de trava emitido via=device-admin` e, 700 ms depois, `tela TRAVADA via=... (keyguard ativo)` ou `... mas o keyguard NAO esta ativo` (mede `KeyguardManager.isKeyguardLocked`). Sem caminho: `tela NAO travou -- sem Device Admin ativo (e sem acessibilidade rodando)`. Tag `wardyou-antifurto`.
- Ao armar: `requestAntifurtoLock()` (de B2) agora chama a nova `AppBlock.requestDeviceAdminForAntifurto()`, cujo dialogo do sistema explica o Modo Guarda (`antifurto_admin_description`, 4 idiomas), nao "protecao contra desinstalacao". Ao tentar desativar o admin num aparelho que so tem o Modo Guarda, o aviso diz o que se perde (`antifurto_admin_disable_warning`) em vez de "seus responsaveis serao avisados" (falso ali).
- `diagnostics.ts` caso `antifurtoLock`: num aparelho adulto checa `isDeviceAdminActive()` (antes: acessibilidade), `critica`, resolver `requestAntifurtoLock`. Textos novos nos 4 idiomas (`protection.issue.antifurtoLock.body`, `antifurto.lockPromptBody`, `antifurto.lockDisabledBody`): "O Modo Guarda esta armado, mas sem a protecao de administrador do aparelho a tela nao e bloqueada...". No aparelho de crianca o caso nao e emitido: usa o que ja esta ativo e o diagnostico do modo crianca ja cobra acessibilidade e admin.
- `canLockScreen()` ficou com a mesma formula (admin OU acessibilidade ligada); so o comentario mudou.

### 2.4 Antifurto com a tela apagada (07 ALTO-3)

Dois caminhos, escolhidos no `onCreate` e **logados** (`caminho de deteccao: ...`):
1. **`getDefaultSensor(TYPE_ACCELEROMETER, true)`** (wake-up), com `maxReportLatency` de 1 s **so se** `fifoMaxEventCount >= 32` (senao 0). O hub acorda a CPU ~1x/s em vez de ~16x/s. [NM]
2. **Sem sensor wake-up**: acelerometro comum + `PARTIAL_WAKE_LOCK` ("wardyou:antifurto") adquirido no `onCreate` e liberado em `onDestroy` (desarmar, `stopService`, falha de `startForeground` -> `stopSelf`). Log `wakelock liberado`.

Ajuste que o batching exige: a confirmacao de 3 amostras agora usa `event.timestamp`, nao a hora de entrega. Antes, amostras em lote chegariam todas "agora" e tres esbarroes distintos passariam como um puxao sustentado (07 A2, observacao a). O gatilho loga `amostra no prazo|ATRASADA ageMs=...`, que e a medicao do teste de 30 min.

**Custo de bateria (nao medido):**
- Caminho 1: pequeno; e o mesmo mecanismo de contadores de passos. O FGS 24 h continua sendo o custo estrutural.
- Caminho 2: **ALTO.** A CPU nunca suspende; ordem de dezenas de mA continuos (varios % por hora; um dia armado pode consumir boa parte da bateria). Alem disso a Play Vitals sinaliza "wakelock parcial preso" acima de ~1 h/24 h com tela apagada. Por isso so entra quando o aparelho NAO tem sensor wake-up (raro). Se o teste mostrar que esse caso e comum, trocar por `TYPE_SIGNIFICANT_MOTION` + janela curta de wakelock.
- `WAKE_LOCK` declarada explicitamente no manifesto do modulo (permissao normal, sem dialogo).

### 2.5 E16 - nonce no deep link do antifurto

- `AppBlockPrefs.issueAntifurtoNonce` (SecureRandom, 128 bits, hex) e `consumeAntifurtoNonce` (comparacao em tempo constante, validade 10 min, uso unico **com tolerancia de reentrega de 15 s para o mesmo gatilho** - o detector envia o link duas vezes de proposito, FSI + `startActivity`, e rejeitar a segunda tiraria o dono da tela do alarme).
- `AppBlockAntifurtoService.wakeAppForSos` gera o nonce e manda `wardyou://antifurto-triggered?at=<ms>&n=<nonce>`.
- Ponte: `AppBlock.consumeAntifurtoNonce(nonce): boolean` (falha fechado: `false` em APK antigo, iOS, nonce vazio).
- `app/antifurto-triggered.tsx` rejeita sem nonce valido (loga `deep link antifurto-triggered REJEITADO` e vai para `/(tabs)`).
- **Furo que encontrei e fechei:** `/sos?nativeTriggeredAt=...` e uma rota publica do esquema `wardyou://`; um link `wardyou:///sos?nativeTriggeredAt=1` pularia a rota validada e dispararia SOS + trava do mesmo jeito. Criei `src/features/sos/nativeTriggerGrant.ts` (concessao em memoria, TTL 2 min, escrita so pela rota validada) e `sos.tsx` agora so honra `nativeTriggeredAt` se a concessao existir para aquele instante.
- NAO feito: o mesmo para `wardyou://blocked` (06 A3 menciona). O impacto la e um painel de "app bloqueado" com botoes de pedido ao responsavel (nao dispara SOS nem trava); fica para o time de mobile se quiserem.

### 2.6 E14/K6 - estado de protecao no relatorio de presenca

`presenceLocationTracking.native.ts`: cada `POST /api/v1/locations` leva `protection: { a11y: "running"|"granted_not_running"|"not_granted"|"unknown", deviceAdmin: boolean, usageAccess: boolean }`, de `getAccessibilityStatus()`, `isDeviceAdminActive()`, `hasUsageAccess()`. Vai **sempre** (leitura barata, qualquer perfil). Se qualquer leitura lancar, o campo e omitido e a posicao segue normalmente. [NM: numa tarefa headless o `context()` do modulo cai no contexto em cache; um `unknown` de a11y e possivel e honesto.]

### 2.7 E8 - notificacao do aparelho da crianca diz QUAIS controles estao ativos

`AppBlockControls.activeLabelIds()` monta a lista do estado nativo real: **apps** (block-all/bloqueados/liberados), **sites**, **horarios de bloqueio**, **tempo de uso** (Usage Access concedido), **localizacao** (espelhado do JS por `AppBlock.setLocationControlActive`, chamado por `ensure/stopPresenceLocationTracking`). Notificacao do escudo: titulo "Protecao WardYou ativa", corpo "Controles ativos: apps, sites, horarios de bloqueio, tempo de uso, localizacao." (BigTextStyle; so o que esta realmente ligado; lista vazia cai no texto generico antigo). Atualiza a cada `setEnforcementState` (~1/min) e na hora quando a localizacao liga/desliga. 4 idiomas em `res/values*/strings.xml`.
Limite honesto: o **limite diario por app** nao e distinguivel nativamente (o JS ja o dissolve em whitelist/bloqueados), entao nao aparece como item proprio; "tempo de uso" cobre a leitura/relatorio. Se o juridico exigir "limite de tempo" literal, o JS precisa passar esse flag (mesmo padrao do `setLocationControlActive`).

## 3. Achado critico extra: build quebrado por comentario XML

`AndroidManifest.xml` do modulo (commit `ce963a2`, `isMonitoringTool`) tinha `--` dentro de um comentario XML ("installed -- the child onboarding"). XML nao permite `--` em comentario; o parse estrito do merger/aapt2 falha. **O build teria quebrado** (o Kotlin compila, o manifesto nao). Corrigido (`installed; the child`) e validei todos os XMLs do modulo (manifesto, 4 strings, 2 xml) com parser estrito.

## 4. Arquivos de terceiros editados (pontual, relido antes)

- `src/features/protection/diagnostics.ts`: so o caso `antifurtoLock` (+ comentario do tipo).
- `src/features/disclosure/flows.ts` (B2): `requestAntifurtoLock` chama `requestDeviceAdminForAntifurto` em vez de `requestDeviceAdmin`.
- `app/(tabs)/sos.tsx` (B3): `hasNativeTriggerGrant` no efeito de `nativeTriggeredAt` + import.
- `src/locales/{pt,en,es,fr}.json`: 3 chaves por idioma (`antifurto.lockPromptBody`, `antifurto.lockDisabledBody`, `protection.issue.antifurtoLock.body`). `protection.issue.antifurtoLock.oemHint` ficou com o caminho antigo da acessibilidade, mas o card nao o usa (`temDicaOem` nao lista `antifurtoLock`).
- `app.config.ts` (D): plugin `expo-audio` com `enableBackgroundPlayback: false` + `"audio"` em `UIBackgroundModes` do iOS.

## 5. NAO feito, e por que

- **Prebuild/assemble/instalacao**: proibido nesta rodada. As mudancas de manifesto e de `app.config.ts` so chegam ao APK depois de `expo prebuild`.
- `exported="true"` do `AppBlockBootReceiver`, volume da sirene, IME como essencial, `Log.d` por site, canal "Bloqueio de apps" fora do i18n: inalterados (07 §8).
- Ocultar/mover o bloqueio de acessibilidade do antifurto no card de SOS para "so crianca": a acessibilidade simplesmente deixa de ser pedida no Modo Guarda; nao removi nenhum codigo de acessibilidade.
- Medicao de bateria e o teste de 30 min: exigem aparelho.

## 6. Como testar no aparelho (ordem)

1. Build limpo com prebuild; `aapt2 dump permissions` NAO deve listar `QUERY_ALL_PACKAGES`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`; `dumpsys package` nao deve ter `AudioControlsService`.
2. Redmi (firewall): lista de apps do responsavel igual a anterior (Gboard com nome); trocar launcher padrao sem loop; ligacao recebida; Chrome com site bloqueado.
3. Aparelho adulto (`eb2b48c0`), SEM acessibilidade: armar Modo Guarda -> divulgacao -> dialogo de admin com texto do Modo Guarda -> ativar. Sacudir. `adb logcat -s wardyou-antifurto`: esperado `caminho de deteccao: sensor-wakeup`, `TRIGGER`, `amostra no prazo`, `pedido de trava emitido via=device-admin`, `tela TRAVADA via=device-admin (keyguard ativo)`. Desativar o admin e sacudir: `tela NAO travou -- sem Device Admin...` e o card da home em vermelho.
4. Teste de 30 min (07 A2): armado, tela apagada, na bateria, sem USB; sacudir apos 20 min; ler `ageMs` do gatilho.
5. E16: `adb shell am start -a android.intent.action.VIEW -d "wardyou://antifurto-triggered?at=1"` e `-d "wardyou:///sos?nativeTriggeredAt=1"` NAO devem disparar SOS/alarme (logcat: `REJEITADO`). Disparo real pelo detector abre o alarme normalmente.
6. Presenca: logcat da tarefa `[wardyou-presence]`; conferir no servidor (A2) que `protection` chega.
7. Notificacao da crianca: com politica ativa, abrir a notificacao expandida e conferir a lista; ligar/desligar compartilhamento de localizacao e ver "localizacao" entrar/sair.
8. Apos cada instalacao: reconceder `SYSTEM_ALERT_WINDOW` e conferir a acessibilidade (regras do CLAUDE.md).

## 7. Riscos

- **Visibilidade de pacotes**: se algum OEM exigir mais que as consultas declaradas (ex.: launcher que so responde a uma categoria exotica), o essencial pode ficar de fora e o Home-kick entrar em loop. O codigo ja inclui TODOS os handlers de HOME, mas so os visiveis. Verificar em Samsung/One UI e Motorola, nao so no Redmi.
- Device Admin no aparelho adulto e uma permissao que o usuario ve como "administrador"; a divulgacao de B2 precisa dizer que so trava a tela. Politica propria da Play para Device Admin: uso permitido para este fim, mas e revisado.
- Caminho 2 (wakelock) e caro: ver 2.4.
- `lockNow()` nao exige biometria forte; o desbloqueio segue a regra normal do aparelho (digital/PIN).
- Nonce: `consumeAntifurtoNonce` e same-process; se o app for relancado do zero pelo FSI, `context()` precisa existir (fallback em cache). Pior caso: rejeita um disparo legitimo - o nativo ja travou a tela e a sirene toca de qualquer forma; so o SOS automatico a familia nao sai (o dono ainda o dispara a mao). Nao medido.
