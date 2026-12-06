# 07 - Prontidao da camada nativa Android para lancamento em escala

Data: 2026-12-06. Autor: engenheiro nativo Android (time de pre-lancamento).
Escopo: `apps/mobile/modules/app-block/` (Kotlin, manifest, res), mais leitura de `diagnostics.ts`, `pushBackgroundTask`, `presenceLocationTracking`, `childQueries.ts` e do manifest mesclado do ultimo build.

## Como ler este documento

Legenda de evidencia, usada em cada achado:

- **[V]** verificado lendo o codigo ou o artefato (manifest mesclado). Nao e medicao em aparelho.
- **[I]** inferido de documentacao do Android/AOSP ou de raciocinio. NAO foi medido. Precisa de teste.
- **[M]** medido em aparelho (so cito o que o SUMMARY ja registra; eu nao medi nada).

Limitacao desta rodada: `adb devices` voltou vazio (nenhum dos dois telefones conectado) e nao ha build nesta rodada (regra do arquiteto). **Nada abaixo foi validado em aparelho por mim.** O manifest mesclado que li e de 13/09 15:30 (`app/build/intermediates/merged_manifests/release`), anterior a estas correcoes; serve para fatos de configuracao (minSdk, targetSdk, permissoes, tipos de servico), nao para o estado do codigo.

Fatos de configuracao [V, manifest mesclado]: `minSdk 24`, `targetSdk 36`, tres FGS `specialUse` do modulo (escudo, sirene, detector), `LocationTaskService` do expo-location em `foregroundServiceType=location`, `AudioControlsService` do expo-audio em `mediaPlayback`.

## Resumo executivo

Bloqueadores para lancar em escala (detalhes nas secoes 1 e 2):

1. **BLOQUEADOR (loja/politica)**: o modulo depende de sete permissoes/declaracoes que a Play revisa a mao (AccessibilityService, `QUERY_ALL_PACKAGES`, `PACKAGE_USAGE_STATS`, FGS `specialUse`, `USE_FULL_SCREEN_INTENT`, `SCHEDULE_EXACT_ALARM`, Device Admin) mais localizacao em segundo plano. Sem as declaracoes aprovadas, o app e rejeitado ou as permissoes sao revogadas por padrao.
2. **BLOQUEADOR do SOS automatico com app fechado em Android 14+**: nenhum ponto do codigo checava `canUseFullScreenIntent()` (grep confirma: zero ocorrencias antes desta rodada). Em build vindo da Play, `USE_FULL_SCREEN_INTENT` e revogada por padrao para quem nao e app de ligacao/alarme. Resultado provavel: a tela trava, a sirene toca, o alerta NAO sai. Agora existe log do resultado e a API nativa para a home diagnosticar; falta ligar na home (outro agente, em `src`).
3. **ALTO, tratar como bloqueador do antifurto ate medir**: o detector usa o acelerometro comum (nao-wake-up) sem wakelock; com a tela apagada e o aparelho na bateria a CPU pode suspender e os eventos nao chegam ate algo acordar o aparelho [I]. O "validado pelo fundador com o app fechado" nao distingue este caso. Teste de 30 min descrito em A2.
4. **ALTO**: adulteracao com o app fechado nao e detectada (heartbeat so roda com a tela inicial da crianca montada; sem verificacao de silencio no servidor).
5. **ALTO (corrigido)**: `startForeground` sem `try/catch` nos tres servicos poderia derrubar o processo inteiro, e com ele o AccessibilityService.
6. **ALTO (corrigido)**: tela de chamada recebida, alerta de emergencia e dialogos de permissao nao estavam na lista de essenciais; em modo firewall eram chutados para a Home [I].

## 1. Crashes, ANRs e restricoes por versao do Android

### 1.1 Achados e correcoes

| Sev | Achado | Onde | Android afetado | Estado |
|---|---|---|---|---|
| ALTO | `startForeground()` sem try/catch em `onStartCommand` dos tres servicos. `ForegroundServiceStartNotAllowedException` (restart `START_STICKY` em segundo plano, restricoes de FGS) ou `SecurityException` derrubam o processo. O AccessibilityService mora no mesmo processo; o SUMMARY e o `AppBlockBootReceiver` ja documentam que servico de acessibilidade que cai fica em "Crashed services" e nao e re-vinculado sozinho. [V codigo] [I efeito] | `AppBlockShieldService.kt:95`, `AppBlockAntifurtoService.kt:179`, `AppBlockSirenService.kt:68` (numeros pre-edicao) | 12+ (exception tipada), 14+ (tipos obrigatorios) | **CORRIGIDO**. Escudo e detector: log + `stopSelf()` + `START_NOT_STICKY` (autocura da acessibilidade em ate 1 min e o tick do watchdog tentam de novo). Sirene: idem, mas com flag `foregroundFailed` para o `onDestroy` NAO calar o tocador (o tocador nao depende do servico). |
| ALTO | `onAccessibilityEvent` sem rede de seguranca: qualquer excecao (prefs, no velho, quirk de OEM) mata o processo e deixa o servico "crashed". | `AppBlockAccessibilityService.kt` (corpo do handler) | todas | **CORRIGIDO**: handler dividido em `onAccessibilityEvent` (try/catch + log so da classe da excecao) e `handleAccessibilityEvent`. |
| MEDIO | `AppBlockOverlay.show`: `build(...)` (monta a View) ficava FORA do try dentro de um Runnable da main thread. Falha ali (recurso, locale) derrubava o processo em vez de cair no proximo tipo de janela / Home-kick. | `AppBlockOverlay.kt:147` | todas | **CORRIGIDO** (movido para dentro do try). |
| MEDIO | `AppBlockSirenPlayer.start`: `setStreamVolume` sem try proprio. Se o OEM recusar (DND/politica), a sirene inteira falhava por causa de um ajuste de volume. | `AppBlockSirenPlayer.kt:157` | 6+ (DND) | **CORRIGIDO** (try proprio; toca no volume atual e loga). |
| BAIXO | `MediaPlayer` vazava se `setDataSource`/`prepare` lancassem: so era atribuido a `mediaPlayer` depois do `start()`, e o `stopInternal()` do catch nao o via. | `AppBlockSirenPlayer.kt:170` | todas | **CORRIGIDO** (atribuido logo apos a criacao). |
| MEDIO | `openAccessibilitySettings` e `openUsageAccessSettings` sem try/catch. `ActivityNotFoundException` vira erro JS fatal em release. | `AppBlockModule.kt:159`, `:494` | OEMs sem a tela (Go, TV, alguns Huawei) | **CORRIGIDO**. |
| MEDIO | `getUsageTodayJson`: `queryUsageStats` sem try. Roda na thread JS a cada minuto; `SecurityException` se a permissao for revogada entre a checagem e a consulta. | `AppBlockModule.kt:~607` | todas | **CORRIGIDO** (retorna `[]`). |
| MEDIO | `hasUsageAccess` so aceita `MODE_ALLOWED`. Alguns OEMs devolvem `MODE_DEFAULT` com a permissao concedida (workaround padrao documentado: checar `checkCallingOrSelfPermission`). Resultado: painel "acesso de uso: faltando" e relatorio de uso zerado em aparelhos que nao sao o Redmi do fundador. [I] | `AppBlockModule.kt:~600` | varia por OEM | **CORRIGIDO** (trata `MODE_DEFAULT`). Nao testado em aparelho que exiba esse comportamento. |
| BAIXO | `AppBlockOverlay` cria canal "Bloqueio de apps" com string fixa em pt, fora dos 4 locales. | `AppBlockOverlay.kt:215` | todas | NAO corrigido (exige 4 strings; cosmetico). |
| BAIXO | `Log.d` em cada checagem de site (ate ~16/s em navegador). So loga `pkg`, `matched`, `barLen`; nenhum host/URL. Verificado: nenhum `Log.*` do modulo grava host, URL, coordenada ou token. [V] Custo: ruido de logcat e CPU desprezivel. | `AppBlockAccessibilityService.kt:446-470` | todas | NAO corrigido; considerar remover `Log.d` em release. |

### 1.2 Restricoes por versao: o que o codigo faz hoje

| Tema | Android | Estado no codigo | Sev |
|---|---|---|---|
| Inicio de FGS em segundo plano | 12+ | `start()` dos tres servicos captura `Exception` (cobre `ForegroundServiceStartNotAllowedException`). Watchdog usa alarme exato como isencao. Faltava o catch em `startForeground` (corrigido). | resolvido |
| Tipo de FGS obrigatorio | 14+ | Os tres servicos declaram `specialUse` + `PROPERTY_SPECIAL_USE_FGS_SUBTYPE` + permissao `FOREGROUND_SERVICE_SPECIAL_USE`. [V manifest] OK. Exige declaracao na Play Console (ver secao 3). | ok / loja |
| BOOT_COMPLETED e FGS | 15+ | O Android 15 proibe iniciar FGS dos tipos dataSync, camera, mediaPlayback, microphone, mediaProjection, phoneCall a partir de `BOOT_COMPLETED`. `specialUse` e `location` nao estao na lista. [I docs] OK. O `AudioControlsService` (mediaPlayback) do expo-audio nao e iniciado do boot. | ok |
| `USE_FULL_SCREEN_INTENT` | 14+ | **Nao era checada em lugar nenhum.** Usada em `wakeAppForSos` (SOS/antifurto) e no ultimo recurso do painel de bloqueio. Agora ha log do resultado nos dois, e API nativa `canUseFullScreenIntent` + `requestFullScreenIntentPermission` (ver 4.1). A home NAO a consome ainda. | BLOQUEADOR (SOS 14+) |
| `POST_NOTIFICATIONS` | 13+ | Declarada (expo-notifications). O FSI nao aparece sem ela; agora logado (`areNotificationsEnabled`). A home ja diagnostica push negado. | ok |
| `SCHEDULE_EXACT_ALARM` | 13+: nao pre-concedida | Watchdog captura `SecurityException` e cai para alarme inexato (que NAO ganha a isencao de FGS). O diagnostico `exactAlarm` so existe em `modoCrianca` (`diagnostics.ts:277`), mas o antifurto num aparelho ADULTO depende do mesmo watchdog (`AppBlockAntifurtoService.onTaskRemoved`, `AppBlockBootReceiver`). Regra do CLAUDE.md (recurso com permissao tem que se declarar na home): **falta o gate `antifurtoArmado`**. | MEDIO |
| Receivers `exported` | 12+ (obrigatorio) | Todos declaram `exported`. `AppBlockBootReceiver` esta `exported="true"` (`AndroidManifest.xml:146`) sem necessidade: o sistema entrega BOOT/PACKAGE_REPLACED a componentes nao exportados, e o alarme do watchdog e um `PendingIntent` explicito. Qualquer app pode mandar `APPBLOCK_WATCHDOG` e nos fazer reiniciar servicos ou cancelar o alarme quando nada esta armado. Impacto pratico baixo. | BAIXO. NAO corrigido (nao testavel sem build; QUICKBOOT_POWERON de OEM poderia depender do flag). |
| `PendingIntent` | 12+ | Todos os 5 usos tem `FLAG_IMMUTABLE`. [V] OK. | ok |
| `registerReceiver` dinamico | 14+ | O modulo nao usa. [V] | ok |
| Restricted settings (acessibilidade) | 13+ | App instalado fora da loja (APK/Firebase App Distribution) nao consegue ligar a acessibilidade ate o usuario ir em Info do app > menu > "Permitir configuracoes restritas". O aparelho `eb2b48c0` e Android 14, mas o fluxo nele nunca foi o de enforcement. **Nao testado.** Para testers do beta e a primeira parede que vao bater. | ALTO (beta); some via Play |
| Foco de audio em segundo plano | 15/16 | `requestAudioFocus` e best-effort e a sirene usa `STREAM_ALARM`; toca sem foco. O servico e FGS. [I] OK. | ok |
| Predictive back / edge-to-edge | 15/16, targetSdk 36 | Fora do modulo (UI RN). Registrar para QA. | n/a |
| Sensores em segundo plano | 9+ | Sem FGS o app nao recebe eventos de acelerometro continuo; o detector e FGS. Mas ver A2 (CPU suspensa). | ver A2 |

### 1.3 Carga na main thread

- `getInstalledAppsJson` e `getUsageTodayJson` rodam na thread JS (Function sincrona do Expo) e fazem uma consulta de rotulo por app (centenas de apps) / uma consulta de uso por minuto. Nao e ANR (a main thread do Android nao e a thread JS), mas trava a JS por dezenas/centenas de ms em aparelho lento. [I] BAIXO. Mover para `AsyncFunction` e trabalho pequeno.
- O handler de acessibilidade faz parse de JSON de prefs (whitelist, temp-allows duas vezes, janelas) a cada `TYPE_WINDOW_STATE_CHANGED`, na main thread. Aceitavel para whitelist de ~centenas. Cache em memoria invalidado por `setEnforcementState` seria uma melhoria, nao e urgente. BAIXO.
- `MediaPlayer.prepare()` sincrono dentro do Runnable atrasado da sirene roda na main thread. Recurso local de 176 KB: aceitavel. BAIXO.

## 2. Compatibilidade e OEMs

### 2.1 Cache de "essenciais" estava sujeito a envelhecer (ALTO, corrigido)

`essentialAllow()` e `browserPackages()` eram resolvidos UMA vez por vida do servico. Cenarios que levam a loop de Home ou a bloqueio errado [I]:

- O usuario troca o launcher padrao (MIUI oferece dois; qualquer app de launcher). O Home-kick cai num launcher fora do conjunto, e o servico o bloqueia e chuta Home de novo: **loop**, que e exatamente o "travar o telefone" que a regra critica quer evitar.
- Navegador instalado depois do servico subir nao entrava no conjunto de navegadores ate reiniciar o servico: bloqueio de site nao se aplicava a ele.

Correcao aplicada em `AppBlockAccessibilityService.kt` (`PACKAGE_CACHE_TTL_MS` = 5 min, `addAllHandlers`): TTL nos dois conjuntos e **todos** os launchers instalados entram nos essenciais (nao so o padrao). Decisao deliberada: NAO fiz o mesmo para `ACTION_DIAL`, porque apps de VoIP/mensageiros tambem o registram e virariam inbloqueaveis.

### 2.2 Essenciais incompletos (ALTO, corrigido em parte)

Em modo firewall (default-deny) qualquer pacote fora da whitelist que gere `TYPE_WINDOW_STATE_CHANGED` e chutado. Estavam de fora [I]:

- Tela de chamada recebida (`com.android.incallui`, `com.samsung.android.incallui`): em AOSP/MIUI/Samsung e pacote separado do discador. A crianca nao atenderia (nem o responsavel conseguiria falar com ela).
- Alertas de emergencia / cell broadcast (`com.android.cellbroadcastreceiver` e variante Google): aviso de Defesa Civil chutado para a Home e risco de seguranca.
- Dialogos de permissao de execucao (`com.android.permissioncontroller`, `com.google.android.permissioncontroller`, `com.lbe.security.miui`): app liberado nunca conseguiria receber permissao.

Adicionados em `ALWAYS_ALLOW_PACKAGES` (set de pertinencia; nomes nao instalados sao inofensivos). Esses pacotes ja sao alcancaveis pelo Settings (que e essencial), entao nao abrem burla nova.

**Ainda aberto, decisao de produto:**
- **Teclados (IME).** O codigo expoe IMEs como linhas de regra (`getInstalledAppsJson`, comentario sobre Gboard). Se o teclado nao estiver liberado e gerar evento de janela quando abre, digitar num app liberado dispararia o chute. Nao alterei porque muda o modelo (IME como regra do responsavel). Recomendo tornar o IME padrao e os IMEs habilitados essenciais, e deixar de lista-los. [I] Precisa teste: abrir teclado num app liberado com o Gboard NAO liberado.
- `com.google.android.gms` (login Google, dialogos do Play Protect): nao adicionei, porque hospeda atividades que podem virar burla. Testar login Google dentro de app liberado em modo firewall.
- Instalador de pacotes (`com.google.android.packageinstaller`/`com.android.packageinstaller`): deliberadamente bloqueado em firewall (impede sideload pela crianca). OK, so registrar.

### 2.3 O que e especifico de MIUI/HyperOS (Redmi/POCO) e o que aparece em outras marcas

| Tema | Onde bate | O que o codigo ja faz | Falta |
|---|---|---|---|
| Autostart | Xiaomi, Huawei, Oppo, Vivo | `openAutostartSettings()` tenta as telas de cada OEM; fallback para info do app | Detectar de fato e impossivel; so guia ("oemBattery" na home e "degrada") |
| "Exibir janelas pop-up em segundo plano" (MIUI) | Xiaomi | Medido: sem `SYSTEM_ALERT_WINDOW`, o painel e fantasma [M, SUMMARY]; diagnostico `overlay` e `critica` em `modoCrianca` | No ADULTO com antifurto, o overlay tambem destrava `startActivity` em segundo plano (isencao de BAL ate o 14; no 15 exige janela visivel) e hoje nao e cobrado |
| SwipeUpClean mata o processo | Xiaomi | `onTaskRemoved` + watchdog; sobreviveu a `am kill` [M] | "Fechar tudo" no MIUI mata o pacote; mitigacao so do lado do usuario (travar o card nos Recentes) |
| Permissoes "lbe" | Xiaomi | agora essencial | |
| Auto-revogacao de permissoes por inatividade e "apps adormecidos" | Android 11+, Samsung (Device care / Sleeping apps), Pixel | nao tratado [I] | Documentar e orientar; checar `Settings.ACTION_AUTO_REVOKE_PERMISSIONS` |
| Second Space / Dual Apps (clone de apps em outro usuario) | Xiaomi (usuario 999), Samsung Secure Folder/Dual Messenger | nada [I] | Janelas de outro usuario nao chegam ao servico do usuario 0: **burla** (ver 5) |
| Terminal de "Apps ativos" (Gerenciador de FGS) | Android 13+ | nada [I] | O botao Parar pode derrubar o escudo; ver 5 |
| `canRetrieveWindowContent` em atualizacao | todos | documentado: desligar e ligar a acessibilidade apos instalar um build que mude o XML | Orientar no roteiro de QA |

Motorola e Samsung (One UI) sao mais proximos do AOSP que a MIUI; os riscos nelas sao Device care/sleeping apps (Samsung) e o limite padrao de background. Nao ha teste em nenhum aparelho alem dos dois do fundador. **Sem matriz de aparelhos o lancamento em escala e uma aposta.** Recomendo, antes de abrir ao publico, um Firebase Test Lab / lote de aparelhos fisicos com o roteiro da secao 6.

## 3. Bateria, sensores, privacidade, loja

### A2. Antifurto com a tela apagada (ALTO, nao medido)

`AppBlockAntifurtoService.kt:167` registra `TYPE_ACCELEROMETER` (continuo, **nao wake-up**) a ~16 Hz e nao segura wakelock (verificado: nenhum `WakeLock` no modulo, so `WAKE_LOCK` vindo de bibliotecas). Servico em primeiro plano mantem o processo vivo e fora do cache, **nao** mantem a CPU acordada. Com tela apagada e aparelho na bateria, a CPU entra em suspensao; eventos de sensor nao-wake-up ficam no FIFO do hub e so sao entregues quando algo acordar a CPU, possivelmente sobrescritos [I]. Efeito: alarme atrasado, ou perdido, justamente com o aparelho no bolso.

Duas observacoes que reforcam: (a) o detector marca o tempo com `System.currentTimeMillis()` na entrega, nao com `event.timestamp`; amostras em lote chegam todas "agora" e passam na confirmacao de 3 amostras em 500 ms; (b) o fundador validou "com o app fechado", mas esse teste nao distingue "app fechado" de "CPU suspensa".

Teste que decide (30 min, aparelho na bateria, NAO conectado por USB): armar, apagar a tela, deixar parado 20 min, sacudir com forca. Medir latencia do `TRIGGER` no logcat (`adb logcat -s wardyou-antifurto`, olhando `adb logcat -d` depois). Se atrasar: opcoes (por custo crescente) `getDefaultSensor(TYPE_ACCELEROMETER, true)` (wake-up) com `maxReportLatency`; `TYPE_SIGNIFICANT_MOTION` como gatilho que acorda e abre janela com `PARTIAL_WAKE_LOCK` temporario; wakelock continuo (descartavel pela bateria). Esforco: 1-2 dias, quase todo medicao.

### Bateria

- Detector: sensor continuo + FGS 24h. Nao medido, so desenho. O proprio comentario da classe diz que o custo estrutural e o FGS. Medir: Ajustes > Bateria > uso por app apos 24h armado, e `dumpsys batterystats`. Cadencia de log dos picos (`NOTABLE_G` a cada 250 ms) e inocua.
- Presenca fora de viagem (commit `c31bde5`): `timeInterval` 12 min, `Balanced`, `distanceInterval 0`. Custo baixo por desenho; FGS `location` permanente. Nao medido.
- Watchdog: um alarme exato a cada 10 min com `ELAPSED_REALTIME_WAKEUP` + heartbeat de 5 min do escudo. Aceitavel.
- Acessibilidade escutando `typeWindowContentChanged` de **todos** os apps com `notificationTimeout=100` (`app_block_accessibility_service_config.xml:16`): cada atualizacao de UI de qualquer app cruza o binder para nosso processo, mesmo sem site bloqueado. Custo continuo que escala com uso do aparelho [I]. Otimizacao: `setServiceInfo` dinamico para so assinar `contentChanged` (e restringir `packageNames` aos navegadores) quando `blockedWebsites` nao estiver vazio. Esforco: 0,5 dia + QA. MEDIO.
- Sirene deixa o volume de ALARME no maximo para sempre apos parar (`AppBlockSirenPlayer.start` nunca restaura). O despertador do dono passa a tocar no maximo. BAIXO, correcao simples (guardar e restaurar), nao feita por mudar comportamento.

### Wakelocks

Nenhum wakelock no modulo [V]. Nao ha vazamento a corrigir; o risco e a ausencia (A2).

### Privacidade e logs

- `wardyou-a11y`: so `pkg`, `matched`, `read=ok|fail`, `barLen`. Nunca host/URL. [V] Fiel ao que o SUMMARY afirma.
- `wardyou-antifurto`: so magnitude escalar e estados. Nenhuma coordenada. [V]
- JS `nativeLog`: busquei chamadas com lat/lon/url/token/email em `src` e `app`: nenhuma. [V]
- Excecoes: so `javaClass.simpleName` (nao a mensagem). Nas correcoes novas mantive o mesmo padrao. Unica excecao legada: `AppBlockOverlay.kt:~192` loga `e.message` do `addView` (texto do sistema, sem dado pessoal).
- Backup: `allowBackup="true"` com regras do expo-secure-store que **incluem** `sharedpref` exceto `SecureStore`. As prefs `wardyou_app_block_prefs` (estado de enforcement, "antifurto armado", flag de admin) vao para o backup na nuvem e sao restauradas em outro aparelho: enforcement/antifurto "armado" sem UI correspondente (o JS reflete o estado so ao abrir). MEDIO. Correcao fora do modulo: `android.allowBackup: false` em `app.config.ts` (ou excluir a pref via config plugin).
- Permissoes sobrando no manifest mesclado [V]: `RECORD_AUDIO`, `CAMERA`, `ACTIVITY_RECOGNITION`, `ACCESS_BACKGROUND_LOCATION` (esta e necessaria). As tres primeiras vem de plugins Expo e aumentam a revisao de privacidade da Play sem uso aparente. Verificar se algo as usa; se nao, remover via plugin (`microphonePermission: false`, etc.). MEDIO (loja).

### Loja (Play) — declaracoes obrigatorias, todas processo, nao codigo

| Permissao/recurso | Declaracao | Risco |
|---|---|---|
| AccessibilityService | Formulario de Acessibilidade; o manifest nao declara `isAccessibilityTool` (padrao false, API 34). Uso e controle parental, descricao ja detalha o que le | Revisao manual; texto de divulgacao in-app ja existe em `app_block_service_description` |
| `QUERY_ALL_PACKAGES` | Declaracao de uso (controle parental e caso permitido) | medio |
| `PACKAGE_USAGE_STATS` | Declaracao | baixo |
| FGS `specialUse` (x3) | Descricao do subtipo (ja tem `PROPERTY_SPECIAL_USE_FGS_SUBTYPE`) + video/justificativa | medio |
| `USE_FULL_SCREEN_INTENT` | So concedida por padrao a apps de ligacao/alarme; antifurto/SOS pode alegar "alarme", mas e discutivel | **alto (ver B3)** |
| `SCHEDULE_EXACT_ALARM` | A Play restringe a apps de alarme/calendario; um watchdog de keep-alive nao e. Sem ela o watchdog degrada para alarme inexato e perde a isencao de FGS | **alto** |
| Device Admin | Politica propria; so `force-lock` pedida (bom) | medio |
| Localizacao em segundo plano | Declaracao + video | medio |
| `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` | Permitida para controle parental com justificativa | baixo |

## 4. Os buracos conhecidos: estado real hoje e esforco

| Buraco (SUMMARY) | Estado real no codigo hoje | Esforco para fechar |
|---|---|---|
| **Politica nao chega com o app em segundo plano** | O mecanismo EXISTE: `notifyChildPolicyChanged` envia FCM data-only de alta prioridade `parental-sync` (`parentalService.ts:73`, `lib/fcm.ts:87`) e a tarefa headless `wardyou-push-background` hidrata a sessao e chama `fullParentalSync` (`pushBackgroundTask.native.ts:50`). O achado de 13/09 e **evidencia negativa de campo** (90 s de logcat sem uma linha de push). Nao ha causa isolada no codigo. Suspeitas [I]: FCM nao entregue ao app em MIUI sem Autostart; headless JS nao iniciada com Activity pausada (o mesmo congelamento de timers ja visto na viagem); token FCM do aparelho nao registrado no QA. Nenhum fallback nativo. | Diagnostico: 0,5-1 dia com `dumpsys` + logcat no Redmi (confirmar entrega do FCM ao processo e o inicio da tarefa). Fallback robusto: sincronizar no nativo (GET periodico a cada 15 min no `AppBlockShieldService`), exige espelhar refresh token no nativo (decisao de seguranca do fundador): 2-3 dias. |
| **Rastreamento fora de viagem inexistente** | **Desatualizado no SUMMARY.** Existe `presenceLocationTracking.native.ts` (commit `c31bde5`): FGS `location`, 12 min, `Balanced`, armado por consentimento, com autodesarme. Nao validado em campo por mim; bateria nao medida. Reboot: o `TaskBroadcastReceiver` do expo-task-manager escuta BOOT_COMPLETED [V manifest], mas se a tarefa de localizacao retoma sozinha apos reboot nao foi verificado. No Android 14/15, FGS `location` iniciado de segundo plano exige a permissao de localizacao em segundo plano concedida. [I] | Validacao em aparelho (reboot, "fechar tudo", 24 h de bateria): 1 dia. |
| **Site com redirecionamento 301 nao bloqueia** | Inalterado. `normalizeDomain` (`parentalService.ts:447`) nao segue redirecionamento; `AppBlockWebsiteRules` compara so o host mostrado na barra. | Servidor segue o 301 ao cadastrar e bloqueia origem+destino ou pergunta: 1-2 dias (backend + UI). Nativo nao muda. |
| **SOS com app fechado via full-screen intent em MIUI** | Inalterado e **agravado pelo 14+**: `wakeAppForSos` (`AppBlockAntifurtoService.kt:331`) usa FSI + `startActivity` direto (este ultimo e silenciosamente barrado sem overlay ou BAL liberado). `MainActivity` nao declara `showWhenLocked`/`turnScreenOn` [V manifest], entao com a tela travada a Activity sobe atras do keyguard; o `AppLockGate` renderiza as rotas por tras da cobertura, o que permite o SOS sair mesmo sem biometria [V codigo `AppLockGate.tsx:187`], mas e a Activity "oculta" que roda o JS: nunca provado. Falha tipica: so heads-up, ou nada. | (a) Ligar `canUseFullScreenIntent` na home (S, 2 h, outro agente). (b) Teste em Redmi (MIUI) e Android 14: 0,5 dia. (c) Caminho robusto: o nativo posta o SOS direto (HttpURLConnection) com token espelhado: 2-3 dias + decisao de seguranca. |

## 5. Desinstalacao e burla pela crianca: o que o produto detecta

Legenda: **Detecta** = o responsavel e avisado; **Parcial** = so em condicao especifica; **Nao** = silencio.

| Burla | Efeito | O produto detecta e avisa? | Evidencia / mitigacao possivel |
|---|---|---|---|
| Desligar a acessibilidade nos Ajustes | Enforcement morre (Ajustes e essencial) | **Parcial**. O heartbeat e um `useEffect` com intervalo em `ChildHome.tsx:~80`, so enquanto a tela da crianca esta montada ("repeats while the app is open"). Com o app fechado nada reporta. O servidor so alerta na transicao `true->false` ao RECEBER um heartbeat (`parentalService.ts:513`); nao ha alerta por silencio (sem agendador, `min-replicas 0`). O responsavel so ve o filho "desconectado" se olhar. | Alerta por silencio no servidor (Container Apps Job/timer): 1-2 dias. Ou heartbeat nativo (escudo, 5 min) com token espelhado. |
| Desativar o Device Admin | Abre o caminho para desinstalar/forcar parada | **Parcial**. `onDisabled` grava flag nas prefs; so e enviada no proximo heartbeat (app aberto). | Mesma mitigacao. |
| Forcar parada | Mata processo, alarmes e receivers | **Nao**. Com Device Admin ativo, "Forcar parada" fica desabilitado no AOSP (`packageHasActiveAdmins`) [I]. Sem admin, a acessibilidade e re-vinculada pelo sistema (o comentario do `AppBlockBootReceiver` registra que force-stop recuperou o servico no campo [M]), mas o watchdog morre. | Manter Device Admin como pilar e cobrar `deviceAdmin` como `critica`, nao `degrada` (`diagnostics.ts:~176`). |
| Limpar dados | Apaga prefs (enforcement=off, flag de admin) e sessao | **Nao**. "Limpar dados" tambem fica desabilitado com Device Admin ativo [I]. Sem admin: perde tudo, sem aviso. | Idem. |
| Desinstalar | Remove o app | **Nao**, so e bloqueado enquanto o Device Admin estiver ativo. | Idem. |
| Parar o app em "Apps ativos" (Gerenciador de FGS) | Derruba o escudo e o processo | **Nao** [I]. Comportamento do 13+ por OEM nao testado. | Testar no Redmi/POCO. |
| Modo seguro | Apps de terceiros desativados: sem acessibilidade | **Nao**. Nao ha deteccao possivel dentro do app. So o servidor, por silencio. | Alerta por silencio. |
| Mudar data/hora | Janelas de sono (`AppBlockTimeRules`) e o dia de uso (`getUsageTodayJson`) usam o relogio do aparelho: basta adiantar para 14h para escapar de uma janela 22h-07h, e virar o dia zera o uso | **Nao**. Grep: nenhum receiver de `ACTION_TIME_CHANGED`/`TIMEZONE_CHANGED`, nenhuma comparacao com hora do servidor. | Heartbeat envia `Date.now()`; servidor compara com a propria hora e alerta se o desvio passar de ~5 min: 0,5 dia (backend + 1 campo no JS). Tambem `Settings.Global.AUTO_TIME` desligado vira `degrada` na home. |
| Navegador alternativo / app com webview proprio | Site fora de `KNOWN_ADDRESS_BAR_IDS` cai na heuristica; webview dentro de outro app nao e coberto | **Nao** | Limites ja documentados no codigo; em firewall o navegador novo e bloqueado como app ate liberar. |
| Aba anonima | Nao verificado [SUMMARY] | **Nao** | Teste em aparelho. |
| PiP e janela dividida | O chute so ocorre na mudanca de janela. App bloqueado ja em PiP/janela flutuante sobrevive ao Home-kick [I]. | **Nao** | Teste: video do YouTube em PiP e depois bloquear. |
| Segundo usuario / Second Space / Dual Apps | Servico do usuario 0 nao ve janelas de outro usuario [I] | **Nao** | Orientar a desligar Second Space; Device Owner e inviavel em app de consumo. |
| Reiniciar o aparelho | Escudo/detector voltam apos o desbloqueio (BOOT_COMPLETED, nao ha Direct Boot) | n/a | Antes do primeiro desbloqueio o antifurto NAO esta armado: reiniciar um aparelho trancado o desarma ate o dono desbloquear [I]. |
| Ligar/desligar "Nao perturbe" total | Pode silenciar `STREAM_ALARM` | **Nao** | Limite honesto da plataforma; o responsavel nao e avisado. |
| Pular o PIN do aparelho (so deslizar) | O antifurto trava a tela, mas sem bloqueio seguro o ladrao desliza | **Nao** (agora detectavel: `isDeviceSecure`) | Ligar `isDeviceSecure` na home como `critica` para antifurto armado. |

Resumo: com **Device Admin ativo** a maioria das burlas "baratas" (forcar parada, limpar, desinstalar) fica cara; o que sobra e (1) desligar a acessibilidade e (2) desativar o admin, e ambas so sao notificadas com o app aberto. O maior ganho de produto por esforco e o **alerta por silencio no servidor**, que cobre acessibilidade, admin, modo seguro e relogio de uma so vez.

## 6. Correcoes aplicadas nesta rodada (somente `apps/mobile/modules/app-block`)

Nao rodei gradle, prebuild nem typecheck de Kotlin (regra). `tsc --noEmit` no mobile passou limpo apos as mudancas em TS. **O Kotlin nunca foi compilado**; o build consolidado e a primeira compilacao. Cada mudanca e pequena e segue padroes ja presentes no arquivo.

| Arquivo | Mudanca |
|---|---|
| `android/.../AppBlockShieldService.kt` | `try/catch` em `startForeground`; `stopSelf()` + `START_NOT_STICKY` em falha; import `Log`, `LOG_TAG` |
| `android/.../AppBlockAntifurtoService.kt` | idem para o detector; log de `canUseFullScreenIntent()` e `areNotificationsEnabled()` em `wakeAppForSos` |
| `android/.../AppBlockSirenService.kt` | idem, com `foregroundFailed` para `onDestroy` nao calar o tocador |
| `android/.../AppBlockSirenPlayer.kt` | `setStreamVolume` com try proprio; `mediaPlayer` atribuido logo apos criar (libera no erro) |
| `android/.../AppBlockOverlay.kt` | `build()` dentro do try; log de FSI negado no ultimo recurso |
| `android/.../AppBlockAccessibilityService.kt` | rede de seguranca em `onAccessibilityEvent`; TTL de 5 min nos conjuntos de essenciais e navegadores; todos os launchers como essenciais; `ALWAYS_ALLOW_PACKAGES` (incallui, cell broadcast, permission controller) |
| `android/.../AppBlockModule.kt` | try/catch nas duas aberturas de Ajustes; `hasUsageAccess` trata `MODE_DEFAULT`; `queryUsageStats` com try; novas funcoes `canUseFullScreenIntent`, `requestFullScreenIntentPermission`, `isDeviceSecure` |
| `index.android.ts`, `index.ts` | wrappers `canUseFullScreenIntent`, `requestFullScreenIntentPermission`, `isDeviceSecure` (retornam `true` quando nao medido, para nunca inventar problema) |

**Fora do meu escopo, a ligar por quem edita `src/`:** em `src/features/protection/diagnostics.ts`, aplicar a regra do CLAUDE.md (todo recurso com permissao se declara na home):

1. `canUseFullScreenIntent() === false` (Android 14+) como `critica`, com resolver `requestFullScreenIntentPermission`, para qualquer perfil com SOS/antifurto ligado. Texto proprio nos 4 idiomas.
2. `isDeviceSecure() === false` com antifurto armado: `critica` ("a trava de tela nao protege sem PIN").
3. `exactAlarm` tambem quando `antifurtoArmado` (hoje so em `modoCrianca`).
4. `canDrawOverlays` (isencao de BAL) quando antifurto armado em aparelho adulto, `degrada`.

## 7. O que validar em aparelho apos o build consolidado

Ordem sugerida, com o criterio de passagem:

1. **Compila.** Qualquer erro Kotlin vem destas edicoes ou das de outros agentes; as minhas estao listadas na secao 6.
2. **Essenciais e launcher.** No Redmi (firewall ligado): trocar o launcher padrao (Ajustes > Apps padrao > App de tela inicial) e confirmar que nao ha loop. Receber uma ligacao e atender. Abrir um dialogo de permissao num app liberado.
3. **Teclado.** Num app liberado, abrir o teclado com o Gboard NAO liberado; registrar se o Home-kick dispara.
4. **Acessibilidade sob erro.** `adb logcat -s wardyou-a11y` deve mostrar `evento de acessibilidade ignorado:` em vez de crash se algo lancar (so ocorre se houver bug real).
5. **FGS sob restricao.** Com o app em segundo plano e sem isencao de bateria, observar `startForeground falhou:` em vez de queda de processo (reproduzir e dificil; vale como regressao).
6. **Antifurto, A2.** Teste de 30 min da secao 3 (aparelho na bateria, tela apagada).
7. **FSI no Android 14** (`eb2b48c0`): `adb shell appops get com.wardyou.app USE_FULL_SCREEN_INTENT` e disparar o antifurto; ler no logcat `USE_FULL_SCREEN_INTENT NEGADA`.
8. **Acessibilidade no Android 14 instalado por APK**: registrar o fluxo de "configuracoes restritas" que o usuario enfrenta.
9. Depois de cada instalacao: reconceder `SYSTEM_ALERT_WINDOW` e conferir a acessibilidade (regras do CLAUDE.md).

## 8. Itens que NAO mexi de proposito

- `AppBlockWebsiteRules.kt` (parqueado pelo fundador, logica provada).
- Limiar do antifurto (2.8 G, 3 amostras em 500 ms): calibrado com dado, nao e escopo de prontidao.
- `exported="true"` do `AppBlockBootReceiver`: risco pratico baixo e nao testavel sem build.
- Restaurar o volume de alarme apos a sirene: muda comportamento.
- Strings do canal "Bloqueio de apps": cosmetico, exige 4 locales.
- IME como essencial: decisao de produto.
