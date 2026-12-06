# 02b — Rascunhos prontos para o Play Console (e para as telas de divulgação)

> Companheiro de [02-lojas.md](02-lojas.md). Data: 2026-12-06.
> **Premissas destes textos.** Se alguma mudar, revisar o texto correspondente antes de colar:
> 1. `isMonitoringTool=child_monitoring` adicionado (GP-10).
> 2. RECORD_AUDIO, CAMERA, ACTIVITY_RECOGNITION e READ/WRITE_EXTERNAL_STORAGE **removidas** (GP-21).
> 3. FGS `mediaPlayback` **removido** no Android (GP-19).
> 4. `LocationSharing` **opt-in** para adultos (GP-15). Se o fundador mantiver o default ON, os textos de
>    divulgação e o Data safety precisam mudar, e o risco de rejeição sobe.
> 5. QUERY_ALL_PACKAGES: há rascunho caso seja mantida, mas a recomendação é remover (GP-18).
>
> Idioma: os formulários do Console são lidos por revisores globais, então as **declarações vão em inglês**
> (com resumo em pt-BR). As **telas de divulgação** vão em pt-BR e en; es/fr ficam com quem cuida do i18n
> (regra do repo: as 4 línguas são obrigatórias no app).

---

## 1. Declarações de permissões sensíveis (Play Console → Conteúdo do app)

### 1.1 AccessibilityService API (declaração de NÃO-ferramenta de acessibilidade)

**Is your app an accessibility tool?** No. (Não marcar `isAccessibilityTool`.)

**Why does your app use the AccessibilityService API? (core functionality)**
> WardYou is a family-safety app with parental controls. On a child's device, after a parent or guardian sets up
> a screen-time policy, our accessibility service ("WardYou Protection") enforces it: it detects which app is
> in the foreground and, when that app is blocked or outside the allowed schedule or daily limit, shows a
> "this app is blocked" screen and returns to the home screen. For website blocking, it reads only the address
> bar text of the browser in the foreground and compares the host with the guardian's block list **on the
> device**. Page content, passwords, messages and typed text are never read, stored or transmitted. The service
> also prevents the child from disabling WardYou or uninstalling it without the guardian's knowledge, as
> permitted for parental control apps.
> [Se o GP-13 for mantido:] On an adult's own device, if the user arms "Guard Mode" (anti-theft), the same
> service is used only to lock the screen (GLOBAL_ACTION_LOCK_SCREEN) when a snatch is detected. Nothing is read
> on that device.

**Does the app collect or share personal and sensitive data through the API?**
> No data obtained through the AccessibilityService API leaves the device. The foreground app package and the
> browser host are used in memory, on-device, only to decide whether to block. (Separately, and **not** through
> this API, the child device reports the list of installed apps and per-app usage time to the guardian. This is
> disclosed in-app and in the Data safety form.)

[Confirmar com quem cuida do nativo que nenhum evento de "site bloqueado" envia o host ao servidor; se enviar,
trocar a resposta para "Yes: Web browsing history", com divulgação própria.]

**Video**: ver §5.1.

> *pt-BR (resumo):* controle parental. O serviço detecta o app em primeiro plano para aplicar a política do
> responsável, lê só a barra de endereço para bloquear sites e, no antifurto, só trava a tela. Nada obtido pela
> API sai do aparelho.

### 1.2 Localização em segundo plano (Location permissions)

**Feature that needs background location (escolher UM, conforme a regra da Play):**
> **Safe-zone (geofence) alerts for family members.** When a family member who has turned on location sharing
> arrives at or leaves a place the family set up (home, school), the guardians receive an alert. This must work
> while the app is closed, because the member is not using the phone when they arrive at school or leave home.

**Por que não serve só primeiro plano:**
> Arrival/departure alerts and SOS/trip safety are only useful when the phone is in a pocket with the app closed.
> Location is collected only while the member keeps sharing on; the member can turn it off in the app at any
> time, and a persistent notification is shown while location is being shared in the background.

**Video link**: ver §5.2 (≤30 s).

> *pt-BR (resumo):* recurso declarado = alertas de chegada/saída de zonas seguras. A divulgação no app lista
> todos os usos (zonas, mapa da família, trajetos, SOS).

### 1.3 QUERY_ALL_PACKAGES (usar SÓ se não for possível remover; ver GP-18)

> WardYou's core functionality on a child's device is parental control of app usage. The guardian sees the list
> of apps installed on the child's device, chooses which apps are allowed, and sets daily limits and schedules.
> Enforcement must identify every app the child can open, including apps installed after the policy was set,
> and must resolve the default launcher and dialer so they always stay usable (emergency calls). The inventory
> is used only to show the guardian the child's apps. It is never sold or used for analytics or advertising.
> This is disclosed in the app before collection and in our store description.

### 1.4 Full-screen intent (USE_FULL_SCREEN_INTENT)

**Is full-screen intent a core functionality of your app (alarm or calling)?** → **No.**
> We use full-screen intent only as a fallback, on devices where overlays are suppressed by the OEM, to show
> (1) the "app blocked" screen required by the guardian's parental-control policy, and (2) the anti-theft alarm
> screen so the device owner can silence it. On Android 14+ we check canUseFullScreenIntent() and, if the user
> has not granted it, we fall back to a regular high-priority notification.

### 1.5 Tipos de foreground service (Android 14+)

Repetir para cada serviço. O campo de vídeo pode usar o mesmo link com marcações de tempo (§5.3).

**a) `AppBlockShieldService`, specialUse**
- *Description:* "Parental-control enforcement on a child's device: while a guardian's screen-time policy is
  active, this service keeps WardYou's enforcement running and shows a persistent 'WardYou Protection is active'
  notification, so the child always knows the device is supervised."
- *Impact if deferred/stopped:* "Blocked apps and time limits stop being enforced on the child's device until
  the app is reopened, and the guardian is not protected by the policy they set."
- *User initiation:* "Started after the guardian applies a policy and the child's device completes protection
  setup. It stops when the guardian removes the policy."
- ⚠️ Antes de declarar: trocar o `PROPERTY_SPECIAL_USE_FGS_SUBTYPE` atual ("*protection keep-alive*") por um texto
  equivalente ao de cima. "Keep-alive" é o uso que o guia de Doze proíbe.

**b) `AppBlockSirenService`, specialUse**
- *Description:* "Anti-theft alarm explicitly armed by the device owner ('Guard Mode'). When a snatch is detected,
  plays a loud siren until the owner authenticates with their fingerprint or PIN."
- *Impact:* "If the system stops it, a thief can silence the alarm by swiping the app away."
- *User initiation:* "The owner arms Guard Mode in the SOS tab; the siren only runs after a detection and stops on
  owner authentication."

**c) `AppBlockAntifurtoService`, specialUse**
- *Description:* "Snatch detection for the anti-theft 'Guard Mode' armed by the owner: listens to the accelerometer
  for a sudden-movement pattern while the screen is off. Shows a persistent 'Guard Mode active' notification and
  can be disarmed at any time in the app or from the notification."
- *Impact:* "A theft that happens with the phone in a pocket (the real-world case) goes undetected."
- *User initiation:* "Only runs while the owner keeps Guard Mode armed."

**d) `expo.modules.location.services.LocationTaskService`, location**
- *Use case:* "User-initiated location sharing / geofencing."
- *Description:* "Shares the user's location with their family during a trip they started, and keeps safe-zone
  alerts working while location sharing is on. A persistent notification is shown."
- *Impact:* "Family members stop seeing the user's position, and arrival/departure alerts don't fire."

**e) `AudioControlsService`, mediaPlayback**: **não declarar; remover** (GP-19). Se continuar no manifesto, o
Console exige declaração e vídeo para um recurso que o Android não usa.

---

## 2. Textos das divulgações em destaque (telas do app)

Regras que valem para todas [answer/10964491, answer/10144311, answer/9799150]:
- tela **própria** (não um Alert que some ao tocar fora), exibida **imediatamente antes** do prompt ou dos Ajustes;
- botões explícitos: **"Concordo e continuar"** / **"Agora não"**. Voltar ou tocar fora **não** contam como aceite;
- a de acessibilidade fica **separada** das demais;
- não esconder atrás de menu: aparece no fluxo normal (no card da home e no onboarding da criança);
- guardar no servidor que aceitou, quando e qual versão do texto (auditoria).

**Onde ligar no código (não editei nada):**
| Divulgação | Pontos de chamada |
|---|---|
| 2.1 acessibilidade (parental) | `src/features/protection/diagnostics.ts:181,184` (resolver dos itens `accessibility`/`accessibilityDead`, consumidos por `ProtectionStatusCard` em `src/features/home/ChildHome.tsx:196`) |
| 2.2 acessibilidade (antifurto) | `app/(tabs)/sos.tsx:219` (Alert `maybePromptForLockService`) e `app/(tabs)/sos.tsx:390` (card "trava desligada") |
| 2.3 localização em segundo plano | antes de `requestBackgroundPermissionsAsync` em `src/services/location/locationService.ts:160` (usado por `app/consents.tsx:152,172`) e `src/services/location/tripLocationTracking.native.ts:300` (hoje chamado de dentro de um `useEffect`: mover o pedido para o gesto de iniciar o trajeto) |
| 2.4 acesso de uso + apps instalados | `diagnostics.ts:193` (`openUsageAccessSettings`) e o primeiro envio de `POST /parental/my-apps` |
| 2.5 Device Admin | `app/protection-setup.tsx:79` e `diagnostics.ts:196` |

### 2.1 Acessibilidade: aparelho da criança (controle parental)

**pt-BR**
> **Ativar a Proteção WardYou**
>
> Seu responsável usa o WardYou para definir quais apps e sites podem ser usados neste aparelho e por quanto
> tempo. Para aplicar essas regras, o WardYou precisa do **serviço de acessibilidade** do Android.
>
> **O que ele faz:**
> • vê **qual app está aberto** para bloquear os que não estão liberados ou que passaram do horário/limite;
> • nos navegadores, lê **só o endereço do site** (a barra de endereço) para bloquear os sites que o responsável escolheu;
> • impede que o WardYou seja desativado ou desinstalado sem o responsável saber.
>
> **O que ele NÃO faz:** não lê o conteúdo das páginas, mensagens, senhas nem o que você digita.
> Nada disso sai do aparelho: a comparação é feita aqui mesmo.
>
> Uma notificação permanente "Proteção WardYou ativa" mostra que este aparelho é supervisionado.
>
> [ Concordo e continuar ]  [ Agora não ]

**en**
> **Turn on WardYou Protection**
>
> Your parent or guardian uses WardYou to choose which apps and websites can be used on this device and for how
> long. To apply these rules, WardYou needs Android's **accessibility service**.
>
> **What it does:**
> • sees **which app is open** to block apps that aren't allowed or that are outside the allowed time or limit;
> • in browsers, reads **only the website address** (the address bar) to block sites your guardian chose;
> • prevents WardYou from being turned off or uninstalled without your guardian knowing.
>
> **What it does NOT do:** it doesn't read page content, messages, passwords or what you type.
> None of this leaves the device: the check happens right here.
>
> A permanent "WardYou Protection is active" notification shows this device is supervised.
>
> [ Agree and continue ]  [ Not now ]

### 2.2 Acessibilidade: antifurto num aparelho adulto (só se o GP-13 mantiver esse uso)

**pt-BR**
> **Travar a tela no roubo**
>
> Com o Modo Guarda armado, se alguém arrancar o celular da sua mão, o WardYou pode **travar a tela na hora**,
> e aí só a sua digital ou o seu PIN desbloqueiam. Para isso ele usa o **serviço de acessibilidade** do Android,
> **apenas** para o comando "bloquear tela".
>
> Neste uso o WardYou **não lê** nada da tela, nem os apps que você abre, nem o que você digita, e nada é enviado.
> Você pode desligar quando quiser em Ajustes → Acessibilidade.
>
> [ Concordo e continuar ]  [ Agora não ]

**en**
> **Lock the screen if your phone is snatched**
>
> With Guard Mode armed, if someone snatches your phone, WardYou can **lock the screen immediately**, so only your
> fingerprint or PIN unlocks it. To do this it uses Android's **accessibility service**, **only** for the
> "lock screen" action.
>
> For this purpose WardYou **does not read** anything on your screen, the apps you open or what you type, and
> nothing is sent anywhere. You can turn it off anytime in Settings → Accessibility.
>
> [ Agree and continue ]  [ Not now ]

### 2.3 Localização em segundo plano

Requisitos [answer/9799150]: conter "localização", uma frase de segundo plano e **todos** os recursos.

**pt-BR**
> **Compartilhar sua localização com a família**
>
> O WardYou coleta dados de **localização** para permitir **alertas de chegada e saída das zonas seguras**
> (casa, escola), **mostrar sua posição no mapa da família**, **acompanhar seus trajetos compartilhados** e
> **enviar sua localização junto com um SOS**, **mesmo quando o app está fechado ou não está em uso**.
>
> Só os membros da sua família no WardYou veem sua localização. Ela não é usada para anúncios nem vendida.
> Enquanto o compartilhamento estiver ligado, uma notificação fica visível. Você pode desligar quando quiser em
> **Configurações → Consentimentos**.
>
> Na próxima tela, escolha **"Permitir o tempo todo"**.
>
> [ Concordo e continuar ]  [ Agora não ]

**en**
> **Share your location with your family**
>
> WardYou collects **location** data to enable **safe-zone arrival and departure alerts** (home, school),
> **show your position on the family map**, **follow the trips you share** and **send your location with an SOS**,
> **even when the app is closed or not in use**.
>
> Only members of your WardYou family can see your location. It is never used for ads or sold. While sharing is
> on, a notification stays visible. You can turn it off anytime in **Settings → Consents**.
>
> On the next screen, choose **"Allow all the time"**.
>
> [ Agree and continue ]  [ Not now ]

### 2.4 Acesso de uso e apps instalados (aparelho da criança)

**pt-BR**
> **Tempo de tela e lista de apps**
>
> Para seu responsável ver e ajustar o tempo de tela, o WardYou precisa do **acesso de uso** do Android. Com ele, o
> WardYou envia ao seu responsável a **lista de apps instalados** neste aparelho e **quanto tempo cada app foi usado
> por dia**. O conteúdo do que você faz nos apps não é lido.
>
> [ Concordo e continuar ]  [ Agora não ]

**en**
> **Screen time and app list**
>
> So your guardian can see and adjust screen time, WardYou needs Android's **usage access**. With it, WardYou sends
> your guardian the **list of apps installed** on this device and **how long each app was used per day**. What you
> do inside apps is not read.
>
> [ Agree and continue ]  [ Not now ]

### 2.5 Device Admin (impedir desinstalação)

**pt-BR**
> **Impedir que o WardYou seja removido**
>
> Ativando o administrador do aparelho, o WardYou **não pode ser desinstalado** sem que seu responsável saiba. Ele
> também pode travar a tela (antifurto). O WardYou **não** apaga dados nem muda sua senha. Para remover, o
> responsável desativa a proteção pelo app dele.
>
> [ Concordo e continuar ]  [ Agora não ]

**en**
> **Prevent WardYou from being removed**
>
> When device admin is on, WardYou **can't be uninstalled** without your guardian knowing. It can also lock the screen
> (anti-theft). WardYou does **not** erase data or change your password. To remove it, your guardian turns off
> protection from their app.
>
> [ Agree and continue ]  [ Not now ]

---

## 3. Política de privacidade e exclusão de conta (campos do Console)

- **URL da política de privacidade:** `https://wardyou.com/privacidade` (a publicar; ver GP-31).
- **URL de exclusão de conta:** `https://wardyou.com/excluir-conta` (a publicar; ver GP-30). A página precisa:
  citar "WardYou", ter passos e formulário/e-mail **sem exigir o app**, dizer **o que é apagado** (conta, perfil,
  foto, localizações, dispositivos, consentimentos, vínculos de família, SOS, tarefas) e **o que é retido e por
  quanto tempo** (ex.: registros de auditoria por obrigação legal). O prazo vai no texto: o site em construção usa
  `accountDeletionDays: 30`.
- **Exclusão parcial de dados sem apagar a conta?** Sim, se "revogar consentimentos" e "excluir trajeto" contarem.
  Responder "Sim" só se o jurídico concordar.

---

## 4. Respostas do Data safety (rascunho)

Visão geral:
| Pergunta | Resposta proposta |
|---|---|
| O app coleta ou compartilha algum dos tipos de dados exigidos? | **Sim** |
| Todos os dados são criptografados em trânsito? | **Sim** (API só HTTPS/WSS) [conferir: `EXPO_PUBLIC_API_BASE_URL` é https no QA] |
| O usuário pode pedir a exclusão dos dados? | **Sim**, desde que o GP-30 esteja implementado. **Não responda "Sim" antes** |
| Revisão de segurança independente (MASA)? | Não (opcional) |
| Compromisso com a política Families? | Não se aplica: público-alvo 18+ |

Tipos de dados ("Coletado" = sai do aparelho; "Compartilhado" = vai a **terceiro**, que não é a família):

| Categoria → tipo | Coletado | Compartilhado | Opcional? | Finalidades | Observação |
|---|---|---|---|---|---|
| Localização → **Precisa** | Sim | Não* | Opcional (o usuário liga e desliga o compartilhamento) | Funcionalidade do app | *Mostrar a posição para a família é transferência **iniciada pelo usuário**, que a Play não conta como "compartilhamento" (answer/10787469). Só vale se o compartilhamento for **opt-in** (GP-15) |
| Localização → Aproximada | Sim | Não | Opcional | Funcionalidade do app | A política cita modo "aproximado" por dispositivo |
| Informações pessoais → Nome | Sim | Não | Obrigatório | Funcionalidade, Gerenciamento da conta | |
| Informações pessoais → E-mail | Sim | Não | Obrigatório | Gerenciamento da conta, Comunicações (e-mails transacionais) | |
| Informações pessoais → Telefone | Sim | Não | Opcional | Funcionalidade | |
| Informações pessoais → IDs de usuário | Sim | Não | Obrigatório | Gerenciamento da conta | |
| Fotos e vídeos → Fotos | Sim | Não | Opcional | Funcionalidade (foto de perfil) | |
| Informações de saúde → Informações de saúde | Sim | Não | Opcional | Funcionalidade | Remédios/check-ins do modo idoso (`routes/elder.ts`) |
| Atividade no app → **Apps instalados** | Sim | Não | Opcional (só aparelho de criança com política) | Funcionalidade (controle parental) | `POST /parental/my-apps` |
| Atividade no app → Interações com o app / Outras ações | Sim | Não | Opcional | Funcionalidade | Tempo de uso por app (`/usage-summary`), tarefas concluídas, pedidos de tempo extra, eventos de SOS |
| Atividade no app → Outro conteúdo gerado pelo usuário | Sim | Não | Opcional | Funcionalidade | Nomes de zonas, tarefas e lembretes criados pelo responsável |
| Navegação na Web → Histórico | **Não** | Não | — | — | Só se for confirmado que o host lido **nunca** sai do aparelho (ver §1.1) |
| Informações e desempenho do app → Diagnóstico | Sim [inferido: nível de bateria, estado da proteção, heartbeat] | Não | Obrigatório no aparelho da criança | Funcionalidade | `POST /parental/heartbeat`, bateria em `deviceService` |
| IDs do dispositivo ou outros | Sim | Não | Obrigatório | Funcionalidade (push FCM, registro do aparelho) | Token FCM, ID do dispositivo |
| Mensagens, Contatos, Calendário, Áudio, Arquivos, Finanças | Não | — | — | — | Depois da remoção de RECORD_AUDIO/armazenamento (GP-21) |

Provedores de serviço (não contam como "compartilhamento"; citar na política): Microsoft Azure (hospedagem
API/banco), Google Firebase Cloud Messaging (push), Google Maps Platform (mapas) e o provedor de e-mail transacional
(ACS, conforme o SUMMARY).

---

## 5. Roteiros dos vídeos de demonstração

Regras gerais: gravar no **build que vai para revisão** (AAB instalado pela trilha interna), tela inteira com
`adb shell screenrecord` ou o gravador do sistema, idioma **en** (ou pt com legenda em en), sem cortes que escondam
passos. Subir no YouTube como **não listado**. Usar conta de teste, sem dados reais de criança.

### 5.1 Acessibilidade (≈ 90–120 s)
1. (0:00) Abrir o WardYou no **aparelho da criança**, já vinculado à família de teste.
2. (0:05) A home mostra "Acessibilidade desligada" → tocar.
3. (0:10) **Tela de divulgação 2.1** inteira na tela; rolar devagar se precisar.
4. (0:25) Tocar **"Agora não"** → voltar à home, a proteção segue desligada e nada é aberto. (Fluxo de **recusa** é obrigatório.)
5. (0:35) Tocar de novo → divulgação → **"Concordo e continuar"**.
6. (0:45) Ajustes do Android → Acessibilidade → "Proteção WardYou" → ligar → aceitar o diálogo do sistema.
7. (1:00) Voltar ao WardYou: o card fica verde e aparece a notificação persistente "Proteção WardYou ativa".
8. (1:10) **Recurso central:** abrir um app bloqueado pela política (ex.: um jogo) → aparece a tela "App bloqueado" com "Pedir liberação".
9. (1:25) Abrir o Chrome num domínio bloqueado → a página é bloqueada.
10. (1:40) [se o GP-13 for mantido] No aparelho adulto: armar o Modo Guarda → divulgação 2.2 (recusar e aceitar) → simular a arrancada → a tela trava.

### 5.2 Localização em segundo plano (≤ 30 s, exigência da Play)
1. (0:00) Abrir o WardYou (adulto) → Configurações → Consentimentos → ligar "Compartilhar localização".
2. (0:04) **Divulgação 2.3** visível → "Concordo e continuar".
3. (0:09) Prompt do sistema → "Permitir o tempo todo".
4. (0:13) Mostrar a zona "Escola" já criada.
5. (0:16) **Fechar o app** (gesto de recentes) e mostrar a notificação persistente.
6. (0:20) Simular a entrada na zona (deslocamento real ou mock location no aparelho de teste, mostrado na tela).
7. (0:25) Aparelho do responsável recebe "chegou em Escola".

### 5.3 Foreground services (um vídeo com capítulos ou um por tipo)
- **Shield (specialUse):** responsável aplica a política → aparelho da criança mostra a notificação "Proteção WardYou ativa" → app bloqueado barrado com o WardYou fechado.
- **Antifurto (specialUse):** usuário arma o Modo Guarda (aba SOS) → notificação "Modo Guarda ativo" → tela apagada → arrancada → alarme.
- **Sirene (specialUse):** a partir do passo anterior → sirene tocando → app removido dos recentes → sirene continua → digital desliga.
- **Location:** usuário inicia um trajeto → notificação de compartilhamento → app fechado → responsável vê a posição andando.

### 5.4 Full-screen intent (se o Console pedir)
- Aparelho com a sobreposição negada → abrir um app bloqueado → a tela de bloqueio chega pelo full-screen intent. Mostrar também o caminho de Ajustes onde o usuário concede a permissão.

---

## 6. Ficha da loja (store listing)

> Os textos **divulgam o monitoramento**, como a política de stalkerware exige (answer/9888380), falam com o
> **responsável** (público-alvo 18+) e não usam "espião", "secreto", "melhor" nem "#1". Contagens conferidas com
> `node` (caracteres Unicode).

### pt-BR

**Título (29/30):**
```
WardYou: Segurança da Família
```

**Descrição curta (76/80):**
```
Localização da família, SOS, trajetos seguros e controle parental no Android
```

**Descrição longa (2424/4000):**
```
WardYou ajuda a sua família a se cuidar: veja no mapa onde cada um está, receba alertas quando alguém chega ou sai de casa e da escola, acione um SOS com um toque e acompanhe quem está em trajeto até chegar.

PARA A FAMÍLIA
• Mapa da família: cada membro escolhe compartilhar a própria localização e pode desligar quando quiser.
• Zonas seguras: alertas de chegada e saída de lugares como casa e escola.
• Trajetos compartilhados: acompanhe uma viagem até o destino, mesmo com o app fechado.
• SOS: um toque avisa a família com a sua localização.
• Modo idoso: tela simples, SOS grande e lembretes de remédio.
• Antifurto (Modo Guarda): se o celular for arrancado da sua mão, o alarme dispara e a tela é travada.

CONTROLE PARENTAL (ANDROID)
• Escolha quais apps a criança pode usar e defina limites diários e horários.
• Bloqueie sites no navegador.
• Tarefas e recompensas: a criança ganha tempo extra ao concluir tarefas.
• Pedidos de liberação e de mais tempo chegam para o responsável aprovar.

TRANSPARÊNCIA E MONITORAMENTO
O WardYou é um app de controle parental e de compartilhamento de localização. No aparelho da criança ele monitora o uso de apps, os sites abertos no navegador e a localização, de acordo com as regras definidas pelo responsável. Esse aparelho mostra uma notificação permanente informando que está protegido, e o ícone do WardYou fica sempre visível. Adultos só compartilham a própria localização se escolherem e podem desligar a qualquer momento. O WardYou não deve ser usado para monitorar outro adulto.

PERMISSÕES USADAS
• Acessibilidade (aparelho da criança): para aplicar os bloqueios de apps e sites definidos pelo responsável. Lê apenas o app aberto e o endereço do site, nunca o conteúdo das páginas, mensagens ou senhas, e essas informações não saem do aparelho.
• Acesso de uso: para contar o tempo de tela por app.
• Localização em segundo plano: para alertas de zonas seguras, mapa da família, trajetos e SOS com o app fechado.
• Administrador do dispositivo (opcional): para impedir que o app seja desinstalado sem o responsável saber e para travar a tela no antifurto.

PRIVACIDADE
Sua localização é vista apenas pelos membros da sua família no WardYou. Não vendemos dados e não usamos sua localização para anúncios. Você pode exportar seus dados e pedir a exclusão da sua conta pelo app ou pelo site.

Os recursos de controle parental de apps e sites estão disponíveis no Android.
```

### en

**Title (22/30):**
```
WardYou: Family Safety
```

**Short description (74/80):**
```
Family location, SOS, safe trips and parental controls for Android devices
```

**Full description (2277/4000):**
```
WardYou helps your family look out for each other: see where everyone is on the map, get alerts when someone arrives at or leaves home and school, send an SOS with one tap, and follow a family member's trip until they arrive.

FOR THE WHOLE FAMILY
• Family map: each member chooses to share their own location and can turn it off anytime.
• Safe zones: arrival and departure alerts for places like home and school.
• Shared trips: follow a trip to its destination, even with the app closed.
• SOS: one tap alerts your family with your location.
• Senior mode: a simple screen, a big SOS button and medication reminders.
• Anti-theft (Guard Mode): if your phone is snatched from your hand, an alarm sounds and the screen locks.

PARENTAL CONTROLS (ANDROID)
• Choose which apps your child can use and set daily limits and schedules.
• Block websites in the browser.
• Tasks and rewards: kids earn extra time by completing tasks.
• Requests for access or more time go to the parent for approval.

TRANSPARENCY AND MONITORING
WardYou is a parental control and location sharing app. On a child's device it monitors app usage, websites opened in the browser and location, according to the rules set by the parent or guardian. That device shows a permanent notification saying it is protected, and the WardYou icon always stays visible. Adults only share their own location if they choose to and can turn it off at any time. WardYou must not be used to monitor another adult.

PERMISSIONS WE USE
• Accessibility (child's device): to apply the app and website blocks set by the parent. It reads only the open app and the website address, never page content, messages or passwords, and this information never leaves the device.
• Usage access: to count screen time per app.
• Background location: for safe-zone alerts, the family map, trips and SOS while the app is closed.
• Device admin (optional): to prevent the app from being uninstalled without the parent knowing and to lock the screen for anti-theft.

PRIVACY
Your location is visible only to members of your WardYou family. We don't sell data and we don't use your location for ads. You can export your data and request account deletion in the app or on our website.

App and website parental controls are available on Android.
```

> ⚠️ Antes de publicar a ficha: (1) tirar "Antifurto" e "Modo idoso" da descrição se não estiverem estáveis
> no build da revisão. O revisor testa o que está escrito. (2) Se o GP-15 (opt-in) **não** for feito, a frase
> "cada membro escolhe compartilhar" fica **falsa** e precisa sair. Prefira corrigir o produto.
