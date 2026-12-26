# WardYou React Native — Status & Roadmap

> Status vivo do projeto. **Atualizar sempre que algo for concluído.** Histórico detalhado fica no git;
> aqui só o que importa pra retomar: **o que está aberto** + runbooks. Última rodada: 2026-07-10 (time de
> 8 agentes especialistas criado — ver `docs/ARQUITETURA-AGENTES.md` — trabalhou em paralelo: fix do push
> de nova tarefa, fix do Settings-essentials nativo, correções de frontend, LGPD reforçado, pesquisa de
> mercado, cor de marca corrigida pro azul real, **bateria de QA real rodada no emulador Android** via adb
> (login/settings/family/SOS hold/child/trip em background — ver seções "QA no emulador" abaixo) —
> **nenhum código foi alterado a partir dos achados de SOS/Accessibility/trip** (são pendências de
> validação em device real, não fixes aplicados ainda). **5ª rodada (2026-07-10): 4 bugs visuais de
> device corrigidos e verificados no emulador** (splash, SOS, modais, botões trajeto — ver "Correções de
> UI" abaixo + checklist Play Store no doc de agentes §8). Último APK: `wityu-20260829-rebrand-api11.apk`
> (= `wityu-latest.apk`, 2026-08-29). Emulador Android (`wityu_test`, AVD x86_64) disponível localmente pra QA — AVD
> é x86_64, então testes locais usam um build `-PreactNativeArchitectures=x86_64` à parte do arm64 de produção.
> **Todo o código acionável foi entregue** — o que resta é validação em aparelho (usuário) + ações externas
> (Google OAuth público, LGPD, pagamentos, Play Store) — ver seções abaixo.

## 🆕 2026-12-26 — padrão global (nenhuma tela, texto ou regra supõe o Brasil)

O fundador viu números brasileiros na tela de SOS: "o aplicativo será global (…) não vamos colocar
números". Um agente fez a auditoria (22 itens). O padrão está em [docs/PADRAO-GLOBAL.md](docs/PADRAO-GLOBAL.md).

- **SOS sem números de telefone** em nenhuma tela, nem os do país do aparelho.
- **Fuso e idioma sem push**: antes só iam junto com o token de notificação; quem recusava avisos tinha o
  "hoje" calculado em São Paulo. Agora há `PUT /devices/locale`, e o padrão do servidor é UTC e inglês.
- **Erros**: login, cadastro e tarefas mostravam a mensagem interna em português. Agora `code` → `errors.*`.
  Junto apareceu um defeito: o cadastro aceitava senha de 6 letras e o servidor exige 8.
- **Servidor em 4 idiomas**: e-mail de senha, página de senha e página do convite.
- **Região do telefone**: 12 h/24 h, pés/metros, início da semana, ordem do endereço, mapa.
- **Android**: o padrão nativo passou a ser inglês (`values/`); português foi para `values-pt/`.
- **Guarda das Configurações em qualquer idioma**: `AppBlockSystemLabels.kt` lê do próprio telefone como ele
  escreve "Forçar parada" etc. Dois furos em português saíram daí: o Android 12 escreve "Forçar
  fechamento", e o desinstalador `com.miui.global.packageinstaller` não era vigiado.
- **Horário de verão**: "ontem" era "24 horas a menos"; agora é pelo calendário.
- **Site**: en/es/fr sem LGPD/ANPD como lei do leitor e sem 190/192.
- **Mais de uma família**: o SOS ia só para `families[0]`. Agora o servidor avisa todas as famílias ativas de quem
  aciona (`activeFamiliesOf` em `routes/sos.ts`); `sos_events.FamilyId` guarda uma só e NÃO define mais quem vê ou
  age. Zonas, convite, membros e permissões usam `FamilyPicker`. `e2e-two-families.mjs`
  (13 casos) prova pedidos, tarefas, limite, mapa e zonas dos dois lados. A API lista participações, não pessoas:
  telas sobre pessoas passam por `onePerPerson`.
- **30 min em Doze, só com rede celular** (emulador): trajeto seguiu enviando posição (atraso de 9 a 33 s) e o
  Modo Guarda ainda disparou no fim (SOS em 1 s, trava em 3 s, sirene em 5 s). ⚠️ O emulador com
  `-no-snapshot-save` volta para um APK antigo: reinstalar e conferir o md5 antes de testar.
- **Antifurto no iPhone**: um único pico de 2,2G tocava a sirene. `snatchDetector.ts` repete a regra do
  `SnatchDetector.kt` (mesmos 9 casos); mudar um exige mudar o outro. Sem teste em iPhone.
- **Conferido em tela** (emulador em inglês dos EUA e em alemão, Android 14). Apareceram e foram corrigidos
  (`ad5db33`): a info do app do Android 14 puro é Compose e não responde a
  `findAccessibilityNodeInfosByText`, então ficava sem guarda; o instalador do Google guarda os textos sob
  `com.android.packageinstaller`; dois painéis pedidos juntos deixavam um preso na tela; a pausa após o bloqueio
  contava do início da leitura e bloqueava duas vezes. Sem regressão no Redmi.
- **Aberto**: textos legais, idade de consentimento por país, novos idiomas (ver o fim do padrão).
- **Backlog, por último** (decisão do fundador): sirenes de acordo com o país, geradas no ElevenLabs.

## 🆕 2026-12-26 — antifurto sem alarme falso no sofá; aviso fixo da criança diz a verdade

- **Antifurto (`5fa0c18`)**: o fundador largou o telefone no sofá e a sirene tocou. A regra antiga (3
  leituras >= 2,8G em 500 ms) aceita um impacto que quica. `SnatchDetector.kt` (Kotlin puro, 9 testes:
  `gradlew :app-block:testReleaseUnitTest`) trata o puxão como SUSPEITA e observa os 3 s seguintes:
  parou = descarta; seguiu forte = dispara. Queda livre antes exige mais; quem já corria não conta.
  Emulador com aceleração injetada pelo console: 4 cenários descartados, roubo dispara em 3 s.
  **Aberto:** calibrar com movimento real no Android 14; o log `wardyou-antifurto` traz cada suspeita e
  o motivo (`SUSPEITA`, `DESCARTADA`, `CONFIRMADO`, com o balanço em G por meio segundo).
  O detector do iOS (`useRushDetection.ts`) ainda dispara com um pico só.
- **Aviso fixo da criança (`02ae2b6`)**: dizia "Proteção ativa" com a acessibilidade morta. Agora usa a
  mesma medição do diagnóstico, com 60 s de folga após o processo subir.
- **Acessibilidade do Redmi voltou** ao instalar o APK novo: a troca de pacote faz o Android religar um
  serviço em "Crashed services".
- **Avisos no idioma do aparelho**: conferidos nos dois telefones (pt no Redmi, en no Android 14).
- **Início automático do MIUI**: com ele desligado, o Android 14 recusou religar o app após atualizar.

## 🆕 2026-12-23 — painel do responsável mentia com o app da criança fechado

- **Visto no Redmi:** o sistema mata o WardYou por falta de memória a cada ~6 h. Às 03:04 o MIUI
  **recusou religar** o serviço de acessibilidade (`AutoStartManagerService: Reject RestartService`):
  o início automático (`MIUIOP(10008)`) e a sobreposição tinham voltado a `ignore`. Eles tinham sido
  concedidos por `adb appops set`, que o MIUI não guarda na Central de Segurança. **Concessão por adb
  no Xiaomi não é durável**; o usuário real concede pela tela, aberta por `openAutostartSettings`.
- O app agiu certo: 5 min depois, o relato que vai junto com a localização disse `granted_not_running`
  e o servidor registrou a queda (e avisa o responsável).
- **Defeito (`b61cf8b`):** esse relato não atualizava `child_device_statuses`, a ficha que o painel do
  responsável lê. Com o app fechado, o responsável via a criança "desconectada desde ontem" e a
  acessibilidade LIGADA. Agora a ficha segue o relato (`deviceStatusPatch`, com teste). Conferido no
  QA: `isConnected: true, hasAccessibility: false`. API 263/263, e2e kids 91/91.
- A acessibilidade do Redmi está **parada** ("Crashed services"); só o fundador religa.

## 🆕 2026-12-22 (2ª parte) — itens "só automático" exercitados no emulador; 5 defeitos

Seis recursos que só tinham teste automático foram feitos pela tela (emulador Android 14, en-GB):
aceite de Termos, SOS sem rede, retomar viagem após reiniciar, revogar tudo, datas no formato do país,
mapa no país do aparelho. `docs/RECURSOS.md`: 77 aparelho real, 71 emulador, 11 só automático, 2 não testados.

Defeitos achados e corrigidos:
- **"Revogar tudo" furava a regra da criança** (`5b51939`): a criança derrubava o LocationSharing e o
  ParentalConsent concedidos pelo responsável. Também apagava o aceite dos Termos (provas não são
  permissões) e o app não invalidava o cache. e2e-launch 74/74, kids 91/91.
- **PIN ao tocar num aviso com o app aberto** (`9ad72bc`): pause/resume de milissegundos re-trancava.
  Ausência < 2 s não tranca.
- **PIN no meio do SOS** (`569f4c2`): a janela de permissão do Android trancava o app. `withoutRelock()`.
- **Viagem não retomava após reiniciar** (`f790cc5`): patch no `LocationTaskConsumer` do expo-location
  (mesma trava sha256). Conferido também sem sobreposição e sem isenção de bateria: o serviço sobe no
  BOOT_COMPLETED (liberação de 20 s que o Android dá a todo app) e as posições voltam a cada 30 s.
- Texto do SOS para quem tem família só com ele mesmo (4 idiomas).
- **Lista de apps da criança parou de chegar** (`a383316`): o telefone só reenviava quando a lista mudava;
  com o banco do QA recriado vazio, o responsável via 5 apps em vez de 46. Reenvio diário + log do resultado.

Redmi (criança) com o APK novo: acessibilidade seguiu ligada, home "Proteção completa", YouTube
bloqueado pela regra cobriu na hora; regra devolvida a "permitido".

## 🆕 2026-12-22 — código de liberação sem internet + preparação global

- **Código de liberação sem internet** (`baed630`, `b783b9d`): o responsável abre "Liberar sem internet"
  na tela da criança e gera um código de 8 números (15/30/60/120 min); a criança digita em "Tenho um código
  de liberação" e o celular se libera, conferido no próprio aparelho. Chave por criança =
  HMAC(JWT_SECRET, id) — sem tabela nova; os dois aparelhos guardam a chave quando estão online. Uso único,
  janela de 10 min (aceita a anterior e a seguinte), 5 erros travam 15 min, filtro de sites continua.
  Nativo grava `offline_release_until_millis` à parte do estado sincronizado. O uso fica numa fila e vai
  ao servidor quando a rede volta (`POST /parental/offline-release/redeemed`: auditoria
  `OfflineReleaseUsed` + push aos responsáveis). **Redmi em modo avião**: errado recusado, certo liberou o
  YouTube, repetido recusado, push chegou ao responsável 9 s após religar a rede, bloqueio voltou ao vencer.
- **Painel de bloqueio cobria o WardYou** (`ec800c4`): achado no teste acima; agora some ao abrir o app.
- **Produto global** (decisão do fundador): fuso de cada pessoa em vez de `ELDER_TZ` fixo (`220c10e`;
  guardado em `devices.PushLanguage` como `lang|zona`, sem mudança de schema — `ELDER_TZ` virou só o
  padrão de quem ainda não informou); número de emergência por país, datas pela região do aparelho e mapa
  no país (`6c271c6`); pushes do servidor no idioma de cada aparelho (`4f84bed`, catálogo
  `lib/pushMessages.ts`, 51 mensagens). QA: crianças 91/91, modos 95/95, trajetos 21/21, lançamento 69/69, tempo real 9/9.
- **Passada nova dos modos no emulador, depois das mudanças de fuso/idioma** (telefones desconectados):
  idoso em Lisboa com app em inglês — remédio das 04:41 avisou às 04:41:49 em inglês, "Tomei" visto pela
  cuidadora; dois adultos — sem aceite ninguém vê ninguém, outro membro não liga por ele (403), aceite
  pela tela libera a visão, revogar pede autenticação, corta na hora e desliga a tarefa; viajante —
  trajeto com companheiro de fora da família, "POST ok" a cada 30 s em movimento e o companheiro vê a
  posição, "Encerrar" fecha para todos, esconde a posição e solta o GPS. Presença fora de viagem: a
  tarefa usa precisão econômica, que no emulador só recebe posição quando outro app liga o GPS; com o
  Google Maps aberto e o WardYou em segundo plano, "POST ok" e o outro adulto viu a posição do emulador.
- **Fica para decisão do fundador**: textos legais por país (GDPR, DPO e representante na UE), idade de
  consentimento por país, pt-PT, relógio 12h nos EUA, semana
  começando no domingo, infra de produção elástica (Front Door, Container Apps 2+ réplicas, Web PubSub para
  o Socket.IO, Redis, Postgres General Purpose com HA) e regiões (Europa).

## 🆕 2026-12-21 (9ª parte) — dois adultos nos telefones reais + cartão velho no outro responsável

- **Defeito (`e17bf4c`)**: decidir um pedido da criança (tarefa, tempo extra, app) avisava só a criança.
  Com dois responsáveis, quem não decidiu ficava com "Aprovar/Recusar" na home para sempre — visto no
  Android 14 do responsável. Agora o evento vai à criança e a todos os responsáveis
  (`emitDecision` em `parentalService.ts`); o app também atualiza placar e pedidos. Conferido no
  telefone: o segundo adulto aprovou e o cartão sumiu em menos de 5 s. e2e-kids 89/89.
- **Dois adultos no aparelho real**: segundo adulto de teste na família do QA. Sem aceite ninguém vê
  ninguém; ele não consegue aceitar pelo responsável (403). Com o aceite do responsável, a posição REAL
  do celular dele (bateria 83%) chegou ao outro; ao revogar, sumiu na hora e o celular parou de coletar
  (tarefa de presença desregistrada, notificação fixa removida). O segundo adulto ao ligar apareceu no
  mapa do responsável. Estado final do responsável: compartilhamento desligado, como antes.
- Observação: o app só relê o consentimento ao voltar ao primeiro plano. Mudado pelo próprio app vale na
  hora; mudado por outro caminho (só servidor) vale na próxima abertura.
- Bloqueio e tarefas reconferidos no Redmi com o APK atual (painel apareceu; tempo subiu após aprovar).

## 🆕 2026-12-21 (8ª parte) — teste de carga e correções de escala

Pedido do fundador: "use o quanto for necessário para garantir os testes e qualidade, pode ser usado por
milhões". Medições e conclusões em [docs/launch/08-escala-e-seguranca.md](docs/launch/08-escala-e-seguranca.md)
(seção "Medido no QA").
- **Uma réplica do QA (0,25 vCPU) satura em ~25 pedidos/s**: CPU da API em 100%, banco em 10%.
  ~9 ms de núcleo por pedido; login ~75 ms (PBKDF2). Prisma sem motor Rust foi testado e é pior (descartado).
- `7689e72` cadastro limitado por rede (60/h por IPv4 ou /64; `REGISTRATIONS_PER_NETWORK_HOUR`, QA = 2000
  por causa das baterias e2e). Conferido que `request.ip` no QA é o IP público do cliente.
- `9df41e3` **defeito**: tarefa recorrente pagava duas vezes entre 21h e 24h (comparava instante com rótulo
  de data). Achado pelo e2e-kids às 21h40; 87/87 depois da correção, no mesmo horário.
- `a72f3cb` consentimento do mapa em lote (zero diferenças contra a função antiga no QA); lista de trajetos
  sem UPDATE por leitura.
- `2c2478a` app: com tempo real conectado, mapa a cada 120 s e SOS a cada 60 s (antes 20/20/30 s); ao
  reconectar, refaz SOS e mapa. Emulador: marcador do mapa mudou ~4 s após posição nova.
- e2e no QA após tudo: trips 21/21, modes 95/95, kids 87/87, launch 69/69, approval 9/9.

## 🆕 2026-12-21 (7ª parte) — avaliação de escala e segurança

Pedido do fundador: arquitetura para milhões de clientes, picos, ataques e camadas de segurança.
Avaliação completa em [docs/launch/08-escala-e-seguranca.md](docs/launch/08-escala-e-seguranca.md).
Em resumo: serve para o teste fechado, mas não para milhões (processo único com estado na memória,
`location_events` sem partição, agendador que relê tudo por minuto, teto GLOBAL de 600 cadastros/h).
Corrigido já (`715b242`): a última posição (mapa, aparelhos, trajeto) usava o `distinct` do Prisma,
que lê todas as linhas e filtra no Node; agora é `DISTINCT ON` no banco.

## 🆕 2026-12-21 (6ª parte) — SOS disparado sem rede agora sai quando a rede volta

**Defeito crítico achado no emulador** (`700d966`): SOS segurado em modo avião ficava em "Enviando o
alerta…" para sempre e **não chegava nem com a rede de volta** (mais de 2 min conferidos no
`/sos/incoming`). Causas: o OkHttp do React Native no Android é criado com timeouts 0 (= infinito,
`OkHttpClientProvider.kt`), então o pedido feito sem rede pendurava; e o SOS só tinha 2 novas tentativas.

- `apiClient`: toda chamada tem tempo limite (30 s; o SOS usa 15 s por tentativa); falha de rede e
  tempo esgotado viram `NetworkError`.
- SOS (`features/sos/sosRetry.ts`, com teste): falha de rede é reenviada por 30 min (2 s, 5 s, 10 s,
  depois a cada 15 s); 5xx 4 vezes; 4xx nunca. Repetir é seguro: o servidor junta SOS duplicados.
- Tela de SOS e home do idoso: "Sem conexão agora. O alerta sai sozinho assim que a rede voltar" (4 idiomas).
- **Conferido no emulador** com o APK novo: 1 min em modo avião, rede de volta às 23:56:46Z, o alerta
  chegou às 23:56:58Z com posição e a tela passou a "Enviado para 1 pessoa".
- Também visto hoje: depois de "Forçar parada" o Android **descarta** o push (FCM `result=CANCELLED`),
  então o push que retoma o trajeto só funciona quando o sistema matou o app, não quando o usuário forçou
  a parada. Limite do Android, não defeito.

## 🆕 2026-12-21 (5ª parte) — modos idoso e viajante no Xiaomi real

Com autorização do fundador, o Android 14 do responsável (`eb2b48c0`) virou idoso e depois viajante
(`pm clear` + `pm grant` das permissões; o app não é Device Admin ali e o Modo Guarda estava desarmado),
e voltou para `responsavel@wardyou.test`, com a trava por digital padrão. Sem screenshot nesse aparelho:
tudo por `uiautomator` (o `emu.py` agora aceita `EMU_SERIAL`).

- **Idoso:** consentimentos pela tela; a cuidadora só passou a ver a posição depois de ligar. Remédio
  apareceu na home; push "Hora do remédio" às 20:15; "Tomei" chegou à cuidadora; "Estou bem hoje";
  SOS com posição, encerrado pelo idoso. **A presença do idoso não usa GPS**: nenhum pedido de GPS do
  WardYou no `dumpsys location`, só Wi-Fi/rede a cada 12 min.
- **Viajante:** trajeto criado pela tela; companheira (API) entrou e o push chegou; "Bateria baixa no
  trajeto" (12%) e "Possível falta de bateria" (8%, ~10 min de silêncio) chegaram ao telefone; modo
  parado às 20:23 com GPS desligado; SOS chegou à companheira com posição.
- Diagnóstico da home: com o Autostart da MIUI caído após o `pm clear`, mostrou "Proteção limitada";
  religado, voltou a "Proteção completa".
- Lembrete de remédio usa o canal `wardyou_sos_v2` (vibração longa): de propósito, todo push
  `highPriority` vai nele.
- 57 contas de teste removidas do QA.

## 🆕 2026-12-21 (4ª parte) — GPS adaptativo no trajeto (bateria)

Pedido do fundador: o celular do viajante não pode morrer no meio do trajeto. Commits `4f9727a`,
`a53c922`, `1ba1cd9`, `02d6981`. API no QA (`r1221190005`); APK instalado no Android 14 do responsável.

**Antes:** GPS `HIGH_ACCURACY` a cada 10 s durante o trajeto inteiro, parado ou não, e um POST por ponto.

**Agora** (`apps/mobile/src/services/location/tripPowerRules.ts`, regra pura com 11 testes):
- andando: GPS a cada 15 s, o sistema junta os pontos e o app envia a cada 30 s (60 s abaixo de 30%);
- parado há 3 min: `Balanced` (Wi-Fi/rede) a cada 2 min, envio a cada 5 min ou se andar 75 m;
- 15% ou menos fora da tomada: modo economia (histerese até 20%);
- toda troca de modo envia na hora; cada envio manda `nextReportSeconds`. O servidor usa isso para a
  cutucada de retomada (não acorda o GPS por um silêncio planejado) e para o aviso de bateria.
- API (`lib/tripBattery.ts`): push "Bateria baixa no trajeto" (≤15%, uma vez por trajeto) e
  "Possível falta de bateria" com a última posição (≤10% e silêncio maior que o dobro do ritmo; agendador).

**Defeito achado no aparelho e corrigido (`02d6981`):** o `expo-location` recusava trocar as opções
com o app em segundo plano (`ForegroundServiceStartNotAllowedException`) e o erro era engolido. O app
decidia "parado", mas o GPS seguia ligado. Patch local em `apps/mobile/patches/expo-location/` (mesmo
script do expo-task-manager; `expo-location` entrou em `buildFromSource`). Isso também afetava a
retomada por push.

**Medido no Xiaomi 22101320G (Android 14), Wi-Fi:** após o patch, `gps provider request = OFF` ao
parar; com Doze forçado, um ponto a cada 2 min e envio a cada ~6 min. O batterystats estimou
**12,3 mAh de GPS em 16 min ligado** (mais que todo o resto do app) e zero no modo parado.
**Volta para "andando"** (mesmo aparelho, localização de teste via `cmd location providers`, removida depois): deslocamento de 300 m às 19:49:42, `still -> moving` às 19:50:29, GPS de volta a 15 s e POST na hora; o mapa do QA mostrou a posição nova. No emulador o `geo fix` só move o provedor GPS, e o modo parado (Balanced) não o enxerga: lá a troca não aparece, limite do emulador.
**Não medido:** o gasto com dados móveis e um deslocamento físico de verdade.

Testes: app 254/254, API 228/228; e2e no QA: trajetos 21/21, modos 95/95, crianças 87/87 (a checagem
de uso em dobro falhava às vezes por usar um admin que a corrida de rebaixamento podia tirar; corrigida).

## 🆕 2026-12-21 (3ª parte) — todos os modos testados; inventário em `docs/RECURSOS.md`

**Lista completa de recursos com a marca de teste de cada um: [docs/RECURSOS.md](docs/RECURSOS.md)**
(149 recursos: 52 em aparelho real, 81 no emulador, 14 só em teste automático, 2 não testados).
Commits `7f6a48f`..`9b9029c` (branch `qa-environment`). Último APK nos dois telefones e no emulador.

Testes: app 241/241, API 224/224, typecheck limpo; e2e no QA: crianças 87/87, lançamento 69/69,
trajetos 18/18, antifurto 37/37, aprovação 9/9, modos 95/95.

**Defeitos achados e corrigidos nesta parte (todos verificados):**
- `091d68a` **tempo da criança contado em dobro**: o app esquecia o próprio registro de aparelho em
  qualquer falha do `PUT /devices/push-token` (uma abertura sem internet bastava) e criava outro; o
  servidor somava os dois e a criança era bloqueada antes da hora. Agora só esquece com 403/404, e o
  servidor conta cada celular uma vez (`usagePerPhone`, mesmo nome + plataforma, vale o maior relatório).
- `a6a6328` item "O Android pode pausar o WardYou" **impossível de resolver**: com acessibilidade ligada ou
  administrador do dispositivo o próprio Android isenta o app e a chave fica cinza
  (`HibernationPolicy.ExemptServicesLiveData`, igual do Android 12 ao 16). Isenção de bateria NÃO conta.
- `3315564` app abria em branco sem internet (agora: último perfil, `lastProfile.ts`; telas vazias com
  `useEmptyText` dizem que não carregaram) · trava do app aparece em telefone só com PIN.
- `2ab2e45` pausar agia só no próximo ciclo; diálogos do sistema (compartilhar, escolher foto, senhas,
  portal de Wi-Fi) eram bloqueados e contados — lista em 3 lugares: `AppBlockCategories.kt`,
  `enforcementLogic.ts`, `apps/api/src/lib/usageCounting.ts`.
- `e0d6d3b` painel de bloqueio, avisos fixos e sirene no idioma do app (`AppBlockLang.kt`).
- `cd7c6da`/`ef1d25c` convites: motivo certo, não se perdem sem rede, idoso e criança vão para a própria tela.
- `c8b676e` sair da família e remover membro; o celular da criança é liberado na hora.
- `9b9029c` botão "Desbloquear" da trava do app centralizado.
- `fa4ff6e` limpeza de contas e2e do QA (352 removidas).

**Não testado:** cancelar o alarme nos 5 s com PIN (a tela trava 2 s após o arranque, sobram ~2,5 s);
antifurto 30 min com tela apagada + bateria; login Google (escondido); e-mail de troca de senha (QA sem
ACS); iPhone. Limites conhecidos: ver `docs/RECURSOS.md`.

**Decisão registrada:** a lista de remédios do idoso NÃO fica em cache offline (sem saber o que já foi
tomado, o app poderia mandar repetir uma dose).

## 🆕 2026-12-21 — bateria da criança, 2ª parte: filtro adulto, teclado, guarda de Configurações

Mesmos aparelhos e contas da rodada de 2026-12-20. Commits `2f73eb1`..`22bbdf1` (branch `qa-environment`).

**Recursos novos (código de agentes revisado + meu), todos commitados:**
- **Categorias de app** (`AppBlockCategories.kt`, `lib/appCategory.ts`) + horário por categoria + **limite de
  entretenimento** (soma de jogos/vídeo/social). Launcher e teclado não contam como uso.
- **Tarefas recorrentes com pontuação** (`taskRules.ts`, `taskRecurrence.ts`, `TaskScoreCard`), nota do pai
  na tarefa aprovada, botão Cancelar no "Pedir mais tempo".
- **"Bloquear conteúdo adulto" com um botão** (tela Sites bloqueados). Lista Block List Project `porn-nl`
  (Unlicense) = 952.250 domínios como impressões FNV-1a de 40 bits em `wardyou_adult_domains.bin` (2,86 MB,
  gerado por `scripts/build-adult-list.mjs`), busca binária no host e nos domínios-pai + palavras no host +
  **busca digitada** (`isAdultSearch`; "sexo"/"sex" ficam de fora de propósito). No servidor: sentinela
  `__wardyou.adult` dentro da coluna CSV `BlockedWebsites` (`lib/websiteList.ts`) — **sem mudança de schema**.
- **Guarda de Configurações** (`settingsGuard.ts` + espelho Kotlin): bloqueia detalhe da acessibilidade,
  Device Admin, desinstalar e os diálogos de **forçar parada / limpar dados**.

**Validado no Redmi (APK de 03:02):** lista carrega em 140ms com autoteste ok · `829pp.com` e
`m.camylive.com` (domínio-pai) bloqueiam, `example.com`/`essex-…` passam · digitar "videos porno" bloqueia
(`motivo=adulto-busca`), "receita de bolo de cenoura" não · teclado aparece e digita · atalhos do próprio
WardYou (Início automático, Janelas em 2º plano) abrem a Segurança do MIUI · **forçar parada continua
recusado mesmo na janela de confiança** (`tela=confirm acao=BLOQUEOU`, processo e acessibilidade intactos) ·
tempo extra aprovado credita ao vivo · SOS completo (localização, bateria, ack do pai → push "Alguém viu seu
SOS", encerrar pelo diálogo) · teste de sirene.

**Bugs achados e corrigidos (verificados no aparelho):**
1. **Teclado bloqueado como app** (`22bbdf1`): o Gboard caía no default-deny e a criança **não digitava em
   lugar nenhum**. Teclados habilitados + o padrão viraram essenciais e deixaram de ser listados como app.
   A linha antiga do Gboard sai da lista do pai pelo item 6.
2. **Atalhos de permissão do WardYou caíam no firewall** (`22bbdf1`): no MIUI, Informações do app,
   Início automático e Bateria moram em `com.miui.securitycenter`, que o default-deny bloqueia. Agora
   `openAppSettings`/`openHibernationSettings`/`openAutostartSettings` abrem uma **janela de confiança de
   60s em memória** (`trustAppInfoShortcut`); os diálogos de forçar parada/limpar dados seguem bloqueados.
   `Linking.openSettings()` trocado por `AppBlock.openAppSettings()` em localização, consentimentos e notificações.
3. **Patch do expo-task-manager nunca entrava no APK** (`d397677`): no SDK 56 os módulos vêm como **AAR
   pré-compilado** (`node_modules/<pkg>/local-maven-repo`) e editar o `.java` não muda nada. Fix:
   `expo.autolinking.android.buildFromSource: ["expo-task-manager", "unimodules-app-loader"]` em
   `apps/mobile/package.json` (o segundo é dependência `project(...)` do primeiro); o script de patch
   agora falha se a entrada sumir. Verificado no dex + 1º job de presença com `registro PRESERVADO`.
4. **UI** (`a6d666f`): barra de status clara no SOS (tela noturna), título estourando o card no aviso da
   criança, botões do diálogo de encerrar SOS ("Manter alerta"/"Encerrar alerta").

5. **Mensagens/Contatos/Gmail/Chrome caíam em "Social"** (`fea41b3`): o Android classifica SMS, contatos,
   e-mail e navegador como `CATEGORY_SOCIAL`, então "bloquear redes sociais" e o limite de entretenimento
   tiravam as mensagens da criança. Agora viram `Communication`/`Browser` (informativas); a API corrige o
   "Social" já gravado. Verificado no Redmi; WhatsApp/Instagram seguem Social.

6. **App desinstalado ficava para sempre na lista do pai** (decisão do fundador: remover). Quando o celular
   deixa de reportar um app, a API apaga a linha, se ela não tiver decisão do responsável (liberado, bloqueado,
   limite, emergência, liberação temporária). Não apaga nada se a criança usa 2+ celulares Android (as regras
   são da criança, não do aparelho; dois do mesmo nome contam como um) nem se faltar mais da metade dos apps
   (relatório parcial). Regras em `apps/api/src/lib/installedApps.ts`.
7. **Alerta de app novo se perdia** depois que o responsável salvava a tela de apps: ela regrava a lista
   inteira no nome dele e o relatório seguinte parecia o primeiro. Agora também conta como "já reportou"
   quando metade ou mais dos apps reportados já é conhecida.
   Itens 6 e 7: e2e-launch 65/65 no QA. No Redmi só por simulação de leitura (sairia só o Gboard): falta
   desbloquear o telefone e abrir o WardYou para o relatório real.

**Presença em 2º plano — VALIDADA** (APK com `fea41b3`): job com processo frio logo após instalar (fila →
JS → `POST ok`) e job **15 min depois, no mesmo processo** (`registro PRESERVADO`, `POST ok`); o mapa do
responsável mostrou `lastSeenAt`/localização do mesmo segundo e bateria 100.

**Limites conhecidos:** o Chrome mostra só o host na barra para URL normal, então `?q=porno` dentro de uma URL
não é visto (só texto digitado ou a busca do Google na barra) · aba anônima e navegadores dentro de apps
não passam pelo leitor de barra — **filtro por DNS/VPN é a próxima etapa possível (decisão do fundador)**.

**Ainda não validado:** tudo na tela do pai
(toggle adulto, tarefa recorrente, placar, limite de entretenimento) — o `eb2b48c0` desconectou e está com o
APK de 02:36 · categorias/limite de entretenimento no aparelho da criança · cenários restantes do Sinal
Alto, antifurto, alerta de app novo, limite diário esgotado, cerca com deslocamento.

## 🆕 2026-12-20 — bateria do modo criança em aparelho real (QA novo) + 3 bugs corrigidos

Redmi `1166437c` = criança (`crianca@wardyou.test`), `eb2b48c0` = responsável (`responsavel@wardyou.test`),
senha `Wardyou2026`, família "Familia QA" criada pela API no banco novo. Verificado por `dumpsys window`
(foco/overlay) + logcat, sem screenshot. Scripts de apoio ficaram no scratchpad da sessão (não versionados).

**Passou no aparelho:** login/perfil criança · heartbeat/online · localização em 2º plano · lista de apps (48) ·
uso diário · cerca (armada 1s após criar a zona) · push · tarefa criar→concluir→aprovar (+15 min) ·
Sinal Alto (tocou 1,6s após disparo) · firewall default-deny (app não liberado bloqueia) · liberar/bloquear app ·
liberar por 1h · pausa remota (API **e** tela do pai) · horário de dormir · horário nomeado blockAll ·
bloqueio de site no Chrome · limite diário por app · pedido de tempo extra (notificação no pai → aprovar na
tela do pai → crédito) · pedido de acesso a app (notificação no pai → aprovar → app abre).

**Bugs achados e corrigidos (todos verificados no aparelho):**
1. `4d8a76c` — tela de bloqueio **não saía** quando o pai liberava o app (ficava por cima até do launcher
   até o timer de 30s). Agora `setEnforcementState` reavalia o overlay: recolhido 174ms após o push.
2. `c451e5f` — **R8 removia `RNHeadlessAppLoader`** (só referenciado por string no manifesto): todo job
   headless com processo frio dava NPE em `TaskService.executeTask` → "WardYou parou" após update da Play,
   e localização/push em 2º plano mortos com o app fechado. `-keep` no `wardyou-proguard-rules.pro`.
   Verificado: job de localização com processo frio entregou posição sem crash.
3. `24627df` — aviso "App liberado" mostrava `com.miui.calculator` em vez de "Calculadora". API no QA.

**Não testado ainda (precisa do fundador):** sirenes (9 cenários restantes do Sinal Alto, antifurto), SOS
(alarme no aparelho do pai), aprovar pela UI do pai com o App Lock (digital) ligado, limite diário total
esgotado (o tempo extra já creditado hoje impede), alerta de app novo instalado, entrada/saída de cerca (exige
deslocamento). **Lacuna de produto:** o pai recebe "⚠️ Proteção desativada" mas não recebe "proteção
restabelecida" quando ela volta. **Limite conhecido:** com o app ainda bloqueado, HOME não recolhe a tela de
bloqueio (o launcher já está por baixo, não há evento) — some pelo botão Fechar ou em 30s.
⚠️ Instalar APK zera também o **Autostart do MIUI** (`appops set com.wardyou.app 10008 allow`), não só o overlay.

## 🆕 2026-12-19 — lacunas do Kids360 fechadas em código (NADA validado em aparelho)

Conferência das recomendações de `docs/launch/03-ux.md` §4 e `04-concorrencia.md` §7 contra o código.
Já existiam: alerta de app novo, ack do SOS, Premium escondido, Ajuda/Termos/Privacidade em Ajustes,
divulgação antes das permissões, seletores de hora. Implementado agora:

- **Sinal Alto** (D14 do 03-ux: o consentimento `DeviceStatus` prometia "tocar o aparelho" e nada
  existia). `POST /families/:familyId/members/:userId/ring` (+ `GET .../ring/last`,
  `POST /devices/ring/:ringId/ack`); só admin/responsável, exige `DeviceStatus` (criança: próprio ou
  parental; adulto: só o próprio), cooldown 60 s + teto de 5 em 10 min, ledger em `remote_commands`
  (CommandType 100), audit 56/57. Push FCM de dados com TTL 120 s; no aparelho toca `siren.wav` no
  `STREAM_ALARM` por 30 s via `AppBlock.startRing` (headless `wardyou-push-background`), notificação com
  "Estou bem", log `wardyou-ring`. **iOS: recusado** (`RING_PLATFORM_UNSUPPORTED`). Diagnóstico
  `ringScreen` (`degrada`, Android 14+ sem tela cheia). Kotlin compila (assembleRelease OK em 2026-12-19).
- **Uso de hoje por app** na lista de regras (`parental/[childUserId]/apps.tsx`, hook `useDailyUsage`
  sobre o `/usage-summary` que já existia).
- **Modelos de tarefa** (8 chips no modal de criar tarefa; contrato da API inalterado).
- **Ajustes**: Reportar problema (`mailto:contato@wardyou.com` com diagnóstico sem dado pessoal —
  **confirmar que a caixa existe**), Compartilhar, versão no rodapé. Criança não vê.
- **Convidar o outro responsável** (cartão na aba Família quando há criança e um único responsável).

**Falta:** roteiro de 10 passos em aparelho do Sinal Alto (app aberto / fundo / fechado / tela
apagada / silencioso / Não Perturbe / cooldown / offline).

**QA recriado em 2026-12-20 (brazilsouth).** O app "não carregava" porque o RG `wardyou` (API + banco)
tinha sido apagado em 2026-10-26 numa limpeza manual. Recriado vazio em brazilsouth (westus3 recusou
PostgreSQL em todas as zonas). URL nova: `https://wardyou-qa-api.blackmushroom-85bd7ed9.brazilsouth.azurecontainerapps.io`
(ver CLAUDE.md). e2e contra o QA novo: kids 71/71, trips 18/18, launch 60/60, approval-realtime 9/9.
Achado no e2e e corrigido: aprovar/recusar conclusão de tarefa devolvia 404 (em vez de 409) a quem
perdia a corrida quando a vencedora gravava antes da leitura (crédito sempre esteve correto).

## 🚀 PRÉ-LANÇAMENTO (2026-12-06) — LEIA ISTO PRIMEIRO

Rodada de 8 especialistas (jurídico, lojas, UX, concorrência, backend/segurança, app mobile, nativo
Android, site). **Plano consolidado e ordem de ataque: [docs/launch/00-PLANO-DE-LANCAMENTO.md](docs/launch/00-PLANO-DE-LANCAMENTO.md)**
— começar pela seção 0 (15 decisões do fundador) e seção 2 (16 bloqueadores de engenharia, E1–E16).

- **Veredito: não lançar ainda.** O que falta é quase todo conformidade: consentimento (LGPD + política
  de stalkerware da Play — adultos não podem ser monitorados "mesmo com permissão"), divulgação em
  destaque, exclusão de conta real, política publicada, AAB assinado. Android primeiro; iOS fase 2.
- **Corrigido e commitado nesta rodada** (`ce963a2`..`b24ad5d`): membro pendente via o mapa da família;
  release sem `.env` aceitava qualquer login (mocks); troca de conta herdava cache e pushes (inclusive
  SOS) da conta anterior; JWT sem iss/aud; rate limit; crash de `startForeground` derrubando a
  acessibilidade; `isMonitoringTool`; permissões sem uso (microfone/câmera); Modo Guarda declara na home
  aparelho sem senha de tela, falta de tela cheia (Android 14+) e de alarmes exatos.
- **Rodada de implementação (mesmo dia, `d6af1c3`..`2c0c27f`)**: contratos K1–K8 e decisões D4–D14
  implementados (relatórios em `docs/launch/impl/`). Kotlin **compilou**; APK 1.0.0 instalado no
  `eb2b48c0`. Detalhe do que entrou e do que ficou: `docs/launch/impl/*.md`.
- **API NÃO deployada no QA.** O QA está "Unavailable" e o token do `az` foi **revogado** (troca de
  senha em 14/11): só o fundador destrava, com
  `az login --tenant "653dc5b4-a0df-4cec-af7d-a96c5305739e"`. Depois: `deploy-qa.ps1` e e2e no QA
  (incluindo push, que localmente não existe).
- **Stack local (para testar sem o QA)** — validada em 2026-12-06:
  - Postgres: container Docker `wardyou-pg`, porta **5433** (a 5432 é de um Postgres nativo do
    Windows). Usuário `wardyou`, banco `wardyou_local`. Schema por `prisma db push`.
  - API: `cd apps/api && npx tsx --env-file=.env.local src/server.ts` (`.env.local` gitignored).
  - e2e contra ela (`E2E_BASE=http://127.0.0.1:3000`): trips 15/15, approval-realtime 9/9,
    kids 46/46, **launch 31/31** (novo: aceite no cadastro, consentimento parental, opt-in de adulto,
    SOS "Estou indo", exportação, exclusão de conta própria e da criança).
  - Telefone contra a API local: `powershell -File apps/mobile/scripts/build-local-api.ps1 -Instalar
    eb2b48c0` (cleartext **só** para localhost + `adb reverse tcp:3000 tcp:3000`). `ship.ps1` e
    `build-aab.ps1` **recusam** rodar com o `android/` nesse estado — rodar prebuild sem
    `WARDYOU_LOCAL_API` antes.
- **Rodada "estado da arte" (mesmo dia, `2c0c27f`..`82f325a`)**, cada item com e2e/teste:
  - JWT: `fast-jwt` **pulava** `allowedIss`/`allowedAud` com o claim ausente → `requiredClaims`
    (sub/iss/aud/exp). `/ready` (SELECT 1) virou a sonda Readiness do bicep de produção.
  - Socket.IO cai no `exp` do token; o app reconecta com token novo (antes a reconexão reenviava o
    token vencido).
  - Aceite da divulgação em destaque registrado no servidor (`user_consents` tipo 13,
    `PermissionDisclosure`) — prova do consentimento que sobrevive à desinstalação.
  - **Privacidade:** o toggle "Nível de bateria" não controlava nada (bateria ia para a família com ele
    desligado). Bateria agora segue o portão da localização; toggle removido.
  - Permissões: o app não confia mais no `canAskAgain` do Expo (mentia após diálogo fechado/reinstalação
    → "negada" sem nunca ter perguntado). Ver `lib/permissionAsk.ts`.
  - Home declara a **hibernação** do Android ("pausar se não for usado"): app parado não recebe FCM.
  - **Novos:** aviso ao responsável quando a criança instala app novo (não no 1º relatório);
    **push** de chegada/saída de zona (antes só realtime = só com app aberto), com histerese na borda.
  - Plurais reais nos 4 idiomas ("item(s)" etc.); campo de senha com rótulo para leitor de tela.
- **ANTIFURTO — rodada de 2026-12-06 noite (`2ebdf2a`..`18ea3f5`), MEDIDO no `eb2b48c0`:**
  - **Device Admin nunca ativava**: a tela do sistema fechava sozinha (`DeviceAdminAdd: Cannot start
    ADD_DEVICE_ADMIN as a new task`) → o Modo Guarda NUNCA travava a tela num furto. Corrigido
    (abre pela Activity, sem NEW_TASK); ativação validada no aparelho.
  - **SOS nativo**: o próprio serviço chama `POST /sos/antifurto/trigger` com token restrito
    (aud `WardYou.Antifurto`, 30 dias, entregue pelo JS em `features/sos/antifurtoRemote.ts`; o guard
    normal o recusa). Antes o alerta só saía se o app acordasse. Medido: arranque real → TRIGGER →
    **SOS 201 em 66 ms** → **tela TRAVADA via device-admin** (keyguard conferido) → posição a cada 20 s.
    e2e `e2e-antifurto-native.mjs` 37/37.
  - **Com a tela apagada a posição PARA** sem "localização o tempo todo" (medido: 0 em 67 s) → item
    novo na home `antifurtoLocation`. O aviso "família NÃO recebe" deixou de ser verdade com o SOS
    nativo → vira `antifurtoScreen` quando há token.
  - Sirene: reinicia se o player cair, volume de alarme do dono restaurado ao parar (antes ficava no
    máximo para sempre), 30 s sem re-disparo, heartbeat do sensor.
  - **Termos §10 reescrita** conforme o comportamento real (dizia que a trava dependia da
    acessibilidade); nota de limites na tela de SOS (CDC art. 6, III/31), 4 idiomas.
  - **Autostart da Xiaomi desligado = Modo Guarda MORTO após atualizar/reiniciar** (medido:
    `process is not permitted to auto start` para `MY_PACKAGE_REPLACED`). App lê a AppOp 10008
    (`autostartState`) e a home declara (`autostart`, crítica com Modo Guarda/criança). Validado:
    com o autostart ligado, após reinstalar o detector voltou sozinho em 0,5 s, sem abrir o app.
  - Atualizar o app **resetou a permissão de tela cheia** (Android 14/HyperOS): o item da home volta.
  - O `eb2b48c0` **não tem acelerômetro wake-up** → caminho com wakelock parcial (bateria alta).
  - **ABERTO:** calibrar o modelo de detecção com corrida/mesa/controles (só 1 arranque medido:
    picos 2.90/3.07/3.79G disparou; antes um pico isolado de 3.98G foi descartado pela confirmação
    3-em-500ms, que pode perder a corrida); modo "mesa/carregando"; cancelar na janela de 5 s sem
    autenticação; `LOCKED_BOOT_COMPLETED`.
  - **2026-12-07 — cadeia COMPLETA com som, aprovada pelo fundador** ("funcionou perfeitamente"):
    arranque 3.2/3.8G → TRIGGER → tela TRAVADA em 1,9 s → sirene **15/15** após a janela de 5 s,
    filtro de interrupção ALL → parada pelo dono com o volume restaurado. Volume-down durante a
    sirene não abaixa (laço de 300 ms; agora também loga cada reasserção). Segundo arranque real
    (21:09, desplugado) deu 3.10/3.40/6.98G e travou.
  - **SOS nativo DESISTIA após 40 s sem rede** (medido no disparo das 21:09, sem rede) e o caminho
    JS também não sai sem rede (e sem tela cheia nem acorda) → família sem aviso num metrô/garagem.
    Agora tenta por **30 min** (rápidas 0/3/10/30 s, depois 1/min) e **na hora em que a rede
    volta** (`NetworkCallback`), com wakelock até o servidor confirmar.
  - Botão **"Testar sirene"** (30 % do volume, 3 s, mesmo canal/asset da real; avisa silêncio
    total). Termos §10.5 recomendam usá-lo.
  - Também nesta rodada: conta criada pelo **Google** agora aceita Termos+idade antes de entrar
    (`/accept-terms`, `POST /consents/registration`); itens da home não cobram biometria na volta
    dos Ajustes; a limpeza de e2e apagou a conta do aparelho (agora preserva `QA_*_EMAIL`).
- **Correções ao que este arquivo dizia:** o CVE do `fast-jwt` **não** está corrigido (6.2.4 instalado,
  ver 05 B-4); o rastreamento fora de viagem **já existe** (`presenceLocationTracking`, `c31bde5`).
- **Site** em `apps/website` (`npm run dev` → :8080). Não publicado; legais com faixa de rascunho.
- **Docs legais** em `docs/legal/` — rascunhos para advogado inscrito na OAB, não publicar antes.

## 🚦 (histórico) ESTADO PARA RETOMAR (2026-09-13)

Rodada de time (arquiteto + backend + QA em aparelho + enforcement nativo), 9 commits.
Os dois aparelhos seguem conectados: `1166437c` Redmi Note 10 = **criança/enforcement**,
`eb2b48c0` = **responsável**. APK instalado nos dois com sha1 conferido **lendo de dentro do
telefone**, não pela mensagem de sucesso do script.

### 🅿️ PARQUEADO POR DECISÃO DO FUNDADOR — bloqueio de apps e de sites fica POR ÚLTIMO
Não é abandono: é ordem de prioridade. O foco agora é fechar **SOS** e **antifurto**.
O que já está apurado e não precisa ser redescoberto:

1. **A lógica de domínio está PROVADA correta.** Teste negativo *bracketed* no Redmi:
   `naog1.com.br` não bloqueou, ladeado por bloqueios positivos confirmados a menos de 20s
   antes e depois, na mesma sessão de Chrome aquecido. Não mexer em `AppBlockWebsiteRules.kt`.
2. **🔴 Bloquear um site que REDIRECIONA não protege — e isso é o buraco de verdade.**
   `g1.com.br` responde **301 → `g1.globo.com`**. A regra não acompanha o redirecionamento,
   então o responsável bloqueia pelo nome que conhece e a criança lê o site inteiro. Provado
   por logcat (`read=ok matched=false` repetido) + `curl`. O conserto é de produto: ao
   adicionar uma regra, o servidor segue o redirecionamento e ou bloqueia o destino junto, ou
   pergunta. **Sem isso, o recurso promete o que não entrega.**
3. **O debounce foi corrigido** (commit `056f3ec`): ele era carimbado ANTES das três
   desistências, então uma olhada que não lia nada queimava os mesmos 300ms de uma
   bem-sucedida. Agora só quem lê um host paga o prazo cheio; leitura vazia tenta em 60ms.
   Efeito colateral instrutivo: a taxa aparente de bloqueio CAIU (de 38% para 1/7) porque
   passamos a ler de forma confiável o host **pós-redirect**, que corretamente não casa.
   O número piorou porque a leitura melhorou.
4. **Instrumentação existe agora**: `adb logcat -s wardyou-a11y` mostra
   `website read=ok|fail`, `matched=`, `website BLOCK`. Nunca loga host nem URL (dado
   pessoal), só `barLen` e `matched`. Antes não havia **um** `Log.*` nos três arquivos nativos.
5. Pendências menores: navegador nativo Xiaomi **não está instalado** neste aparelho (item não
   aplicável aqui) e aba anônima não foi possível forçar por intent.
6. O Chrome foi **liberado permanentemente** na política da criança (via UI do responsável,
   13/09 16:29Z) para que o teste fosse válido — o modelo é firewall/default-deny, então um app
   não precisa de `IsBlocked=true` para ser barrado, basta não estar na whitelist.

### 🛡️ ANTIFURTO — reescrito hoje, e SEIS defeitos achados DEPOIS de "pronto"

Estado: detecção com o app fechado **funciona, validada em aparelho pelo fundador**. O resto
depende de a acessibilidade estar ligada no aparelho.

**O que foi construído (13/09):**
- **Fase 2 nativa**: `AppBlockAntifurtoService` (foreground service + `SensorManager`,
  `SENSOR_DELAY_UI`). Antes a detecção era `expo-sensors` em JS montado na tela de SOS — só
  funcionava com o app aberto naquela aba, ou seja, **nunca disparava num roubo real**, em que o
  telefone está no bolso com a tela apagada.
- Estado "armado" em prefs nativas, restaurado no boot. Espelhado pelo store na abertura do app.
- Trava de tela e sirene **direto no nativo**, sem depender do JS.
- **Janela de arrependimento de 5s** com a tela já trancada, e o prazo mora no `Handler` nativo
  — porque travar a tela manda a Activity para segundo plano e o Android **pode congelar os
  timers do JS**. Uma contagem em `setInterval` poderia parar com o telefone sendo levado.
- **A sirene fala**: arquivo único (rajada 1,5s → frase → loop), PCM mono 22050, 10,63s, voz
  ElevenLabs. A frase abre com o rastreamento, que é o que mais dissuade.

**Os seis defeitos, todos achados depois de eu declarar pronto:**
| # | Defeito | Como apareceu |
|---|---|---|
| 1 | Frase enterrada aos 9s (4s de sirene antes) | fundador: "o som ainda é o mesmo" |
| 2 | Detector nativo nunca era armado (espelho vivia na aba de SOS) | `dumpsys` meu |
| 3 | Travar a tela ANTES de subir o service → Android 12+ barra FGS em background → alarme mudo | fundador: "não toca" |
| 4 | Limpeza do overlay (`visible=false` na montagem) cancelava o agendamento nativo | logcat |
| 5 | Botão de desligar `disabled={!biometricAvailable}` → **fundador preso numa sirene** | fundador |
| 6 | Reasseguro com carimbo velho rearmava em 0ms → sem janela do 2º disparo em diante | logcat |

**Nenhum dos seis apareceu em typecheck, teste unitário ou build.** Todos vieram do aparelho ou
do log. Os três primeiros custaram rodadas de adivinhação; os três últimos saíram em minutos,
depois que a instrumentação passou a existir.

**O #5 é o mais grave e o mais instrutivo**: a lição ("um botão desabilitado tranca o dono para
fora") já estava aprendida em 11/09 e escrita no `AppLockGate`, no arquivo ao lado. Não foi
aplicada. Um alarme que não desliga é pior que um alarme que não liga.

**O #6 foi causado por uma correção do #4 feita meia hora antes** — a defesa em profundidade virou
o ataque. É o terceiro caso do padrão que o SUMMARY já registrava desde 11/09.

**Calibração, enfim com dado:** picos medidos numa sacudida deliberada foram 1,54G–1,72G (ruído de
manuseio) contra 2,30G–6,79G (sacudida). **O limiar de 2,2G separa bem os dois regimes — não
mexer.** Era chute desde o começo; agora é medido.

**Aberto:** o SOS com o app fechado depende de acordar a MainActivity por full-screen intent —
mecanismo com histórico de supressão em MIUI. Se falhar, a tela trava e a sirene toca, mas **o
alerta não sai**. Só o teste responde; o caminho seguinte seria o nativo mandar o SOS direto, o
que exige espelhar o token (decisão do fundador, com implicação de segurança).
**Bateria não foi medida** — só estimada por desenho.

### ✅ SOS — fechado em código, PROVADO em ambiente real
- **TTL de 6h** para alerta não reconhecido + lembrete na metade do prazo. Varredura preguiçosa
  (não há scheduler: `min-replicas 0`). **Deployado e provado**: o alerta que estava aberto há
  **87 horas** foi expirado às 17:26:53Z com `Status=4` e `ClosedByUserId` nulo, auditoria
  `SosExpired` motivo `unacknowledged-ttl`. Status 4 separa "abandonado" de "fechado por gente".
- **A varredura só era alcançável pela aba de SOS** (`useActiveSos` é o único consumidor) — ou
  seja, teria falhado pelo mesmo motivo do bug original, e o lembrete de 3h nunca chegaria a
  quem não abre aquela tela. Ancorada também em `GET /profile/me`, com piso de 1x/min.
- **Guardas de estado terminal** em `acknowledge`/`close`: sem elas, reconhecer um SOS
  recém-expirado ressuscitaria um alerta encerrado como vivo para sempre (a varredura só olha
  `SOS_ACTIVE`).
- **O SOS é SILENCIOSO.** Antes, com `soundEnabled` (padrão `true`) e biometria disponível,
  acionar o SOS abria o overlay do antifurto e disparava a **sirene no volume máximo, que só
  se desliga com biometria** — num sequestro, denunciava a vítima e ela não conseguia calar o
  próprio telefone. Sem sirene e sem haptics (o vibrador é audível em superfície dura). O
  barulho sai no telefone dos tutores: canal `wardyou_sos_v2`, importância MAX, vibração longa,
  bypass do não-perturbe.
- **A posição vai SEMPRE e nunca segura o alerta.** Era um toggle, e o envio esperava o fix
  ANTES de postar, com `getCurrentPositionAsync` sem timeout e sem `try/catch`: GPS lento
  atrasava indefinidamente e GPS falho **abortava** o alerta. O fix ganha 2,5s de vantagem, o
  alerta sai com o que houver, e uma posição atrasada é enviada em seguida.
- Removida a frase "Selecione os contatos e segure o botão": pedia um passo que não existe.

### ✅ ANTIFURTO — fechado em código
- **Janela de arrependimento de 5s** antes da sirene. O gatilho é acelerômetro: derrubar o
  telefone produz o mesmo pico que um arranque.
- **A tela tranca no instante da detecção** e a contagem corre bloqueada (decisão do fundador):
  tela aberta daria ao ladrão, que está com o aparelho na mão, a janela para fechar o app.
- **🔴 O prazo mora no NATIVO, não em JS** (`AppBlockSirenPlayer.startDelayed`). Travar a tela
  manda a Activity para segundo plano e o Android **pode pausar os timers do JS** — que é a
  razão original de a sirene ter ido para o nativo. Uma contagem em `setInterval` poderia
  congelar com o telefone sendo levado e **a sirene nunca tocaria**. A contagem na tela é
  COSMÉTICA. Quem decide se o cancelamento foi dentro da janela é o **relógio de parede**.
- **O SOS sai na hora, não no fim da janela** — adiá-lo dependeria do mesmo timer que congela.
  Para compensar, cancelar dentro da janela **fecha o SOS** que saiu.
- Cancelar dentro da janela **não pede biometria**: a tela foi trancada na detecção, então quem
  vê o overlay já se autenticou. Dois prompts gastariam metade dos 5s.
- **A sirene agora FALA**: arquivo único substituindo a sirene (sirene 4s → frase → loop), PCM
  mono 22050 16-bit, 13,28s. Voz ElevenLabs (Adam, "Dominant, Firm", multilingual v2),
  normalizada acima do pico da sirene senão o recado some no berro.
  > "Atenção! Este aparelho pode estar sendo roubado. O dono já foi avisado e a localização
  > está sendo rastreada. Ligue para a polícia."
- iOS tem a mesma janela, em JS (lá é seguro: a trava de tela é só Android, o app fica em
  primeiro plano).

### ⬜ O QUE FALTA EM SOS/ANTIFURTO
- **Validação em aparelho, com o fundador presente** — é o único item que sobrou, e nenhum
  agente consegue fazer: o app **pede biometria para abrir**. Roteiro: (1) sacudir o aparelho
  armado → tela tranca na hora? contagem dá tempo de cancelar? frase sai depois da sirene?
  (2) segurar o SOS → silêncio no próprio bolso, vibração no outro telefone, posição junto?
- **🔴 Ninguém chama `acknowledge`** (decisão de produto). O endpoint existe e está autenticado,
  mas nenhum cliente o invoca. Consequências: (a) `AcknowledgedAt` é sempre nulo, então a trava
  "nunca expirar um SOS reconhecido" é decorativa e todo SOS expira em 6h; (b) **o responsável
  não tem como dizer "vi, estou indo"** — recebe o alerta e a única ação é fechar.
- **Limiar do antifurto (2.2G) segue sem calibração.**


## 🗄️ (historico) Estado de 2026-09-11 / madrugada de 12-09

34 commits num dia. Esta seção é o ponto de partida de qualquer conversa nova.

### ✅ Validado EM APARELHO (funciona, medido, não inferido)

| Área | Evidência |
|---|---|
| **Rastreamento de viagem com o app FECHADO** | `entrou` → `carimbo ok` → `POST ok` nos dois aparelhos, com o app fora da tela e até com outro app por cima |
| Sobrevive ao processo ser morto | `am kill` não derruba (FGS protege), tarefa segue reportando |
| Aviso de GPS desligado | aviso em ~20s + selo "Sem sinal" + "Visto às" congela; recuperação ao religar; confirmado no banco |
| Push ponta a ponta | FCM HTTP 200 e `FirebaseMessaging` processando no aparelho |
| **Painel de app bloqueado** | superfície real `1080x2307` (antes `[0,0][0,0]`), tipo `APPLICATION_OVERLAY` |
| Crédito duplicado de tarefa | extra foi 75→105min na aprovação e **ficou** em 105 no reenvio |
| Tarefa paga mostra "Já concluída" | sem caminho clicável em nenhum dos dois cards |
| App-lock | 0 de 12 tentativas de bypass; ciclo cancelar→tocar→reabrir 5/5 em ~0,3s |
| Reversão de papel preserva tudo | Controle Parental, 480min e "TesteQA" voltam — verificado NA TELA |
| Apelido, mapa recentralizar, teclado, datas pt-BR, layout | todos confirmados |

### 🔧 Corrigido mas NÃO validado em aparelho
- **Sirene do antifurto, reescrita 100% nativa** (completa, compila, falta testar no aparelho):
  - As duas leituras foram CONFIRMADAS: (a) `setAudioModeAsync` não aguardado contra
    `play()` imediato, com o lock correndo em paralelo; (b) `player.volume` é ganho do
    tocador, não do `STREAM_ALARM` do sistema.
  - O motivo decisivo de ir para o nativo não foi só "já roda em foreground service":
    **é a única forma de tornar o `play()` síncrono** (`MediaPlayer.prepare()` bloqueante,
    contra o `prepareAsync()`/promise do JS). Quando `startSiren()` retorna, ou a sirene
    está tocando de verdade, ou já falhou de forma definitiva — a corrida morre aí.
  - `AudioAttributes.USAGE_ALARM` + `STREAM_ALARM` no máximo, **reafirmado a cada 300ms**
    por um handler nativo (sobrevive à pausa dos timers do JS).
  - Foreground service dedicado, separado do shield — o antifurto precisa funcionar em
    aparelho sem política de bloqueio ativa (idoso/SOS). Notificação **sem** `MediaStyle`,
    **sem** `MediaSession` e **sem** botão de ação: nada que dê ao ladrão um "pausar".
  - **Limite honesto, documentado:** o Android **não permite desabilitar as teclas físicas
    de volume**, e não há confirmação de que `onKeyEvent` as intercepte com a tela
    bloqueada. A defesa é **reafirmação, não bloqueio** — o ladrão abaixa por uma fração
    de segundo e o volume volta ao máximo em até ~300ms. Prometer "impossível abaixar"
    seria falso.
  - iOS mantém o caminho antigo (`expo-audio`), fora do escopo.
- `capturedAt` real na tarefa nativa de viagem
- Cutucada de retomada no `POST /location`
- Painel de proteção re-medindo a cada 15s (era leitura congelada)
- ~~Bloqueio de SITES — implementado 11/09, ZERO validação~~ **VALIDADO 13/09** — ver item 2 abaixo:
  a lógica de domínio está provada; o que falha é a confiabilidade do disparo.

### ❌ Em aberto / quebrado
1. **Sirene do antifurto — código pronto, FALTA VALIDAR NO APARELHO.** Roteiro para o fundador:
   (1) ative o antifurto; (2) confirme que a sirene toca **imediatamente**, repetindo a
   ativação 4-5 vezes — era o cenário intermitente; (3) com a sirene tocando e a tela
   desbloqueada, segure o **volume para baixo** e confirme que ele volta sozinho ao máximo
   em menos de 1s; (4) repita com a tela **bloqueada**; (5) tente deslizar a notificação da
   sirene para fora — não deve sumir; (6) feche o app pelos Recentes — a sirene deve
   continuar; (7) para sair, desbloqueie com biometria/PIN do aparelho.
2. **Bloqueio de sites — VEREDITO DE 13/09: a lógica está CERTA, o disparo é que falha.**
   O teste de 12/09 era inválido porque o Chrome não estava na whitelist — e o modelo é
   **firewall/default-deny**, então um app não precisa de `IsBlocked=true` para ser barrado,
   basta não estar liberado. (A anotação anterior dizia "o Chrome está bloqueado como app";
   estava certa no efeito, errada no remédio.) Chrome liberado pela UI do responsável em
   13/09 16:29Z; matriz repetida no Redmi:
   | URL | Esperado | Resultado |
   |---|---|---|
   | `g1.com.br` | bloqueia | bloqueou — **3 de 7 tentativas** |
   | `www.g1.com.br` | bloqueia | bloqueou — **1 de 5 tentativas** |
   | `teste.g1.com.br` | bloqueia | bloqueou (1/1) |
   | `naog1.com.br` | **NÃO pode bloquear** | **não bloqueou** ✅ |
   | `example.com` (controle) | **NÃO pode bloquear** | **não bloqueou** ✅ |
   O teste negativo foi *bracketed* — ladeado por bloqueios positivos confirmados a menos de
   20s antes e depois, na mesma sessão de Chrome aquecido. Isso elimina "o mecanismo estava
   fora do ar" como explicação e **prova a fronteira de domínio**. Não mexer em
   `AppBlockWebsiteRules.kt`.
   → **O que sobra é confiabilidade: ~38% de disparo (5 de 13).** Causa-raiz localizada em
   `AppBlockAccessibilityService.kt:312` — o debounce é carimbado **antes** das três
   desistências (árvore não montada / barra não encontrada / texto que ainda não é URL), então
   uma olhada infrutífera queima os mesmos 300ms que uma bem-sucedida e abre uma janela cega
   justamente durante a transição da barra de endereço. Como a rajada de
   `TYPE_WINDOW_CONTENT_CHANGED` se esgota quando a página assenta, o disparo perdido pode
   nunca ter segunda chance.
   → Pendente: navegador nativo Xiaomi (**não instalado neste aparelho** — item não aplicável
   aqui) e aba anônima (não foi possível forçar por intent de forma confiável).

3. **Rastreamento FORA de viagem não existe**. O mapa da família mostra a posição de quando a criança abriu o app pela última vez. Recomendação: reusar o `AppBlockShieldService` (já roda 24h) para reportar a cada 10-15min com precisão `Balanced`.

### 🧪 NUNCA TESTADO — prioridade para a próxima sessão
**MODO IDOSO, inteiro.** Nenhuma tela, nenhum fluxo. Existe `ElderHome`, `app/elder/`, `elderService.ts`, medicação, check-in. **Zero validação.** O fundador pediu explicitamente que isto entre na próxima rodada.

### 💭 Decisões de produto pendentes (do fundador, não técnicas)
- **Premium**: o card em Ajustes abre "Em breve" — não há pagamento no app. Esconder, virar lista de espera, ou integrar cobrança?
- **Consentimento de viagem**: entrar numa viagem compartilha localização, bateria e SOS **sem nenhuma tela de aceite**.
- **Consentimento familiar concedido em nome de outro membro não tem como ser revogado** — nem no app, nem na API.
- ~~**SOS não expira**~~ **CORRIGIDO em 13/09 (commit `54d01f1`), ainda NÃO DEPLOYADO.**
  O registro do QA seguia aberto há **86h** quando esta rodada começou. TTL de 6h para alerta não
  reconhecido + lembrete ao acionador na metade do prazo; varredura preguiçosa (lazy-on-read), porque
  `min-replicas 0` não deixa scheduler de pé. Status 4 separa "abandonado" de "fechado por gente".
  ⚠️ **Enquanto o deploy do QA não sair, o SOS de 86h continua aberto** — o fix só existe em código.
- 🔴 **NINGUÉM chama `acknowledge`.** Achado de 13/09: o endpoint existe e está autenticado, mas nenhum
  cliente o invoca (varridos mobile e e2e). Duas consequências: (a) `AcknowledgedAt` é sempre nulo, então
  a trava "nunca expirar um SOS reconhecido" é hoje decorativa e todo SOS expira em 6h sem exceção;
  (b) **o responsável não tem como dizer "vi, estou indo"** — recebe o alerta e a única ação é fechar.
  Decisão de produto.
- **A criança pode desligar sozinha o compartilhamento da própria localização.**
- **O responsável não vê o saldo de tempo extra** (só o limite base).
- Rastreamento permanente fora de viagem (privacidade vs. promessa do produto).
- Limiar do antifurto (2.2G) segue sem calibração.
- Gatilho de recuperação independente de alguém olhar o mapa (exige contêiner acordado ou agendador; hoje `min-replicas 0`).

### ⚠️ ARMADILHAS OPERACIONAIS — custaram horas, não repita

**1. `uiautomator dump` DERRUBA a acessibilidade.** Uma sessão de `UiAutomation` suspende TODOS os serviços de acessibilidade do sistema e às vezes fica pendurada (`IllegalStateException: UiAutomationService already registered`). Isso poluiu horas de diagnóstico e fez o fundador ir ao aparelho várias vezes para consertar o que NÓS quebrávamos.
→ **Use `dumpsys window` / `dumpsys activity` para foco e estado.** Só use `uiautomator dump` quando precisar do texto real, e avise que a acessibilidade vai cair.
→ Se travar: `adb kill-server && adb start-server` recupera aparelho que aparece como "(no serial number)".

**2. Instalar o APK REVOGA `SYSTEM_ALERT_WINDOW`.** Reconceder após cada instalação:
`adb -s <serial> shell appops set com.wardyou.app SYSTEM_ALERT_WINDOW allow`
(A isenção de bateria, ao contrário, sobrevive.)

**3. Agentes em paralelo NUNCA rodam git destrutivo.** Ver CLAUDE.md — um `git stash` apagou ~20 arquivos de trabalho não commitado.

**4. `Test-Path` não prova que o build rodou.** O `ship.ps1` já exige `LastWriteTimeUtc` mais novo; **confira o artefato, não a mensagem de sucesso** (um APK velho foi publicado e instalado anunciado como novo).

**5. Escrever em `settings secure` é bloqueado pelo classificador.** Religar acessibilidade é sempre ação do fundador.

### 🔁 O padrão que se repetiu o dia inteiro
**O servidor estava certo e a TELA mentia** — ou pior, o app **fabricava** o dado. Casos: posição congelada republicada com carimbo novo (o app inventava frescor); painel acusando acessibilidade caída com ela funcionando; site "bloqueado" que nunca foi implementado; contador prometendo tempo já pago; painel de bloqueio interceptando toque sem desenhar nada.
**Corolário de método:** um card que mede uma vez e lembra o resultado mente sem perceber — o estado muda FORA do app. Três correções de hoje foram exatamente isso.
**Segundo corolário:** três correções feitas hoje introduziram os defeitos seguintes. Correção em caminho de autenticação ou de background **exige teste em aparelho**, não basta typecheck.

## 🟡 RODADA DE 2026-09-13 — time de agentes, 1 P0 fechado e 2 achados novos

Arquiteto supervisor + agentes de backend, QA em aparelho e enforcement nativo. Os dois aparelhos
seguem conectados (`1166437c` Redmi/criança, `eb2b48c0` responsável).

### Verdade de campo estabelecida antes de qualquer trabalho
Os dois aparelhos rodam o **mesmo APK, sha1 `0779179e` idêntico ao build local** de 12/09 00:44 —
com `AppBlockSirenPlayer`/`AppBlockSirenService` no `classes4.dex` e o `siren.wav` (176.444 bytes)
nos recursos. Ou seja: **o aparelho tem o código mais recente e os testes de campo são válidos.**
A acessibilidade do Redmi **voltou a ficar ligada** — era o que bloqueava a validação de sites.

### ✅ SOS com TTL (P0) — commit `54d01f1`, falta deploy
Ver a seção de decisões acima. Revisão do arquiteto pegou dois defeitos que o agente não viu:
- **Guarda de estado terminal em `acknowledge`/`close`.** A expiração automática cria estados
  terminais que antes não existiam. Sem guarda, reconhecer um SOS recém-expirado (um push velho na
  bandeja é o caminho provável) reescreveria o status para ACKNOWLEDGED numa linha que já tem
  `ClosedAt` — e como a varredura só olha `SOS_ACTIVE`, ela nunca mais veria aquela linha:
  **o alerta ressuscitaria como vivo para sempre.**
- `SosStatus` no mobile não conhecia `"expired"` — o tipo virou mentira no instante em que a API
  passou a devolver esse valor.

### 🔴 Achado novo: a política NÃO chega sozinha com o app em background
Com o app da criança em background (processo vivo, serviços de enforcement rodando), 90s de logcat
filtrado pelo PID: **zero** linhas de socket/realtime/push/policy. A liberação do Chrome só chegou ao
Redmi **depois de o app ser trazido para a tela**. Num produto onde o responsável muda uma regra e
espera efeito imediato no aparelho da criança, isso é grave — e contradiz a expectativa de
"sync em segundos" registrada para o controle parental v2.

### 🔴 Achado novo: zero logging no enforcement nativo
Não existe **um** `Log.*` em `AppBlockAccessibilityService.kt`, `AppBlockWebsiteRules.kt` nem
`AppBlockShieldService.kt`. O testador só conseguia observar "o Chrome foi chutado pro launcher ou
não" e inferir o resto — o que tornou o diagnóstico de sites muito mais lento do que precisava.

## 🔴 RODADA DE VALIDAÇÃO TOTAL (2026-09-11) — 25 commits, 34 defeitos

Bateria completa nos dois aparelhos reais (Redmi = criança, POCO = responsável), com arquiteto
supervisor e dois testadores presos a um aparelho cada. Testes feitos **pela tela** via
`uiautomator dump` (nunca screenshot — os aparelhos têm conteúdo pessoal do fundador).

### O padrão que se repetiu — vale mais que a lista de bugs

Em quase todo caso grave, **o servidor estava certo e a TELA mentia**: crédito duplicado de tarefa,
botão de desbloquear inerte, site "bloqueado" que não bloqueava, contador de tarefas prometendo tempo
já pago, painel acusando acessibilidade caída com ela funcionando. Num produto de segurança familiar
isso é caro: o responsável decide com base no que a tela diz.

Corolário: **três correções feitas HOJE introduziram os defeitos seguintes** (o app lock é o caso
claro — de "preso para sempre" para "preso por um minuto"). Correção em caminho de autenticação
precisa de teste em aparelho antes de ser considerada pronta, não só typecheck.

### Já provado em aparelho (14)
crédito duplicado fechado (tempo extra não subiu no reenvio) · tarefa paga mostra "Já concluída e
recompensada", sem caminho clicável · app lock: 5/5 ciclos reabrindo em ~0.3s (antes travava até 1min)
· prompt fantasma no aparelho da criança eliminado · enforcement resiste a kill (`F/S/FGS`, adj 100) ·
acessibilidade volta sozinha após reinstalação · apelido resolve nomes duplicados em todas as telas ·
botão de centralizar recupera o mapa arrastado · teclado não cobre mais o campo · datas em pt-BR ·
layout sem corte atrás da barra de navegação · nomes de app na tela "Uso" · botões de liberar app
legíveis · painel de proteção honesto.

### ⚠️ SEM NENHUMA VALIDAÇÃO — o coração do produto
**Bloqueio de app e de site.** Implementado hoje (o de sites **nunca existiu** antes — a tela salvava
no banco e nada no aparelho lia), mas a acessibilidade está desligada no Redmi e só o dono do aparelho
pode religar. **Não lançar sem testar isto.**

### Não implementado, apesar de visível
**Premium / pagamento** — o card em Ajustes abre "Este recurso estará disponível em breve". Único
ponto assim no app. Decisão de negócio: esconder, virar lista de espera, ou integrar cobrança.

### Decisões de produto em aberto (achadas nesta rodada)
SOS não expira (fica ativo para sempre) · consentimento concedido em nome de outro membro não tem como
ser revogado, nem no app nem na API · a criança pode desligar sozinha o compartilhamento da própria
localização · o responsável não enxerga o saldo de tempo extra · localização só é reportada com o app
aberto · limiar do antifurto (2.2G) segue sem calibração.

### Lições operacionais
- **Agentes em paralelo nunca rodam git destrutivo** — um `git stash` apagou ~20 arquivos de trabalho
  não commitado de todos os outros. Ver CLAUDE.md.
- **`Test-Path` não prova que o build rodou.** O `ship.ps1` publicou um APK ANTIGO após um build que
  falhou, e ele foi instalado e anunciado como novo. Agora exige `LastWriteTimeUtc` mais novo.
- **Conferir o artefato, não a mensagem de sucesso.** O que pegou o APK velho foi inspecionar o
  `canRetrieveWindowContent` dentro do próprio APK, não a linha "Entregue nos dois canais".
- Agentes raciocinam dentro do que enxergam: um deles concluiu que a biometria "se resolvia sozinha
  sem explicação possível" — não sabia que havia uma pessoa com o telefone na mão.

## 🟢 AMBIENTE DE QA NO AR (2026-09-09) — Azure NEOBPO, 59/59 e2e passando

**Produção não existe.** O ambiente `mvp-sf` (subscription pessoal, `wityu-api-96164`) é legado e está
fora do ar; a partir de agora o caminho é: QA → validar → **depois** criar produção. Isso invalidou a
tabela de identificadores congelados do CLAUDE.md (ver seção seguinte).

**Subscription:** `9bbce015-49c1-4a55-98b3-33a39cfebc23` — "Assinatura do Visual Studio Professional",
tenant NEOBPO (`neobpo.com.br`), usuário `eudes.pereira@neohype.co`. ⚠️ Benefício VS tem **teto de
crédito mensal** e a subscription **já hospeda o `cloudorin-qa` inteiro** — atenção ao custo somado.

### Recursos criados (RG `wardyou`)

| Recurso | Nome | Detalhe |
|---|---|---|
| PostgreSQL Flexible | `wardyou-qa-psql` | B1ms Burstable, PG **16.15**, 32 GB, westus3, ~US$ 13/mês |
| Database | `wardyou_qa` | **33 tabelas** criadas via `prisma db push` |
| Container App | `wardyou-qa-api` | 0.25 vCPU / 0.5 GiB, **min-replicas 0**, max 2 |
| Managed Identity | `wardyou-qa-id` | AcrPull em `cloudorinqaacr` |

**Reusado do `cloudorin-qa`** (compartilhável, sem dado): ACR `cloudorinqaacr` (repo `wardyou-api:qa`)
e Container Apps env `cloudorin-qa-cae`. O **banco é próprio** — dados de localização de menores não
dividem servidor com outro produto.

**URL da API de QA:** `https://wardyou-qa-api.orangesand-7bad7871.westus3.azurecontainerapps.io`
Segredos em `apps/api/.env.qa` (gitignored) + secrets do Container App. Deploy: `apps/api/scripts/deploy-qa.ps1`.

### Verificado por execução contra o QA real
- `/health` → `{"status":"ok","service":"wardyou-api"}`
- Register → grava no banco; Login → PBKDF2 round-trip OK; rota protegida sem token → 401
- **`e2e-kids.mjs` 44/44** e **`e2e-trips.mjs` 15/15** — módulo parental e trajetos ponta a ponta
- typecheck api+mobile limpos, **28/28** testes unitários

### 🔴 Achado de segurança novo (encontrado pelo QA)
**O JWT sai sem `iss` e sem `aud`, e a API aceita tokens sem esses claims.** `server.ts:42-43` registra
`sign: { iss, aud }` + `verify: { allowedIss, allowedAud }`, mas `buildAuthResponse` chama
`app.jwt.sign(payload, { expiresIn })` — as opções por chamada **substituem** as do plugin em vez de
somar, então o token sai só com `sub/email/name/iat/exp`. Payload real capturado do QA:
`{"sub":"…","email":"…","name":"…","iat":…,"exp":…}`. Ou seja, a validação de issuer/audience que o
código aparenta ter **não está em vigor**. Não corrigido ainda — decisão pendente.

### ⚠️ Postura de QA que NÃO pode ir para produção
- Regra de firewall **`AllowAzureServices-QA-ONLY` (0.0.0.0)** no `wardyou-qa-psql`: necessária porque um
  Container App de plano Consumption tem **160+ IPs de saída instáveis**. Produção precisa de VNet +
  private endpoint, não desta regra.
- `min-replicas 0` → cold start no primeiro request. Para uma sessão de testes:
  `az containerapp update -g wardyou -n wardyou-qa-api --min-replicas 1` (e voltar para 0 depois).

### ✅ Norton AntiVirus interceptava TLS — RESOLVIDO (2026-09-09)
**Correção:** atribuí isso à "rede corporativa NEOBPO" durante a sessão — estava errado. O interceptador
é local: o **Norton AntiVirus** (`NortonSvc`) faz SSL/TLS scanning e reassina todo HTTPS com o CA
`CN=Norton Web/Mail Shield Root`. Verificado inspecionando o emissor do certificado de
`dl.google.com`, `repo.maven.apache.org` e `registry.npmjs.org` — os três vêm assinados pelo Norton.

Quebrou **cinco** ferramentas: npm, winget, az CLI, sdkmanager e Gradle. As quatro primeiras por não
confiarem no CA; o Gradle por algo pior — `(bad_record_mac) Tag mismatch!`, ou seja, o Norton
**corrompendo bytes em trânsito** em TLS 1.3 durante downloads grandes e paralelos.

**Resolvido desligando "Navegação segura" no Norton.** Verificado depois: `dl.google.com` volta a vir
do Google Trust Services e `repo.maven.apache.org` da Let's Encrypt; `az` e `sdkmanager` funcionam
**sem workaround nenhum**. Os flags seguem nos scripts (`deploy-qa.ps1`, build do APK) porque são
inofensivos e mantêm tudo funcionando caso a proteção seja religada por update ou política.

⚠️ Isso deixou o Norton com "1 proteção desativada" — decisão consciente do fundador. Se a navegação
segura for religada, os builds voltam a falhar e o CLAUDE.md tem o comando de verificação.

### ⬜ Pendente nesta frente
- **Projeto Firebase novo** para o package `com.wardyou.app` (decisão tomada) — ação no console, sua.
  Sem `google-services.json` novo, o build Android quebra e não há push.
- APK de QA com `EXPO_PUBLIC_API_BASE_URL` apontando para a URL acima (exige `expo prebuild`).
### ✅ Falha de rede deixou de se disfarçar de "não há nada" (2026-09-09)

**Correção de diagnóstico:** o SUMMARY e o relatório de 08/09 diziam "o spinner gira para sempre".
**Está errado.** Verificado no código: os dois usos de `isPending` (`blocked.tsx`, `ElderHome.tsx`) são
de **mutations**, não de queries. No TanStack Query v5, quando uma query falha, `isLoading` volta a
`false` e `data` fica `undefined` — então o default do destructuring (`= []`) assume e a tela renderiza
o **estado vazio**.

O bug real era pior que travar: uma falha de rede aparecia como *"Nenhuma zona cadastrada"* ou
*"Nenhum membro na família"*. Num app de segurança familiar, o responsável pode concluir que não há o
que ver — quando na verdade não houve resposta do servidor.

**Corrigido de forma central**, no `QueryCache` do root layout, cobrindo as 29 telas de uma vez em vez
de 29 edições: `stores/connection.ts` (sinal global), `components/ConnectionBanner.tsx` (faixa âmbar com
"tentar de novo" que refaz todas as queries) e o wiring em `app/_layout.tsx`. Também criei
`components/ui/ErrorState.tsx` para uso inline por tela, seguindo o formato do estado vazio existente.
i18n: `common.loadError` + `common.retry` nos 4 locales (paridade 611 × 4). Typecheck limpo, 21/21.

## 🏷️ Auditoria final do rename Wityu → WardYou (2026-09-08) — sobrou 1 item, e ele é P0

Varredura completa (`git grep -i wityu`): **~180 ocorrências em 51 arquivos**, classificadas em
[docs/RENAME-WITYU-WARDYOU.md](docs/RENAME-WITYU-WARDYOU.md). Resultado:

- 🔴 **Único resíduo funcional:** os `strings.xml` do módulo nativo `app-block` (4 locales × 5 strings)
  nunca foram renomeados. São os textos que **o Android** mostra em Ajustes → Acessibilidade, na
  notificação persistente do escudo e na tela de Device Admin — ou seja, um app "WardYou" pede
  acessibilidade em nome de "Wityu". **Corrigir antes do lançamento**; risco técnico zero (é só texto
  de exibição, os nomes dos recursos e IDs de canal não mudam).
- 🔒 **~95 ocorrências congeladas de propósito.** A auditoria achou **5 congelados não documentados**,
  agora na tabela do CLAUDE.md: `wityu_app_block_prefs` (SharedPreferences no aparelho),
  `com.wityu.app.APPBLOCK_WATCHDOG` (action de PendingIntent no AlarmManager), e os canais
  `wityu_protection` / `wityu_blocked_fullscreen`.
- ⚪ **Boa parte da lista de rename não se aplica:** não há mais nenhum `.csproj`/`.sln`/`Migrations/`
  no repo e a branch `master` (MAUI legado) **não existe mais no remoto** — logo "renomear projetos
  `Wityu.*`", "namespaces" e "compat com migrações EF Core" são N/A. Também não há fila (sem Service
  Bus/BullMQ), nem telemetria nomeada (só `Fastify({ logger: true })`).
- ⚠️ **Achado lateral:** não existe OpenAPI/Swagger no `apps/api`. Não é resíduo de marca — é falta de
  documentação de API. Backlog próprio.
- ✅ Já 100% WardYou: nome no launcher, os 4 locales JS (21 ocorrências cada, zero "Wityu"), templates
  de e-mail, ícones/splash, pacotes npm.
- 🧪 O doc traz o comando de guarda (`git grep` + allowlist) que deve devolver **vazio** pós-fix — dá
  pra plugar no `ci.yml` como `scripts/check-brand.sh`.

## 🔎 Auditoria de estado (2026-08-29) — o que esta funcionando de verdade

Verificado **por execucao**, nao por leitura: typecheck api+mobile OK, `node --test` **7/7 api + 21/21
mobile**, `tsc` build da API OK. Infra viva de novo: assinatura Azure **reativada**, Web App `Running`,
Postgres `mvp-sf-pg-96164` `Ready`, `/health` 200, login responde `InvalidCredentials` (= banco
alcancavel), Socket.IO faz handshake em `/realtime`, guard JWT devolve 401. App settings de prod tem
`FCM_SERVICE_ACCOUNT_JSON`, `ACS_CONNECTION_STRING`/`MAIL_FROM`, OAuth Google.

**Achados (em ordem de impacto):**
1. 🔴 **API de prod esta DEFASADA** — imagem `wityu-api:latest` do ACR e de **2026-07-26 15:01**, anterior a
   rodada 11. Sondagem das 120 rotas locais contra prod: **117 existem, 3 dao 404**:
   `GET /parental/children/:id/requests`, `POST .../requests/app-access`, `PUT /families/:f/members/:m/avatar`.
   O APK de 23/08 (`wityu-latest.apk`) **ja chama essas rotas** → card "Aguardando voce" e foto do
   membro **falham em campo** ate redeployar. Bateria/"ultimo lugar" (mesma rodada) tambem so funcionam
   com a API nova. ~~**Acao: deploy da API**~~ **FEITO 2026-08-29 ~11:50** — imagem nova no ACR
   (`lastUpdate 14:47Z`), `webapp restart`, container novo no ar em ~40s; re-sondagem: **120/120 rotas
   respondem, 0 × 404**; `/health` agora devolve `service: "wardyou-api"`; Socket.IO OK.
2. 🟡 **APK de 23/08 22:50 e anterior ao ultimo toque em `ChildHome.tsx`/`enforcementLogic.ts`**
   (24/08) — provavel so rename cosmetico, mas o header da home da crianca pode ainda mostrar "Wityu".
   ~~Rebuild so-JS (`assembleRelease`) resolve.~~ **FEITO 2026-08-29 12:07** — APK
   **`wityu-20260829-rebrand-api11.apk`** (= `wityu-latest.apk`, 55,97 MB, arm64, Blob `mvpsfapk80840/apk`,
   SAS 7 dias gerado). ⚠️ O 1º rebuild so-JS saiu com `application-label:'Wityu'` (launcher) porque
   `android/` e gerado e nao passou por `prebuild` desde o rename; corrigido `app_name` em `strings.xml`,
   recompilado incremental e reenviado — `aapt` confirma `'WardYou'`. ⬜ **Instalar no aparelho (voce)**.
3. 🟡 **Deep links mortos**: `app.wityu.com`, `app.wardyou.com` e `wardyou.com` **nao resolvem DNS**. Links
   de convite `https://app.wityu.com/join?...` gerados pela API (`INVITE_BASE_URL`) nao abrem em lugar
   nenhum — hoje o convite so funciona pelo codigo digitado. Precisa DNS + `assetlinks.json`/AASA.
   **Preparado (2026-08-29):** `docs/deeplinks/` tem os dois arquivos prontos (assetlinks com o SHA-256 do
   debug keystore atual; AASA com `TEAMID` placeholder) + README com DNS, validacao e o aviso de trocar o
   fingerprint pro keystore de release antes da Play Store. **Falta so hospedar (acao do fundador).**
4. 🟡 **`npm audit`: 15 high / 11 moderate** (o SUMMARY anterior dizia "so moderada de build"). Com fix
   sem major: `find-my-way` (router do Fastify, DDoS HTTP/2), `socket.io-parser` (memory exhaustion),
   `fast-uri`, `js-yaml`, `brace-expansion`, `nanoid`, `postcss`, `image-size`, `deepmerge-ts`/`prisma`.
   Os moderados de `@expo/config-plugins`/`uuid` continuam sem fix sem rebaixar o Expo.
   **Parcialmente feito 2026-08-29** (o `audit fix` rodou so na cadeia `@expo/cli`/`metro` antes de ser
   interrompido; fundador optou por **manter**): audit **26 → 18 (high 15 → 7)**, typecheck + testes +
   `npm ls` OK, APK compilado com esse lock. ⬜ Restam os high de runtime da API (`find-my-way`,
   `socket.io-parser`, `fast-uri`, `js-yaml`, `nanoid`, `brace-expansion`) — proxima rodada:
   `npm audit fix` de novo (sem `--force`) + retestar + redeploy.
6. 🟡 **444 artefatos de build versionados** em `apps/mobile/modules/app-block/android/build/` (entraram
   no commit inicial). **Corrigido 2026-08-29**: `.gitignore` + `git rm -r --cached` (disco intacto).
7. ⚪ Sem mudanca: Google OAuth em modo Testing, Facebook sem App ID (`EXPO_PUBLIC_FACEBOOK_APP_ID` vazio),
   Premium placeholder, PRIVACY/TERMS rascunho, `family_elder_settings` sem UI, Antifurto fase 2 nao
   iniciado, validacoes device-only da secao "Modo crianca" ainda abertas.

## 🏷️ Rebrand WardYou — pontas soltas fechadas (2026-08-29)

O rename cosmetico de 2026-08-23 tinha deixado 7 identificadores em `wityu` que **nao estao** na tabela
de congelados do `CLAUDE.md`. Todos trocados agora (typecheck api + mobile OK):

| Onde | Antes → Depois |
|---|---|
| `app/privacy.tsx` | `wityu-data-export-*.json` → `wardyou-data-export-*.json` — **nome de arquivo que o usuario baixa** |
| `routes/health.ts` | `service: "wityu-api"` → `"wardyou-api"` (payload do `/health`, nao o repo do ACR) |
| `mockData.ts`, `profile/queries.ts`, `api/auth.ts` | e-mails mock `@wityu.app` → `@wardyou.com` |
| `scripts/e2e-{kids,trips}.mjs` | prefixo de conta de teste `wityu-e2e-*` → `wardyou-e2e-*` |
| `AntifurtoAlarmOverlay.tsx` | `KEEP_AWAKE_TAG` → `wardyou-antifurto` |
| `apps/api/.env.example` | banco local `wityu_dev` → `wardyou_dev` |
| `apps/mobile/.env`, `apps/api/.env` | cabecalho do comentario |

**Decisao (2026-08-29):** `com.wityu.app` e `app.wityu.com` **continuam congelados** — trocar o package
criaria um app novo na Play Store e exigiria refazer Firebase/FCM, client OAuth (pacote + SHA-1) e chave
Maps Android. `README.md` mantem `wityu://` (scheme congelado) e o link para
`PROMPT_Migracao_Wityu_MAUI_para_ReactNative.md` (nome real do arquivo legado).

Adicionado a tabela de congelados do `CLAUDE.md`: os nomes de task do expo-task-manager
(`wityu-trip-location-broadcast`, `wityu-push-background`) — ficam registrados no SO do aparelho.

## 📁 Estado do Git (2026-08-24)
O repo `EudesBPereira/WardYou` (**privado**) hospeda **duas bases de codigo lado a lado**:

| Branch | Conteudo | Ultimo commit |
|---|---|---|
| **`main`** ← **trabalhe aqui** | Rebuild **React Native** (este monorepo) | 2026-08-24 |
| `master` | **MAUI legado** em .NET (`Wityu.sln`, `src/`, `infra/`) — referencia historica, nao mexer | 2026-06-14 |
| `bloco-*`, `feat/*` (10 branches) | Historico do desenvolvimento MAUI | — |

Ate 2026-08-24 o rebuild RN **nunca tinha sido versionado** — o diretorio local nao tinha `.git`.
Foi criado o branch orfao `main` (735 arquivos) sem tocar em `master`.

**Nao versionados** (ver `.gitignore`): `.env`, `google-services.json`, `node_modules/`,
`apps/api/dist/`, `.expo/`, `.idea/` e os projetos nativos gerados por prebuild
(`apps/mobile/android/`, `apps/mobile/ios/`).

⚠️ **`apps/mobile/android/` nao e versionado**, entao o pin do CMake 3.30.5 em
`android/app/build.gradle` (necessario no Windows por causa do MAX_PATH) **precisa ser reaplicado
manualmente depois de cada `expo prebuild`** — ver `CLAUDE.md` -> "Windows MAX_PATH gotcha".

⬜ **Pendente (so voce pode fazer, precisa das Settings do GitHub):**
- Tornar **`main` o branch padrao**: Settings -> General -> Default branch -> `main`.
  Enquanto nao fizer, quem clonar o repo cai no MAUI legado (`master`).
- Opcional: `master` carrega **390 arquivos de lixo** (`publish/api-logs/`, `wityu-api-deploy.zip`,
  `stage9_*.log`) commitados por engano — vale limpar num commit futuro se for reutilizar aquele branch.

## ✅ REBRANDING: Wityu -> WardYou (2026-08-23)
Dominio **`wardyou.com`** (ja comprado). `withyou.com`/`wityu.com` estavam ocupados por terceiros.
Tambem livres e reservaveis: `wardyou.app`, `wardyou.io`, `wardyou.co`.

**Aplicado** (typecheck mobile+api limpos, 28/28 testes passando):
- Nome de exibicao do app (`app.config.ts`) + textos de permissao iOS/Android
- Strings dos **4 locales** (pt/en/es/fr) — inclui o wordmark "WardYou Premium"
- Templates de e-mail de reset de senha (`resetTemplates.ts`)
- Docs: `CLAUDE.md`, `README.md`, `SUMMARY.md`, `docs/*`, `.claude/agents/*`
- Pacotes npm: `wardyou` (root), `@wardyou/mobile`, `@wardyou/api` (+ `npm install` reconciliado)
- Identificadores internos: `wardYouLogoXml`/`wardYouBrandXml`, `WARDYOU_PACKAGE`
- Arquivos de marca: `Image/WardYou-icon.png`, `Image/wardyou-logo.png`

**NAO aplicado de proposito** — ver tabela completa em `CLAUDE.md` -> "Marca WardYou vs. identificadores
tecnicos congelados". Resumo do que continua `wityu` e por que trocar e destrutivo:
`com.wityu.app` (package Android/iOS -> app novo na Play Store), `google-services.json` (Firebase),
`PROTECTED_APP="wityu"` (autoprotecao do modo crianca), sentinelas `__wityu.*` (gravados em `app_rules`),
`JWT_ISSUER/AUDIENCE` (invalida tokens + compat .NET), scheme `wityu://` (consoles OAuth),
storage keys `wityu_*` (perda de sessao dos instalados), canais `wityu_sos*` (imutaveis no Android),
recursos Azure (`wityu-api-96164`, `wityuacr96164`, `wityu-kv-mvpsf`) e `app.wityu.com` (deep links).

⬜ **Pendente (acao externa, fora do meu alcance):**
1. ~~Renomear o repo GitHub~~ **FEITO (2026-08-24)**: `https://github.com/EudesBPereira/WardYou.git`.
   ~~Versionar o projeto RN~~ **FEITO**: ver "Estado do Git" logo abaixo.
2. Reservar `wardyou.app` / `wardyou.io` / `wardyou.co` na Cloudflare (opcional, protecao de marca).
3. Novo logo/wordmark com o nome WardYou (os SVGs atuais ainda desenham a marca antiga).
4. Checar marca "WardYou" no INPI + disponibilidade do nome na Play Store/App Store.
5. **Atualizar o Firebase / Google Cloud** (projeto `wityu-499413`) — ainda esta com a marca antiga:
   - display name do projeto Firebase (o *project ID* `wityu-499413` e o bucket
     `wityu-499413.firebasestorage.app` sao **imutaveis** — so o nome de exibicao muda);
   - **app name da tela de consentimento OAuth** (Cloud Console > APIs & Services > OAuth consent screen):
     este e **visivel ao usuario** — no login com Google aparece "<app name> quer acessar sua conta";
   - nickname do app Android no Firebase (cosmetico).
   Como `com.wityu.app` segue congelado, **nao** e preciso registrar app novo nem gerar um
   `google-services.json` novo.

## 🔴 INFRA FORA DO AR: assinatura Azure desabilitada (2026-07-26) + e2e kids 44/44 em ambiente local
**Sintoma**: app do fundador "só fica carregando". **Causa**: NÃO é código — a assinatura Azure
(`d038c7dc-…`) foi **desabilitada** (`ReadOnlyDisabledSubscription`). Consequências verificadas:
API responde **403 em tudo** (inclusive `/health`), Postgres `mvp-sf-pg-96164:5432` **inalcançável**
(`TcpTestSucceeded: False`), e **qualquer deploy/restart é recusado** (assinatura read-only).
👉 **Ação do fundador (única saída)**: portal Azure → Subscriptions → reativar (crédito/limite de gastos/
pagamento). Reconfirmado 2×: `webapp restart` é recusado com o mesmo erro — não há contorno por código.
👉 **Deploy já preparado**: `powershell -File apps/api/scripts/deploy-prod.ps1` (da raiz) faz tudo assim que
a assinatura voltar — ACR build → restart → espera `/health` 200 → **smoke test que distingue rota nova
no ar (401) de imagem velha (404)**. Um monitor local está armado observando o fim do 403.
Enquanto isso, o bloqueio no aparelho da criança **continua valendo** (enforcement roda local com o
último estado em cache, default-deny + regras de horário nativas); o que cai é tudo que depende de rede.

**Como os testes do modo kids foram garantidos mesmo com a infra fora** (contorno montado nesta rodada):
Postgres 16 descartável em Docker (`wityu-e2e-pg`, porta 55432) + `prisma db push` do schema
introspectado (só no banco local — produção nunca tocada) + API local em `dist/` → `E2E_BASE=127.0.0.1:3000
node scripts/e2e-kids.mjs`. Ambiente derrubado ao final. **Resultado: 44/44 PASS.**
- **2 falhas iniciais eram expectativas velhas do script, não regressões** (corrigidas):
  (a) `profile before approval` esperava `member`, mas o correto hoje é **`pending`** (a tela de espera
  foi criada justamente pra isso); (b) `my-status without policy` esperava `hasPolicy=false`, mas hoje a
  política **nasce ao primeiro read** de uma criança aprovada (enabled), pra o device já enforçar.
- **+9 testes novos** cobrindo o que as rodadas 11-12 entregaram e não tinham e2e: pedido de liberação
  pelo painel de bloqueio → aparece na fila do responsável → 403 se a criança tentar ler a fila →
  aprovar → **sai da fila e o app fica whitelisted na política** → foto do membro pelo responsável,
  403 pra criança e 400 pra payload inválido.

## 📋 Pendências no gerencial + bateria e "último lugar" que nunca funcionaram (2026-07-26, rodada 11)
Três achados do fundador na tela de gerenciamento da criança. **Sem build nesta rodada** (pedido dele —
mais melhorias vêm antes de empacotar).
1. **Pedidos só chegavam por push** — se o responsável perdesse a notificação, não havia onde aprovar.
   Agora há um **card "Aguardando você"** (`PendingRequestsCard`, com badge de contagem) na tela do membro
   **e** na do controle parental, com **aprovar/recusar inline**: tempo extra (tabela `extra_time_requests`,
   fluxo existente) e **liberação de app** — que não tinha tabela. Estratégia schema-frozen: o pedido vive
   em `audit_logs` (46 = solicitado, **48 novo** = resolvido); pendente = último 46 sem 48 depois, janela
   de 24h. Aprovar grava `IsWhitelisted` (ou usa `temporaryAllowApp` no botão **"Por 1h"**), recusar só
   fecha; ambos avisam a criança (push + realtime `AppAccessDecided`) e o device re-sincroniza em segundos.
   Rotas: `GET /parental/children/:id/requests`, `POST .../requests/app-access`.
2. **"Bateria" sempre "—"**: `expo-battery` estava **instalado e nunca usado** — nada no cliente reportava.
   Agora o **heartbeat da criança** (60s) manda `batteryLevel`, e o `useReportLocation` também (centralizado
   no hook, então home/criança/idoso ganham de graça).
3. **"Último lugar" sempre "—"**: `family_members.LastLocationLabel` era **lido e nunca escrito** por
   ninguém. Agora o cliente faz **reverse-geocode** (`expo-location`) do fix e envia `locationLabel` no
   `POST /locations`; a API persiste (truncado em 120 chars). Best-effort — sem rede, só não rotula.
4. **Tela do membro reorganizada** (mesmo dia): removido o card "hero" de presença (avatar + nome +
   "Offline · visto…" + badge do papel) — era redundante com o header. O **avatar foi pro canto superior
   direito do header**, clicável, com o mesmo fluxo de foto do perfil do adulto (pick → resize 256px →
   data URI) e badge de câmera; toque com foto existente abre "Alterar/Remover". Só responsáveis podem
   editar (`canManage`), demais veem o avatar sem ação. A presença não se perdeu: virou a linha **"Visto
   por último"** no card de detalhes, junto de Bateria e Último lugar.
   - API nova: `PUT /families/:familyId/members/:memberId/avatar` (`setMemberAvatar`) — guard de
     admin/guardião na família, mesma validação do avatar próprio (https ou data URI ≤400k), audita a
     mudança e emite `ProfileUpdated` pro membro. Motivo: só existia "atualizar MINHA foto"; criança/idoso
     raramente põem a própria.
- TS mobile+api OK, 28/28 testes. ⬜ Falta: build/deploy quando o fundador pedir.

## 🛡️ Escudo em processo separado + ícone da marca no overlay (2026-07-26, rodada 10)
**Confirmado em device**: overlay "App bloqueado" aparecendo sobre o launcher ✅ e Device Admin ativo
(prova: "Forçar parada" fica **cinza** nas Informações do app — o MIUI só desabilita isso para device
admins) ✅. **Falha restante**: ao "fechar todos" os apps, a proteção parava.
- **Causa raiz**: o `AppBlockShieldService` rodava **no mesmo processo** do app RN. Limpar os recentes no
  MIUI mata o processo da task inteira → o escudo (e o AccessibilityService com ele) morriam junto;
  `stopWithTask="false"` não salva quando é o PROCESSO que é morto, não só o serviço.
- **Fix**: `android:process=":shield"` — o escudo agora vive em processo próprio, isolado da task do app.
  Fechar todos não o alcança. Como um processo separado não pode confiar em SharedPreferences escritas
  pelo processo principal (instância potencialmente stale), o estado (`enabled`) chega via **extra do
  Intent** e é cacheado no serviço (START_STICKY entrega intent nulo no restart → mantém o último valor).
- **Heartbeat interno** (Handler, 5 min): enquanto o processo do escudo está vivo ele re-arma o watchdog
  sozinho — sem depender de alarme sobreviver ao OEM. Watchdog do AlarmManager caiu p/ **10 min** (só
  cobre o caso "processo morto mesmo assim").
- **Passo "Travar nos recentes"** no guia (só em OEM agressivo): puxar o card do WardYou pra baixo → cadeado.
  É o mecanismo do MIUI que impede o "fechar todos" de matar o app — instrução pura (não há API). i18n ×4.
- **Ícone oficial no overlay** (pedido do fundador): o badge do painel "App bloqueado" agora carrega o
  ícone real do app (`packageManager.getApplicationIcon`) no lugar do emoji 🛡️.
- TS + 21/21 + Kotlin OK. APK **`wityu-20260726-shieldproc.apk`** (= `wityu-latest.apk`).

### ✅ QA automatizada no emulador (2026-07-26) — verificada por adb, sem depender do device do fundador
Rodada no AVD `wityu_test` (API 33) com build x86_64 à parte; a11y + usage habilitados via `adb settings`/
`appops`, estado de enforcement injetado direto em `shared_prefs/wityu_app_block_prefs.xml` (`adb root`),
firewall total com só o WardYou na whitelist. Resultados **observados**:
1. **Escudo em processo próprio sobe sozinho**: ao religar o a11y service, `ps` mostra
   `com.wityu.app:shield` — iniciado pelo `onServiceConnected`, sem o JS rodar.
2. **Sobrevive à morte do processo principal** (`kill -9` no `com.wityu.app`, equivalente ao "fechar
   todos"): o pid do `:shield` permanece o MESMO; o processo principal é ressuscitado pelo sistema.
3. **Bloqueio + overlay**: abrir o Chrome → foreground volta pro launcher E o painel "App blocked"
   aparece por cima, **sem abrir o WardYou** — com o **ícone oficial** (screenshot conferido).
4. **Bloqueio persiste após o kill**: com o app "fechado", abrir o Chrome de novo → bloqueado igual.
5. **Notificação "Proteção ativa"** (id 4211) presente antes e depois do kill.
Limite conhecido: o emulador é AOSP, não reproduz os task killers da MIUI/HyperOS — os passos de
blindagem (autostart, travar nos recentes, bateria) seguem necessários no aparelho real.

## 🔒 Proteção contra desinstalação — Device Admin (2026-07-26, rodada 9)
**Brecha achada pelo fundador no device**: mesmo com Configurações bloqueadas, a criança segura o ícone do
WardYou no launcher e toca **"Desinstalar"** — o menu é desenhado pelo LAUNCHER (whitelisted como essencial),
então o AccessibilityService nunca vê troca de app e não bloqueia. Uma desinstalação derruba todas as
camadas de uma vez. Fix canônico (mesmo dos concorrentes): **Device Admin**.
- `AppBlockDeviceAdminReceiver` + `res/xml/app_block_device_admin.xml`: enquanto o admin está ativo, o
  **Android recusa a desinstalação** ("app é administrador do dispositivo"). Políticas **mínimas** —
  só `force-lock`; **sem wipe-data, sem controle de senha** (nada que possa brickar o aparelho da criança,
  e defensável no review da Play).
- `onDisableRequested` mostra aviso do sistema; `onDisabled` grava flag em prefs → o **heartbeat** envia
  `adminDisabled` → API dispara push **high-priority** "⚠️ Proteção contra desinstalação removida" +
  realtime aos tutores (sem throttle — a flag já é one-shot no device; audit `ParentalProtectionDisabled`
  com `reason: deviceAdminDisabled`). Ou seja: desativar o admin **não é silencioso**.
- **Bônus antifurto**: `lockScreen` agora tem 2 caminhos — ação global de acessibilidade (API 28+) e
  **`DevicePolicyManager.lockNow()`** via a política force-lock (funciona também em Android < 9 e sem
  acessibilidade). `canLockScreen` reflete os dois.
- **Passo 0 do guia de blindagem** ("Impedir desinstalação", com check ao vivo) — posto **primeiro** por ser
  o buraco mais largo; card do ChildHome também cobra. i18n ×4 (JS) + strings nativas pt/en/es/fr.
- TS mobile+api OK, 28/28 testes. APK **`wityu-20260726-antiuninstall.apk`** (= `wityu-latest.apk`) +
  **API redeployada** (health 200) — ambos no ar. ⚠️ Limite honesto: Device Admin **impede desinstalar**, mas o usuário
  ainda pode desativá-lo em Ajustes → Segurança (multi-passo, com aviso, e o responsável é avisado na hora).
  Blindagem absoluta exigiria **Device Owner** (provisionamento via ADB/QR num aparelho resetado) — próximo
  nível, se o fundador quiser.

## 🎉 CONFIRMADO EM DEVICE + proteção agora sobrevive ao app fechado (2026-07-25, rodada 8)
**Fundador validou no Redmi**: bloqueio + roteamento + tela "App bloqueado / pedir liberação" funcionaram
**perfeitamente, sem abrir o WardYou** — o fluxo arquitetural pedido está entregue e verificado em campo.
**Novo achado dele**: ao FECHAR o WardYou, a proteção parava e os apps bloqueados voltavam a abrir.
Causa raiz: o escudo (FGS que segura o processo) só era iniciado **pelo JS** (`setEnforcementState`) —
app fechado ⇒ ninguém religa ⇒ a MIUI mata o processo ⇒ o AccessibilityService cai junto. Fix em 4 camadas,
todas independentes do app RN estar vivo:
1. **AccessibilityService vira o dono do keep-alive**: `onServiceConnected` inicia escudo + watchdog se há
   política ativa (o service é bound pelo SO e volta sozinho, então é o lugar certo — antes dependia do JS).
2. **`android:stopWithTask="false"`** no `AppBlockShieldService` + `onTaskRemoved` que se re-arma: **fechar o
   app (swipe dos recentes) não derruba mais o serviço**.
3. **Watchdog `AppBlockWatchdog` (AlarmManager, 15 min, one-shot re-armado)**: o alarme vive no SISTEMA, então
   sobrevive à morte do processo — dispara, acorda o processo, religa o escudo (`setExactAndAllowWhileIdle`
   com fallback inexato p/ Android 12+ sem SCHEDULE_EXACT_ALARM). Receiver também trata QUICKBOOT_POWERON.
4. **Auto-cura no evento de acessibilidade** (throttle 60s): se o killer parou escudo/watchdog mas o service
   segue vivo, religa os dois na próxima interação — custo zero com o telefone parado.
   Watchdog é cancelado quando a proteção é desligada (sem gastar bateria à toa).
Nota: o estado em prefs é default-deny (`blockAll` + whitelist), então mesmo com o JS morto o cache mantém
o bloqueio correto — o que faltava era só o processo continuar vivo. Kotlin compila limpo.

**+ Regras temporais movidas pro nativo** (achado ao revisar o código, não pelo teste): a decisão do JS é
um **snapshot**; com o app fechado ninguém recomputava, então (a) o **horário de sono nunca começava** a
bloquear e (b) uma **liberação temporária nunca expirava** — a criança ficaria com acesso permanente ao app
liberado "por 1h" se o WardYou não fosse reaberto (buraco real de segurança). Agora o `syncEnforcement` envia
junto `hardBlockWindowsJson` (`[{s,e,d}]` sono + schedules blockAll) e `tempAllowsJson` (`{pkg: epochMs}`),
e `AppBlockTimeRules` reavalia **a cada troca de app** contra o relógio do aparelho (mesma regra
Monday-bit0/overnight do `enforcementLogic.ts`; whitelist colapsa no hard block; temp allow ativo fura o
hard block, temp expirado deixa de valer). A lógica pura e seus 21 testes ficaram **intactos** — só o
plumbing de plataforma mudou. TS + 21/21 OK.
APK final da rodada: **`wityu-20260725-bg-timerules.apk`** (= `wityu-latest.apk`) — persistência do escudo
+ regras temporais nativas juntos. Substitui o `wityu-20260725-background.apk`.
APK **`wityu-20260725-background.apk`** (= `wityu-latest.apk`). ⬜ Validar em device: bloqueio persistindo
com o WardYou fechado (swipe dos recentes) e depois de ~20 min parado.

## ✅ Overlay antes do HOME (2026-07-25, rodada 7) — corrige race de transição na MIUI
Melhoria fundamentada (não chute): a ordem era `GLOBAL_ACTION_HOME` → depois overlay. Ir pra Home inicia
uma transição de janela, e adicionar janela DURANTE a transição é o que gera `BadTokenException` /
overlay descartado na MIUI/HyperOS — provável causa se o painel não aparecer. Invertido: **overlay
primeiro** (anexa sobre a janela ainda estável do app bloqueado), **depois HOME** como backstop, via
callback `onShown` que roda sempre (sucesso ou falha do add) → o kick pra Home nunca depende do overlay
renderizar, então enforcement não regride. Backstop guardado (roda 1x). Kotlin compila. Aditivo.
APK **`wityu-20260725-overlay5-order.apk`** (= `wityu-latest.apk`) — reúne rodadas 1-7 do dia.

## ✅ Full-screen intent como 3º caminho do overlay (2026-07-25, rodada 6) — UI do background garantida
Belt-and-suspenders final pró-reteste MIUI/HyperOS: se **ambos** os overlays (a11y + app-overlay) forem
suprimidos pelo OEM, o `AppBlockOverlay` dispara um **full-screen-intent notification** (mecanismo de
chamada recebida — `CATEGORY_CALL` + `setFullScreenIntent(pi, true)`) apontando pro deep link
`wityu://blocked` → a tela aparece **sozinha, do background**, que é o que OEMs permitem (diferente do
`startActivity` puro que falhou nas 1ªs tentativas). Perm `USE_FULL_SCREEN_INTENT` no manifest;
diagnóstico reconhece `fullscreen-intent` como sucesso. Aditivo — não toca no kick pra Home. TS+Kotlin OK.
APK **`wityu-20260725-overlay4-fsi.apk`** (= `wityu-latest.apk`).

## ✅ Auto-diagnóstico do overlay (2026-07-25, rodada 5) — reteste vira sinal objetivo
Pra fechar o loop de "aparece no device?" sem depender de impressão visual: o `AppBlockOverlay` agora
grava em prefs QUAL caminho renderizou (`a11y-overlay`/`app-overlay`) ou o erro (`failed: <Exception>`)
a cada tentativa. Bridge `getLastOverlayResult()` + linha de diagnóstico na tela de blindagem
(`protection-setup`): depois de abrir um app bloqueado, o tutor vê "Tela de bloqueio testada e
funcionando ✓" ou o motivo da falha. Risco zero ao enforcement (só escreve string). i18n ×4
(`shieldSetup.diagOk/diagFail`). Typecheck + 21/21 + Kotlin compila limpo. APK
**`wityu-20260725-overlay3-diag.apk`** (= `wityu-latest.apk`).

## ✅ Overlay de bloqueio blindado p/ MIUI (2026-07-25, rodada 4) — fallback SYSTEM_ALERT_WINDOW
Preventivo pró-reteste (fundador está em Redmi/HyperOS, o OEM mais agressivo; a tela de bloqueio já
falhou 2x com deep link). O overlay de acessibilidade (`TYPE_ACCESSIBILITY_OVERLAY`, sem permissão)
continua sendo o caminho primário, mas ganhou **fallback**: se o `addView` falhar (OEM suprime o
overlay de a11y), tenta `TYPE_APPLICATION_OVERLAY` — que exige "sobrepor a outros apps"
(SYSTEM_ALERT_WINDOW), permissão que a MIUI expõe num toggle explícito. Entre os dois, o painel aparece
em qualquer aparelho.
- `AppBlockOverlay.show` monta a lista de tipos (a11y sempre; app-overlay só se `canDrawOverlays`) e
  tenta em ordem. Manifest do módulo ganhou `SYSTEM_ALERT_WINDOW`.
- Bridge nova: `canDrawOverlays()` + `requestOverlayPermission()` (abre
  `ACTION_MANAGE_OVERLAY_PERMISSION`).
- Guia de blindagem (`protection-setup.tsx`) ganhou o passo "Sobrepor a outros apps" (com check ao vivo);
  card de blindagem do ChildHome nag também se overlay off. i18n ×4 (`shieldSetup.overlay*`).
- Typecheck + 21/21. APK **`wityu-20260725-overlay2.apk`** (= `wityu-latest.apk`). ⚠️ 1º build falhou por
  faltar `import android.os.Build` no `AppBlockOverlay.kt` (tsc não pega Kotlin) — corrigido no 2º.

## ✅ Toggles otimistas em todo o app (2026-07-25, rodada 3) — fim do "todos os switches escurecem 2s"
Feedback do fundador: tocar num switch da tela de Apps escurecia **todos** os switches por ~2s. Causa:
`disabled={save.isPending}` em cada toggle + zero update otimista (UI só mudava na resposta do servidor).
Fix em duas camadas:
- **Componente `Toggle` (fix global)**: agora tem estado otimista interno — o knob vira **na hora** do
  toque e reconcilia com a prop `value` quando o servidor responde (limpa o override na mudança da prop;
  safety de 4s pra não travar se um save falhar e voltar ao mesmo valor). Vale pra QUALQUER chamador,
  com ou sem update otimista no hook.
- **Removido `disabled={...isPending}`** de todos os toggles (apps, política, sono, bloqueios, zonas
  ×3, consentimentos, notificações, perfil) — só sobrou `disabled` em gates legítimos (consentsLoading,
  antifurto não-hidratado, botão de conceder consentimento).
- **`useSaveAppRules` com update otimista de cache** (`onMutate`/`onError` rollback/`onSettled`): como o
  PUT substitui o conjunto todo, a projeção dos inputs no cache é exata — a lista reflete a mudança
  instantânea, servidor confirma depois.
- Typecheck + 21/21. APK **`wityu-20260725-overlay.apk`** (= `wityu-latest.apk`) reúne rodadas 1-3 do dia
  (escudo + overlay nativo + toggles otimistos).

## ✅ Overlay nativo de bloqueio + "Proteção ativada" + barra viva (2026-07-25, rodada 2) — pós-2º teste
2º teste em device: kick-out perfeito (<1s), MAS a tela de bloqueio via deep link **só aparecia ao abrir
o WardYou depois** — MIUI engole `startActivity` de background (silencioso, sem exception). Fix
arquitetural definitivo + 2 pedidos de UX do fundador:
- **Overlay de acessibilidade** (`AppBlockOverlay.kt`, `TYPE_ACCESSIBILITY_OVERLAY`): o próprio service
  desenha o painel "App bloqueado" **na hora do kick** — esse tipo de janela **não precisa de permissão
  nenhuma** e é imune às restrições de background-activity-launch (o pop-up permission da MIUI vira
  irrelevante). UI 100% programática (sem tema/AppCompat no service), cores da marca, strings nativas
  pt (default) + values-en/es/fr. Botões: **Pedir liberação** e **Pedir mais tempo** (chips 15/30/60) →
  gravam na fila `pending_requests` do SharedPreferences (cap 20) + `AppBlockEventBus.poke()`;
  confirmação "Pedido enviado! ✓" e auto-dismiss (30s idle / 2,5s pós-ação). Deep link/rota
  `app/blocked.tsx` continua existindo como fallback, mas o fluxo principal é o overlay.
- **Ponte fila→API** (`useAppBlockRequests`, montado no AuthGate): drena a fila e POSTa
  (`request-app-access` / `extra-time/request`) com a sessão da criança — dispara no poke (instantâneo
  com o processo vivo via escudo FGS), no mount e a cada 60s; falha de rede → retry na próxima janela.
- **Card "Proteção ativada" NÃO-clicável** no ChildHome (accessibility+usage on): vira status verde com
  escudo ✓ — sem atalho de volta pras configurações onde a criança poderia caçar o desligar (pedido
  explícito do fundador; tamper alert continua cobrindo o caso de desligarem por fora).
- **Barra de progresso viva**: `used = max(server, UsageStats local)` recalculado a cada tick de 60s
  (mesmo filtro do reportUsage — WardYou não consome budget); countdown do header idem (display only —
  o enforcement continua usando o remaining do servidor).
- Typecheck + 21/21 mobile. Sem mudança de API nesta rodada (a rodada 1 do dia já subiu os endpoints).

## ✅ Escudo protetor v1 + tela de bloqueio + mapa expandido (2026-07-25) — pós-1º teste em device real
**1º teste em device real do modo criança (Redmi/MIUI): o firewall FUNCIONOU** — bloqueou tudo — mas
depois "liberou sozinho": comportamento clássico da MIUI de matar o processo e desligar a chave de
Acessibilidade. Rodada fecha os dois pedidos do fundador ("tela dizendo que está bloqueado com pedido
de liberação/tempo" e "nunca parar em background") + mapa da família expandível:
- **Tela de bloqueio** (`app/blocked.tsx`): o AccessibilityService, além do kick pra Home (garantido),
  lança `wityu://blocked?pkg&label` (debounce 5s/pkg, try/catch — MIUI sem permissão de pop-up só faz
  o kick). Tela mostra "«app» não está liberado" + **Pedir liberação** (novo
  `POST /parental/request-app-access` → push+realtime aos tutores, throttle 5min/app em memória, audit
  46) + **Pedir mais tempo** (15/30/60, fluxo extra-time existente) + voltar. i18n ×4.
- **Escudo persistente**: `AppBlockShieldService` (FGS `specialUse`, notificação MIN "Proteção WardYou
  ativa", START_STICKY) ligado/desligado pelo próprio `setEnforcementState`; `AppBlockBootReceiver`
  (BOOT_COMPLETED/MY_PACKAGE_REPLACED) religa após reboot/update. Mantém o processo em prioridade de
  foreground → MIUI para de matar o service.
- **Blindagem guiada** (`app/protection-setup.tsx` + card no ChildHome): isenção de bateria (dialog do
  sistema, com check real `isIgnoringBatteryOptimizations`), autostart do OEM (intents MIUI/Huawei/
  Oppo/Vivo com fallback) e pop-up em background (MIUI). Card aparece só em OEM agressivo/sem isenção;
  flag `wityu_shield_setup_done` no storage. Novas perms: FOREGROUND_SERVICE(_SPECIAL_USE),
  RECEIVE_BOOT_COMPLETED, REQUEST_IGNORE_BATTERY_OPTIMIZATIONS (manifest do módulo).
- **Tamper alert**: heartbeat detecta transição HasAccessibility true→false com política ativa → push
  high-priority "⚠️ Proteção desativada" + realtime `ChildProtectionChanged` aos tutores (throttle
  30min, audit 47). Cliente invalida `["parental","children"]`.
- **Mapa da família expandido** (`app/family-map.tsx`): tocar no preview do mapa na home abre
  fullscreen reutilizando `TripLiveMap` (pins de avatar, foco por membro) — módulo de trajetos **não
  foi tocado**, só importado. Preview ganhou `pointerEvents="none"` pro toque sempre expandir.
- Typecheck mobile+api OK, testes 28/28. **Typed routes**: rotas novas exigem regenerar
  `.expo/types/router.d.ts` — `expo start` rápido resolve (export web NÃO regenera).
- ⚠️ Validar em device: escudo sobrevivendo à MIUI (com blindagem feita), tela de bloqueio aparecendo
  (precisa da permissão de pop-up em background na MIUI), push de pedido de liberação chegando no tutor.

## ✅ Build p/ teste do modo criança em device real (2026-07-25)
APK **`wityu-20260725-childmode.apk`** (= `wityu-latest.apk`) gerado e subido no Blob (SAS 7 dias) para o
fundador instalar no telefone da criança e validar o firewall/kick-out real — **nenhuma mudança de código**
desde 16/07 (rebuild só-JS do mesmo fonte, mesmo `android/`); auditoria pré-build reconfirmou o circuito
completo: lista de apps instalados → `/parental/my-apps` → allowlist do tutor → enforcement no device
(6 mecanismos: firewall default-deny, tempo/app, limite global, liberar por N horas, pausa remota, sono/janelas).
⚠️ Toolchain: `node.exe` sumiu de `C:\Program Files\nodejs` (instalação quebrada — npm ficou, binário não);
resolvido com **Node portátil 22.14.0 em `C:\Android\node`** (sem admin, mesmo padrão do resto do toolchain).
Gradle precisa dele no PATH: `export PATH="/c/Android/node:$PATH"` antes do `gradlew.bat`.

## ✅ Sessão persistente + trava biométrica + 2 fixes de UX (2026-07-16)
Quatro itens numa rodada (APK **`wityu-20260716-biometric.apk`** = `wityu-latest.apk`, com pacote
nativo novo → prebuild + build completo; API redeployada pelo item 1):
1. **Logout automático "depois de um tempo" — RESOLVIDO**. Causa raiz: refresh token é **uso único
   rotacionado**, mas agora há vários refrescadores independentes (app + tasks headless de trajeto FGS,
   parental-sync, trip-resume). Quando um rotaciona, os outros ficam com o token revogado → 401 →
   `clear()` → deslogado no meio do uso. Fix em duas camadas:
   - **Server** (`authService.refresh`): **janela de tolerância de 60s** — um token revogado MAS
     recém-rotacionado (`ReplacedByTokenHash` setado, revogado ≤60s) é aceito e emite um token novo, em
     vez de falhar. Fora da janela = reuso genuíno → rejeita.
   - **Cliente** (`api/client.doRefresh` + `session.reloadFromStorage`): refresca a partir do token mais
     fresco do **storage** (uma task de background pode tê-lo rotacionado lá); se ainda assim for
     rejeitado, relê o storage e tenta de novo antes de desistir; erros de rede **nunca** deslogam.
2. **Trava biométrica estilo WhatsApp** (`expo-local-authentication`): `useAppLock` (enabled persistido,
   locked em runtime) + `AppLockGate` no root (tela cheia sobre o app; trava no cold start e a cada
   background→foreground; **nunca** na tela de login — gated em `status==="authenticated"`). Toggle em
   Ajustes → Segurança (só aparece se há digital/rosto cadastrado; ligar/desligar exige biometria).
   `services/auth/biometrics.ts` é wrapper best-effort lazy (web = no-op).
3. **SOS/antifurto com biometria**: overlay do alarme ganhou botão "Desligar com a digital"; e o Modo
   Guarda agora **arma sem exigir PIN** quando há biometria (a digital do dono desliga o alarme) — PIN
   vira opcional (fallback). i18n ×4.
4. **Ícone do WardYou nas notificações**: `notification-icon.png` (escudo monocromático) plugado no
   `expo-notifications` → some o círculo cinza genérico na barra de status/bandeja (vale p/ a
   notificação fixa do trajeto E todos os pushes), tingido com a cor da marca.
5. **Flash "Unmatched Route" pós-Google SSO**: criadas `app/auth/callback.tsx` (spinner "Entrando…"
   enquanto o AuthGate assume) e `app/+not-found.tsx` (Redirect p/ "/") — nunca mais mostra o 404 do
   Expo Router.

## ✅ Modo viajante — gap de SOS fechado (2026-07-16)
Auditoria do modo viajante: onboarding "Sou viajante" + TravelerHome + stack de trajetos já estavam
prontos. **Gap achado e corrigido**: o SOS só notificava a FAMÍLIA — um viajante sem família acionava
SOS e **ninguém era avisado**, e companheiros de trajeto fora da família nunca recebiam nada, apesar de
`ReceiveSosAlerts` ser coletado no aceite do convite (e nunca usado). Fix **aditivo em
`routes/sos.ts`** (nenhum arquivo do módulo de trajetos congelado foi tocado): após o fluxo de família,
o SOS agora também emite realtime `SosTriggered` + push high-priority "🆘 SOS no trajeto ({nome})" para
os membros ativos de todos os trajetos ativos do acionador que optaram por `ReceiveSosAlerts`,
deduplicado contra os destinatários da família. Sem mudança no cliente (handler `SosTriggered` já
vibra/invalida por usuário) — **só redeploy da API, sem APK novo**.

## ✅ Modo idoso v2 (2026-07-16) — scheduler, lembretes, alerta de inatividade, adesão de medicação
A base (check-in 1-toque, CRUD de medicações, home simplificada) já existia mas era 100% pull — o
cuidador nunca era avisado de nada e não havia NENHUM mecanismo de horário na API. Fechado agora:
- **Scheduler in-process** (`apps/api/src/scheduler.ts`, tick 60s, iniciado no server.ts;
  `ELDER_SCHEDULER=off` desliga; dedupe em memória por dia — single-container, sem lock distribuído):
  1. **Lembrete de remédio**: push high-priority ao idoso em cada horário configurado (`Times` CSV,
     `DaysOfWeek` 0 = todo dia, senão bitmask Seg-bit0).
  2. **Lembrete de check-in** (`ELDER_CHECKIN_REMINDER`, default 09:00 local): push ao idoso se ainda
     não fez check-in hoje.
  3. **Alerta de inatividade** (`ELDER_INACTIVITY_ALERT`, default 14:00 local): idoso AINDA sem
     check-in → push high-priority + realtime `ElderInactivityAlert` aos cuidadores ("Que tal ligar?").
- **Fuso local de verdade** (`lib/localTime.ts`, `ELDER_TZ` default America/Sao_Paulo, via Intl/ICU):
  "hoje" do check-in deixou de ser UTC (check-in às 22h BRT contava no dia errado).
- **Push no check-in**: cuidador recebe "💚 {nome} confirmou que está bem hoje" (antes só realtime).
- **Adesão de medicação ("Tomei")**: mesma estratégia schema-frozen do check-in — cada dose confirmada
  é um `audit_logs` (Action `ElderMedicationTaken`=45, MetadataJson {medicationId,time,name}),
  idempotente por (med,horário,dia). Rotas novas: `POST /elder/medications/:id/taken`,
  `GET /elder/adherence/my`, `GET /elder/:id/adherence`, `GET /elder/:id/check-in/history?days=N`.
  Realtime `ElderMedicationTaken` para o cuidador.
- **ElderHome**: cada dose de hoje ganhou botão grande **"Tomei"** (verde, vira ✓ "Sua família foi
  avisada"); i18n ×4.
- **Tela do cuidador** (`elder/[elderUserId].tsx`): cards novos — **bateria do aparelho** (ícone
  vermelho ≤20%) + **visto por último** (dados que já existiam no DTO e nunca eram renderizados),
  **remédios de hoje** (chips ✓/pendente por dose) e **check-ins dos últimos 7 dias**.
- Pendências conhecidas (registradas, não implementadas): detecção de queda (diferencial estratégico,
  ARQUITETURA-AGENTES), fonte ampliada dedicada, idoso como perfil gerenciado sem login,
  `family_elder_settings` (toggles legados) continua não exposto.
- APK **`wityu-20260716-elder2.apk`** (= `wityu-latest.apk`) + API redeployada juntos.

## ✅ Controle parental v2 "Kids360, só que melhor" (2026-07-16) — apps instalados, liberar por horas, pausa temporizada, sync em segundos
Pedido do fundador: tutor vê os apps instalados no aparelho da criança e configura bloqueio total OU
libera apps por um período de horas. **Módulo de trajetos congelado (não foi tocado).**
- **Estados temporizados SEM tocar no schema legado** (`parentalService.ts`): o prazo viaja codificado
  no `AppCategory` varchar(40) como `"Categoria|until:<epochSec>"`; decodificação SÓ no service — os
  clientes recebem `allowedUntil`/`pausedUntil` limpos. Pausa temporizada usa uma linha sentinela
  oculta em `app_rules` (`__wityu.pause`), com **lazy-expire** em qualquer leitura (sem scheduler).
  Sentinelas são filtradas de toda listagem e protegidas do replace-set do PUT rules; `upsertAppRules`
  re-codifica o prazo sobrevivente (o guardião faz round-trip da categoria decodificada).
- **Novos recursos API**: `POST .../apps/:pkg/temporary-allow {hours: 0..24}` (0 limpa);
  `remote-action` aceita `durationMinutes` (pausa auto-expira); `mapRule` expõe `configured`
  (UpdatedByUserId ≠ criança = tutor já decidiu — a descoberta do device grava o id da criança);
  ações de auditoria 43/44.
- **Sync em segundos, não 60s**: `notifyChildPolicyChanged` (9 mutações: policy, rules, temp-allow,
  remote-action, websites, sleep, block-schedules ×3) → realtime `ParentalPolicyChanged` + **FCM
  data-only `parental-sync`** → no device da criança: handler realtime chama `fullParentalSync` na hora
  (app aberto) e a task headless de push (`pushBackgroundTask`) hidrata a sessão Zustand e re-sincroniza
  **com o app morto**. Tutor pausa → aparelho da criança obedece em segundos.
- **Fix de segurança no enforcement** (`enforcementLogic.ts` + 5 testes novos, 21/21): pausa/sono/
  janela/limite estourado agora **colapsam a whitelist para só o WardYou** — antes, apps liberados
  continuavam funcionando durante a pausa (o service nativo deixa whitelisted passar pelo blockAll).
  A liberação temporária (`allowedUntil`) é a ÚNICA que atravessa o hard-block (válvula de escape:
  "pausa tudo mas deixa o WhatsApp por 1h") e ignora o limite diário por-app enquanto ativa.
- **UI do tutor**: `apps.tsx` com 3 seções — "Novos no aparelho" (badge decidir, borda azul; =
  `!configured`), "Liberados" (inclui temporários com "Liberado até HH:MM") e "Bloqueados" — + botão
  relógio por app (modal 1/2/4/8h, remover liberação). Detalhe da criança: **pausar por 30min/1h/2h/
  indefinido** com countdown "Pausado até HH:MM". i18n ×4.
- **Criança**: `reportInstalledApps` também a cada 15 min com o app aberto (era só no cold open).
- APK **`wityu-20260716-parental2.apk`** (= `wityu-latest.apk`) + API redeployada juntos.
- ⚠️ Validação em device pendente: kick-out real do AccessibilityService (bridge JS→nativo só passou a
  funcionar hoje — ver achado do stub), temp-allow ponta-a-ponta, pausa expirar sozinha no aparelho.

## ✅ Eventos de trajeto ponta-a-ponta + retomada por push (2026-07-16) — "sem precisar abrir o app"
Fecha o gap "o aparelho do membro só fica sabendo do trajeto quando abre o app". API + cliente:
- **API (`routes/trips.ts` + `lib/fcm.ts` + helper `notifyTripMembers`)**:
  - Aceite de convite → realtime `TravelMembersChanged` a todos os membros + push "«nome» entrou no
    trajeto" aos demais. Encerrar/deletar/sair → `TravelClosed`/`TravelMembersChanged` + push "Trajeto
    encerrado" (delete AGUARDA o snapshot dos membros antes do cascade).
  - **Nudge de retomada**: no `GET /:id/map`, membro com ShareLiveLocation cujo último fix passou de
    2min (ou nunca postou) recebe **FCM data-only high-priority** `{type:"trip-resume"}` (throttle
    5min/usuário, Map em memória). `fcm.ts` ganhou `dataOnly` (sem bloco notification, priority high).
- **Cliente**:
  - `useRealtimeSync`: `TravelMembersChanged`/`TravelClosed` → invalidate `["trips"]` → o
    `useTripLocationBroadcast` liga/desliga a transmissão na hora com o app aberto/em background.
  - **Task headless de push** (`pushBackgroundTask.native.ts`, registrada via
    `Notifications.registerTaskAsync` no `usePushRegistration`): data push `trip-resume` → 
    `resumeTripTrackingFromPush()` (`tripLocationTracking.native.ts`) re-busca `/travels` direto da API
    (com refresh de token), regrava a lista e religa o serviço de localização — **com o app morto, sem
    interação**. Sem prompt de permissão (checa `getForegroundPermissionsAsync` silencioso); textos da
    notificação fixos em pt (i18next não existe no contexto headless).
  - Resultado: alguém abrindo o mapa do trajeto "acorda" qualquer membro que parou de transmitir.
- APK **`wityu-20260716-tripevents.apk`** (= `wityu-latest.apk`) + API redeployada juntos.

## 🔴→✅ Regressão "mapa vazio em trajeto novo" (2026-07-16) — corrida no task + camadas de resiliência
Fundador encerrou "Dubai" e criou "Tokio" em seguida → NINGUÉM postava posição no trajeto novo (mapa
"nenhum membro compartilhou posição", app aberto). **Causa raiz (corrida antiga, exposta pelo fluxo
encerrar→criar):** o tick do task headless que ainda processava a lista antiga recebia **410** do
trajeto encerrado e escrevia de volta seu snapshot obsoleto (geralmente `[]`) — **sobrescrevendo o
trajeto novo** que o hook tinha acabado de gravar — e chamava `stopTripLocationTracking()`, matando o
serviço. Sem posição até reabrir o app. Fixes em camadas (`tripLocationTracking.native.ts` +
`useTripLocationBroadcast.ts` + `locationService.ts`):
1. **Task nunca mais clobbera**: ao dropar trajetos 403/410, relê a lista ATUAL do storage e remove só
   os dropados; só para o serviço se o resultado ficar vazio.
2. **Retry no start**: `startLocationUpdatesAsync` com 1 retry (1,5s) — nunca morre calado no 1º soluço.
3. **Poster de primeiro plano em TODAS as plataformas** (antes era só web): watch 5s + POST a cada 10s
   enquanto o app está ativo → primeiro pin do trajeto novo em segundos + posições fluindo mesmo se o
   serviço do SO morrer. Duplicata com o serviço é inofensiva (mapa mostra o fix mais novo).
APK: **`wityu-20260716-livetrack2.apk`** (= `wityu-latest.apk`), substitui o `livetrack`.

## ✅ Rastreamento ao vivo "estilo Uber" (2026-07-15, madrugada) — cadência 45s → 10s
Fundador: posição dos viajantes precisa acompanhar o deslocamento como no Uber. Mudanças:
- **Emissor** (`tripLocationTracking.native.ts`): `timeInterval` 45s → **10s** (High accuracy,
  `distanceInterval: 0` heartbeat mantido, entrega imediata). Custo de bateria limitado à duração do
  trajeto. **Removido o guard "already started? return"** do `ensureTripLocationTracking` — ele fixava o
  aparelho pra sempre na cadência registrada pelo APK antigo; `startLocationUpdatesAsync` num task já
  ativo só troca as opções in-place, então agora todo open do app adota a cadência atual.
- **Receptor** (`useTripMap`): poll 20s → **10s** (o realtime `TravelLocationUpdated` continua chegando
  primeiro; o poll é rede de segurança). Servidor já emitia por POST — sem mudança de API.
- APK: **`wityu-20260716-livetrack.apk`** (= `wityu-latest.apk`). Pré-requisito no aparelho de CADA
  viajante: instalar o APK novo e abrir o app 1x (adota 10s) + aceitar a isenção de bateria.

## 🔴→✅ ACHADO CRÍTICO (2026-07-15, noite): stub do app-block empacotado em TODOS os APKs anteriores
Descoberto quando o card "Bloqueio de tela inativo" não fez nada ao tocar ("botão falso"): o
`modules/app-block/package.json` tinha **`"main": "index.ts"`** (com extensão explícita) — o Metro só
aplica o split por plataforma (`index.android.ts`) quando o main é **sem extensão**, então TODOS os
builds Android até aqui empacotaram o **stub no-op** (`index.ts`) no lugar do wrapper real. Ou seja:
**nenhuma chamada JS→nativo do app-block jamais rodou em device** — enforcement do modo criança
(setEnforcementState/usage/installed apps), acessibilidade e a trava antifurto eram todos no-op
silenciosos; o Kotlin sempre esteve correto e compilado no APK. Fixes:
- `"main": "index"` (sem extensão) no package.json do módulo → Metro resolve `index.android.ts` no
  Android (verificado via `expo export`: o bundle passou a conter o intent de acessibilidade).
- `openAccessibilitySettings()` ganhou fallback JS (`Linking.sendIntent("android.settings.
  ACCESSIBILITY_SETTINGS")` → `openSettings()`) pra nunca ser um botão morto.
- **Lição**: módulo local novo → conferir que o bundle contém o arquivo `.android.ts` (grep no export),
  e "validar em device" inclui validar que o JS chama o nativo de verdade.
- ⚠️ **Modo criança precisa de re-teste em device** agora que o bridge funciona de verdade.
- APK com o fix: **`wityu-20260715-appblock-bridge.apk`** (= `wityu-latest.apk`), o 3º e definitivo da
  noite — substitui `sosguard` e `pinfoto-lockwarn`.

## ✅ Hotfix pós-teste em device (2026-07-15, noite) — foto no pin (causa REAL) + aviso do bloqueio
O fundador instalou o `sosguard.apk` e reportou: foto AINDA branca no pin, e a chacoalhada disparou o
alarme mas **não travou a tela**. APK final: **`wityu-20260715-pinfoto-lockwarn.apk`** (= `wityu-latest.apk`).
1. **Foto no pin — causa raiz definitiva**: o `redraw()` não bastava porque o Fresco **nunca decodifica**
   a imagem dentro da subtree rasterizada do marker. O rnmaps tem o workaround interno
   `hackToHandleDraweeLifecycle` (attach manual do Drawee + recaptura no onFinalImageSet), mas ele SÓ
   checa o **filho direto** do `<Marker>` (`child instanceof DraweeView`) — nosso pin tinha a foto
   aninhada em 2 Views (padding→anel→Image), então o hack nunca engatava e TODA recaptura desenhava o
   círculo branco. **Fix (`AvatarMarker.native.tsx`)**: com foto, a `<Image>` (46px, anel via
   `borderWidth/borderColor`, `fadeDuration=0`) é agora o **filho direto** do Marker; sem foto, mantém o
   pin de iniciais custom (Text desenha síncrono, nunca teve o bug). Pin com foto perde o "rabinho" —
   aceito. Regra pra sempre: **imagem em marker do rnmaps = filho direto do Marker, nunca aninhada.**
2. **Trava não disparou**: era o serviço de acessibilidade desativado no aparelho — o prompt só
   aparecia no toggle de armar, e o fundador já estava armado desde antes do recurso existir. Fix:
   **card âmbar persistente** na tela SOS ("Bloqueio de tela inativo", `antifurto.lockDisabled*` i18n ×4)
   sempre que armado && Android && `!canLockScreen()`, re-checado no AppState active (volta das
   Settings); toque abre as configurações de acessibilidade. Obs. Android 13+: APK sideloaded pode exigir
   "Permitir configurações restritas" (Apps → WardYou → ⋮) antes de deixar ativar a acessibilidade.

## ✅ SOS/Antifurto (6ª rodada, 2026-07-15, parte 2) — título, vibração de alerta e trava real
**SHIPPED 2026-07-15**: APK `wityu-20260715-sosguard.apk` → **substituído na mesma noite pelo
`wityu-20260715-pinfoto-lockwarn.apk`** (hotfix acima) + API redeployada (canal `wityu_sos_v2` no ar,
health 200). Contém TODA a 6ª rodada: foto no pin, tracking em background endurecido, e os itens de
SOS/antifurto abaixo. Pedidos do fundador na mesma rodada:
1. **Título "SOS" removido** da tela (redundante com a tab bar + botão gigante) — `app/(tabs)/sos.tsx`.
2. **Vibração de atenção nos membros ao receber SOS** (estilo Uber "motorista chegando"):
   - App aberto: evento realtime `SosTriggered` agora dispara `Vibration.vibrate` com padrão longo
     (`useRealtimeSync.ts`).
   - App fechado: novo canal de notificação **`wityu_sos_v2`** com `vibrationPattern` longo + MAX +
     bypassDnd (`pushService.ts`) e `fcm.ts` (API) passa a enviar `channel_id: wityu_sos_v2`. Canal novo
     porque **canais Android são imutáveis** depois de criados — não dá pra editar o `wityu_sos` antigo
     (que fica registrado pra compatibilidade com a API antiga até o redeploy). ⚠️ **Redeploy da API deve
     sair junto com o APK novo** — se sair antes, os aparelhos com APK antigo recebem o push SOS no canal
     fallback (sem vibração forte/MAX).
3. **Modo Guarda — trava REAL da tela pós-arrancada** (Fase 2 do docs/antifurto.md, sem Device Admin):
   - `AppBlockAccessibilityService` agora guarda a instância viva (companion) e o `AppBlockModule` expõe
     `lockScreen()`/`canLockScreen()` via `performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN)` (API 28+).
     Ladrão só desbloqueia com a digital/PIN do dono — apps bancários inacessíveis.
   - `AntifurtoAlarmOverlay`: sessão de áudio em **background** (`setAudioModeAsync
     shouldPlayInBackground` — plugin do expo-audio já registra o media-playback FGS) ANTES de tocar a
     sirene, e trava a tela ~1,2s após o disparo (só no caminho da arrancada — `lockOnActivate`; o hold
     manual nunca tranca o dono). **Sem** `setActiveForLockScreen` de propósito: os controles de mídia na
     lockscreen dariam um botão de pausa ao ladrão. A sirene segue tocando atrás da lockscreen; o dono
     desbloqueia e desativa com o PIN do WardYou no overlay.
   - Ao armar o Modo Guarda sem o serviço de acessibilidade ativo, um Alert oferece ativar
     (`antifurto.lockPrompt*`, i18n ×4) — arma mesmo sem, só sem a trava.
   - Limites honestos: ladrão ainda pode desligar o aparelho ou abaixar o volume físico; sirene em
     background pode ser suspensa pelo OS após ~3min (limitação documentada do expo-audio sem lockscreen
     controls) — o SOS já saiu nesse ponto.

## ✅ Bugs de device (6ª rodada, 2026-07-15) — foto branca no pin + tracking morrendo ao fechar o app
Reportados pelo fundador em aparelho real (viagem "Dubai" com 2 membros). **Requer APK novo** (adicionou
`expo-battery` + `expo-intent-launcher` + permissão no manifest), mas o build fica pra depois — há mais
bugs a corrigir nesta rodada antes de gerar.
1. **Foto do perfil em BRANCO no pin do mapa** (chips embaixo mostravam a foto; o pin não). Causa raiz
   encontrada no código nativo do react-native-maps 1.27.2 (Fabric/New Architecture): o marker só
   re-rasteriza a view filha quando uma *prop do Marker* muda (contador nativo `updated`); o load
   assíncrono da foto (Fresco) nunca bumpa esse contador, então o bitmap fica congelado no círculo
   branco capturado antes do decode — e o toggle de `tracksViewChanges` não força recaptura (o tracker
   nativo se auto-desarma com `updated == 0` sem avisar o JS; re-armar true→true nem gera chamada
   nativa). **Fix (`AvatarMarker.native.tsx`)**: comando imperativo `Marker.redraw()` (recaptura
   incondicional do bitmap) disparado em 0/250/900ms após `onLoad` da foto e após qualquer mudança
   visível (coordenada, ring), + `fadeDuration={0}` na `Image` do pin (`MapAvatarMarker.tsx`) pra não
   congelar a foto no meio do fade de 300ms do Android. Iniciais continuam como fallback.
2. **Tatiane parava de enviar localização ao fechar o app** (com "Permitir o tempo todo" concedido).
   Três correções em camadas:
   - **Kill-switch real no cold start** (`useTripLocationBroadcast.ts`): com a query de viagens ainda
     pendente, `trips` era `[]` e o efeito chamava `stopTripLocationTracking()` — matando o foreground
     service legítimo da sessão anterior a CADA abertura do app; se a query falhasse (rede) ou o app
     fosse fechado antes dela resolver, o tracking morria de vez. Agora o efeito só age quando
     `tripsQuery.isSuccess` (estado *conhecido*).
   - **`Accuracy.Balanced` → `Accuracy.High`** (`tripLocationTracking.native.ts`): fixes "balanced" são
     throttled/pulados sob Doze em vários OEMs com a tela desligada; prioridade alta mantém o pipeline
     de GPS ativo pro foreground service (custo de bateria limitado à duração da viagem).
   - **Isenção de otimização de bateria**: OEMs agressivos (Xiaomi/MIUI etc.) matam o foreground service
     de apps otimizados ao deslizar o app pra fora dos recentes. Ao iniciar tracking, o app agora checa
     `Battery.isBatteryOptimizationEnabledAsync()` e mostra (1x por install) o diálogo do sistema
     `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` via `expo-intent-launcher`. Permissão adicionada em
     `app.config.ts` (`android.permissions`) e no `AndroidManifest.xml` já gerado.
   - **Ressalva que continua**: em MIUI, "Início automático" (autostart) é um toggle separado que não dá
     pra pedir via API — se o aparelho da Tatiane for Xiaomi, ativar manualmente em
     Configurações → Apps → WardYou → Início automático.

## ✅ Correções de UI pró-Play-Store (5ª rodada, 2026-07-10) — 4 bugs de device, todos verificados
Reportados pelo fundador testando no celular; todos corrigidos **na raiz do componente compartilhado**
(não remendo por tela) e confirmados no emulador em pt:
1. **Splash com tema de cor errado** → `app.config.ts` splash `backgroundColor` `#0B1F33` (navy) →
   `#F4F7F8` (token `background`), pra fluir sem "salto" pra primeira tela. Requereu `expo prebuild`
   (regenera `colors.xml` `splashscreen_background`). Launcher icon segue navy de propósito.
2. **Botão "Entrar com código" (trajetos) estourando** → causa: botão de altura fixa (`h-12`) com texto
   longo quebrando em 2 linhas e vazando. Fix: (a) `Button` agora `numberOfLines={1}` (previne a classe
   inteira do bug); (b) os dois botões de trajeto empilhados full-width em vez de lado-a-lado (robusto
   pra pt/es/fr — labels longos sempre cabem). `app/(tabs)/trips.tsx`.
3. **Botão Cancelar do bottom-sheet cortado (Acompanhamento rápido e outros)** → causa: modais usavam
   `pb-8` fixo sem safe-area, a barra de gestos cobria o último botão. Fix: `useSafeAreaInsets().bottom`
   no padding inferior de **todos** os bottom-sheets: `CreateTripModal`, `InputModal`, `RoleSelectModal`,
   `Select`. Também trocado `bg-black/40` → token `bg-overlay` nesses + `ChildHome` (consistência).
4. **Botão SOS precisava clicar mais abaixo + tamanho diferente** → causa: `-mt-6` levantava o círculo,
   mas no Android a área tocável não sobe junto (o próprio comentário admitia). Fix: SOS virou um item
   normal da barra (`BottomNav.tsx`) — mesmo tamanho de ícone/toque dos outros, só tint vermelho pra se
   destacar. Área de toque = área visível, resolvido de vez.

**Checklist de prontidão pra Play Store** criado em `docs/ARQUITETURA-AGENTES.md §8` (safe-areas, área de
toque = visível, texto em botão de altura fixa, tokens de cor, transições de tema, estados de erro) — a
lição de por que esses passaram: QA anterior testava *fluxos*, não *pixel-perfeição em device*.

## QA no emulador Android (2026-07-10, 1ª rodada real via adb)
Login → onboarding (papel tutor) → Home → Settings → Consent center → Notifications → Privacy & data →
Family (criar família) → Trips → Parental control, tudo dirigido via `adb shell input tap/text` +
`adb exec-out screencap`, conta de teste `qa-tutor@test.local` (limpa ao final via `delete-users.mjs`).
- **✅ Confirmado funcionando**: login (a API está saudável; a latência do emulador é alta, ~500ms de RTT
  — dar uns bons 10-15s antes de concluir "travou"), fix do card de perfil (navega), fix do card Premium
  ("Coming soon"), toggle de consentimento (Share location → muda estado real no backend e reflete na
  Home), registro de push token (Notifications on = ✅ após conceder), export de dados (abre o Share sheet
  nativo com o JSON real), criar família (fluxo completo, Home reflete "1 membro compartilhando" depois).
- **🐛 Bug real encontrado e CORRIGIDO**: `profile.tsx` usa `t(\`profile.roles.${appProfile}\`)`, mas os 4
  locales só tinham `child/elder/guardian/member` — faltavam `onboarding` e `pending` (2 estados legítimos
  e testados de `deriveAppProfile`, ver `apps/api/src/services/profileService.ts`). Qualquer conta nova
  (ou com convite pendente) via a chave crua `profile.roles.onboarding` no próprio perfil. Corrigido nos
  4 idiomas.
- **Nota de processo pro `qa-device`**: cuidado ao converter coordenada de screenshot pra `adb tap` — a
  imagem exibida vem em 900×2000 mas o device é 1080×2400 (fator **1.2**); esquecer de multiplicar faz o
  toque cair no elemento errado (aconteceu 3x nesta rodada — pareceu "botão não responde" quando na
  verdade era erro de coordenada).
- **Ainda não coberto** (nesta 1ª parte): SOS de verdade (só a tela, não o hold-to-trigger), Google
  Sign-In nativo. **Cobertos na 3ª/4ª parte abaixo**: child real, SOS hold real, modo viajante.

## 🔴 SOS — hold-to-trigger e "Send location" (3ª rodada de QA, 2026-07-10)
Testei o botão físico "HOLD FOR SOS" de verdade — não um tap, um **hold simulado via
`adb shell input swipe X Y X Y <duração>`** (mesmo ponto, sem deslocamento) já que o componente
(`HoldButton.tsx`) exige 1500ms de pressão contínua via Reanimated. Descobertas:
- **✅ O hold funciona corretamente** (confirmei via bounds exatos do `uiautomator dump` — sem erro de
  coordenada) e o endpoint `POST /api/v1/sos` funciona perfeitamente.
- **✅ Sem "Send location": 100% confiável.** Segurar o botão sempre criou o evento, mostrou "SOS active"
  + "Emergency alert sent to your family" + botão "Cancel SOS" funcionando.
- **🔴 Com "Send location" ligado: falha de forma reproduzível** (~15-20s depois, "Couldn't send the
  alert. Please try again."). Isolei a causa: `fireSos()` chama `getCurrentPosition()` antes de disparar
  o SOS, e essa chamada trava/falha. **Não é falta de permissão** — confirmei via
  `dumpsys package com.wityu.app` que `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION` e
  `ACCESS_BACKGROUND_LOCATION` estão `granted=true`. Mesmo configurando um GPS falso no emulador
  (`adb emu geo fix`), a captura continuou falhando — **pode ser limitação de GPS simulado do emulador
  (precisa validar em aparelho real)**, mas se reproduzir em device real, é um bug sério: o SOS com
  localização (o caso de uso mais importante) fica bloqueado esperando um GPS fix que talvez nunca chegue,
  ao invés de ter um timeout curto e degradar com gracia (mandar sem localização em vez de falhar tudo).
  **Recomendação** (`native-enforcement`/`backend-api`, não aplicada): usar `maximumAge`+timeout curto em
  `getCurrentPositionAsync`, e se falhar, mandar o SOS mesmo assim sem coordenadas (nunca bloquear o
  alerta de emergência por causa do GPS).

## ✅ Modo viajante — rastreamento em background (CORRIGIDO 2026-07-11)
**Causa raiz confirmada em aparelho real (fundador + 2º viajante):** funcionava com o app aberto, mas ao
**fechar o app** o viajante aparecia **offline** para os demais — mesmo com o Android autorizado a
"Permitir sempre". O culpado é exatamente o suspeito da QA abaixo: `distanceInterval: 20` em
`startLocationUpdatesAsync`. Isso é um **filtro de deslocamento**, não um heartbeat — um aparelho parado
(no bolso, app fechado) não gera **nenhum** fix, então a janela de frescor do servidor expira e os
companheiros veem "offline" embora o serviço esteja vivo e o compartilhamento autorizado.
**Correções (`tripLocationTracking.native.ts` + `routes/trips.ts`):**
- `distanceInterval: 0` + `timeInterval: 45_000` + `deferredUpdatesInterval: 0` → heartbeat por **tempo**
  (entrega imediata, sem batching em background), mantendo o viajante online mesmo parado.
- `ONLINE_WINDOW_MS` 5min → **10min** no servidor, pra tolerar o throttling agressivo de OEMs (MIUI/EMUI)
  no background. O "Visto às HH:MM" continua sempre visível, então staleness real fica evidente.
- **Ainda depende do usuário em OEMs agressivos (Xiaomi/MIUI):** se o SO **matar** o foreground service ao
  remover dos recentes, nenhum ajuste de código revive o processo — precisa de **autostart + desativar
  otimização de bateria** pro WardYou no aparelho. (Candidato a follow-up: nudge in-app / exceção de bateria.)

### ✅ Foto do perfil no mapa (mesma rodada, 2026-07-11)
O pin do mapa já mostrava a foto; faltava consistência e uma forma de **definir** a foto. Agora:
- **Foto exibida em todo lugar** do modo trajeto: pin (já ok), **chips do mapa** e **lista de membros**
  do detalhe da viagem (antes só iniciais). Cai pra iniciais quando não há foto.
- **Definir foto no perfil**: `app/profile.tsx` avatar clicável (badge de câmera) → `expo-image-picker`
  + `expo-image-manipulator` reduz pra 256px JPEG e envia como **data URI** (sem blob storage) via novo
  `PUT /api/v1/profile/me/avatar` (`profileService.updateMyAvatar`, cap ~400KB). Foto do Google continua
  entrando automática no primeiro login (`findOrCreateExternalUser`), sem sobrescrever foto manual.
- **Requer APK novo**: adicionou módulos nativos (`expo-image-picker/manipulator`) + plugin → `expo
  prebuild` + gradle. A mudança de background location e o endpoint de avatar também exigem redeploy da API.

### (histórico) 4ª rodada de QA, 2026-07-10
Pergunta do fundador: "com o WardYou fechado, ainda envia localização?" Testei via "Quick tracking" (Trips):
iniciei o rastreamento, **confirmei a notificação real do foreground service** ("WardYou — Shared trip
active — Sharing your location with the trip group") na bandeja, pressionei **Home** (não force-stop) e
aguardei ~100s monitorando `GET /api/v1/travels/:id/map`.
- **✅ A infraestrutura de background funciona**: o log confirma
  `TaskService: Registered task 'wityu-trip-location-broadcast'` e o serviço em primeiro plano
  sobrevive ao backgrounding (notificação persistente confirmada).
- **🔴 Mas a localização nunca chegou.** O log mostra a tarefa disparando **uma única vez**, exatamente no
  momento em que a viagem começou — e nunca mais, mesmo simulando "movimento" (múltiplos
  `adb emu geo fix` com coordenadas ligeiramente diferentes a cada ~20s). `latitude`/`longitude`
  continuaram `null` na API o tempo todo.
- **Mesma ressalva do SOS**: pode ser o emulador não gerando atualizações periódicas de GPS simulado
  (comum — `geo fix` às vezes só entrega UM fix por chamada, diferente de um GPS real que amostra
  continuamente). **Precisa validação em aparelho real andando de verdade** para confirmar se é limitação
  do emulador ou um bug real do `expo-location`/`startLocationUpdatesAsync` (`timeInterval: 30_000`,
  `distanceInterval: 20` em `tripLocationTracking.native.ts`) parando de reportar após o primeiro tick.
- **Como o fundador valida em device real**: iniciar "Quick tracking", fechar o app (Home, não
  "remover dos recentes" — teste esse caso também separadamente, já que `onTaskRemoved` pode se comportar
  diferente), andar/dirigir por alguns minutos, e checar no mapa da viagem (por outro membro, ou o próprio
  "Trip map") se a posição atualiza ao longo do tempo.

## 🔴 Achado crítico (2ª parte da rodada de QA) — candidato a causa raiz do bug #1
Criei conta guardian + child de verdade via API (família, convite, aprovação com `role=child` — confirmado
`appProfile: "child"` no servidor), logei como a criança no emulador: **`ChildHome` renderiza certo**
("Screen time today", "Earn more time", nav de 4 abas), e o card **"Turn on full protection" não faz
nada** ao tocar — sem crash, sem log, `topResumedActivity` confirmado via `dumpsys` continua
`com.wityu.app/.MainActivity` (a tela de Accessibility do Android nunca abre). Isolei que:
- O toque acerta o botão exatamente (bounds via `uiautomator dump`: `[46,349][1034,568]`, centro
  `(540,458)` — bati nesse ponto).
- O app **não travou** (naveguei pra outra aba depois, funcionou normal).
- O mesmíssimo intent (`android.settings.ACCESSIBILITY_SETTINGS`) **abre perfeitamente** via
  `adb shell am start` direto (bypassa o app).
- **Hipótese forte**: Android 13+ tem a proteção **"Restricted settings"**, que bloqueia silenciosamente
  o atalho direto pra tela de Accessibility/Notification Listener quando o app foi **instalado via
  sideload** (exatamente como o app é instalado hoje — `adb install` / APK baixado do Blob, não Play
  Store). Não achei log confirmando 100% (pode ser silencioso por design), mas o padrão de sintoma bate
  exatamente com esse mecanismo documentado do Android.
- **Se confirmado, isso explica o bug #1 inteiro**: a lógica de bloqueio (`AppBlockAccessibilityService`)
  pode estar 100% correta, mas **ninguém nunca consegue ativar a permissão de Accessibility pelo botão do
  app** — o usuário precisaria descobrir sozinho o caminho manual (Ajustes → Apps → WardYou → menu de 3
  pontos → "Permitir configurações restritas" → só then Ajustes → Acessibilidade). Isso é péssima UX e
  provavelmente a razão de "a proteção não funciona" nunca ter sido validada com sucesso em campo.
- **Verificação que só o fundador pode fazer no aparelho real**: abrir Ajustes Android → Apps → WardYou →
  procurar um aviso "Configurações restritas" ou o menu de 3 pontos com "Permitir configurações
  restritas". Se existir, confirma a hipótese.
- **Correção recomendada** (`native-enforcement`, não aplicada ainda — precisa decisão/teste): (1)
  envolver `openAccessibilitySettings`/`openUsageAccessSettings` em try/catch no Kotlin + logar a falha;
  (2) se a tela não abrir, mostrar um modal com o passo a passo manual (Ajustes → Apps → WardYou → permitir
  configurações restritas → Acessibilidade) em vez de falhar em silêncio; (3) considerar publicar na Play
  Store (mesmo em teste fechado) pra remover a flag de "sideload" e destravar o atalho direto — allowlist
  de sideload não é flexível o bastante pra um app de segurança familiar.

Reconstrução do **WardYou** (segurança/proteção familiar) em **React Native + Expo**, descartando o cliente
MAUI e **mantendo o Postgres de produção no Azure** (schema introspectado, a API **não roda migrations**).
Monorepo npm workspaces: `apps/mobile` (Expo SDK 56) + `apps/api` (Node/Fastify/Prisma — "Caminho B").
API em produção: **`https://wityu-api-96164.azurewebsites.net`**. Gate automatizado: `tsc` + `node --test`
(CI em `.github/workflows/ci.yml`). Detalhes de arquitetura no `CLAUDE.md`; domínio auditado no `SCAN_MAUI.md`.

O que está **pronto e validado** (não mexer sem motivo): auth (PBKDF2 compatível com .NET), família/convites/
aprovação, consentimentos + gating do mapa, localização/mapa, zonas, **controle parental** (policy/apps/
schedules/uso/sites/pausa/tarefas), **elder** (medicação + check-in diário), devices, auditoria/privacidade,
realtime (Socket.IO), trajetos + mapa ao vivo, onboarding por perfil (tutor/criança/idoso/viajante) +
pending-approval, antifurto Fase 1, **push FCM** e **AccessibilityService** (código; ver ressalvas abaixo).

---

## Modo criança — modelo FIREWALL / default-deny (completo; só falta validar em device)

**Modelo (2026-07-10, estilo Kids360):** tudo **bloqueado por padrão**; o responsável **libera** só os apps
que quiser, com **tempo por app** opcional. `computeEnforcementState({firewall:true})` → `blockAll=true` de
base + whitelist = apps liberados (`isWhitelisted`) que ainda não estouraram o `dailyLimitMinutes` (usa
`usageByPackage` real). O `AccessibilityService` chuta pra Home qualquer app fora da whitelist. **Ícones NÃO
somem** (impossível pra app não-launcher/não-device-owner) — mas o app abre e volta pra Home no ato = inutilizável.
- **Native seguro (crítico):** o service SEMPRE permite launcher + dialer + Settings + systemui + WardYou
  (`essentialAllow()` resolve via PackageManager) — senão o "mandar pra Home" faria loop infinito e travaria o telefone.
  **Fix 2026-07-10 (2ª rodada):** o Settings nunca era de fato resolvido/adicionado (só o comentário prometia) —
  em modo firewall, abrir Configurações no aparelho da criança seria chutado pra Home, impedindo corrigir
  permissões depois de ativar a proteção. Corrigido via `Intent(Settings.ACTION_SETTINGS)`, mesmo padrão
  robusto (a fabricante) já usado pro launcher/dialer.
- **Lista de apps exata:** o device da criança reporta os apps instalados (`getInstalledAppsJson` via
  `queryIntentActivities LAUNCHER`, precisa `QUERY_ALL_PACKAGES`) → `POST /parental/my-apps` faz upsert de
  `app_rules` (cria os que faltam como NÃO-liberados, sem clobbering do que o pai já configurou). Roda 1x ao abrir o ChildHome.
- **Tela do tutor** (`app/parental/[childUserId]/apps.tsx`): agora é **allowlist** — grupos "Liberados"/"Bloqueados",
  toggle = permitir, tocar num liberado define o tempo/dia. `AppRuleInput` ganhou `isWhitelisted`+`dailyLimitMinutes`.

**Já verificado antes (segue valendo):** ✅ criança online (heartbeat), ✅ política nasce enabled, ✅ localização
auto-liberada ao aprovar, ✅ UsageStats reporta uso real (limite diário global também enforça). Testes: 16/16.

**Só falta (device-only, VOCÊ valida):** ⬜ o **kick-out real** num aparelho (firewall bloqueando tudo menos o
liberado, essentials continuando usáveis, sem loop) — lógica compila + manifest ok, mas nunca bloqueou de fato
aqui; ⬜ `getInstalledApps`/`UsageStats` lendo certo (precisam das permissões concedidas); ⬜ sensibilidade do
antifurto; ⬜ dependentes aprovados ANTES de 2026-07-10 → reaprovar pro auto-consent de localização.

Arquivos: `apps/mobile/modules/app-block/` (nativo: Accessibility + UsageStats + InstalledApps + launcher-safe),
`apps/mobile/src/features/parental/{enforcement,enforcementLogic}.ts`, `.../home/ChildHome.tsx`,
`app/parental/[childUserId]/apps.tsx`, `apps/api/src/services/parentalService.ts` (`reportInstalledApps`).

## Leitura de interface Kids360 → WardYou (2026-07-10, 3ª rodada)
- **Artefato**: comparação visual de 9 padrões (onboarding emocional, priming de permissão, mapa em
  cartões flutuantes, disciplina de cor semântica, tarefas gamificadas, modais bottom-sheet, seletor
  tátil de horário, selo de autoridade honesto, upsell espalhado) com evidência real das 32 telas do
  Kids360 em `kids360/` + oportunidade concreta pro WardYou, dono e prioridade cada um. Link só nesta
  sessão (artifact privado) — regenerar via mesmo prompt se precisar do link de novo.
- **✅ CORRIGIDO — cor de marca não batia com a logo real.** `tokens.js` usava um teal (`brand.500 =
  #0D5C63`) só, enquanto a logo/ícone reais (`Image/wardyou-logo.png`, `WardYou-icon.png`, e o próprio
  `assets/android-icon-foreground.png` já shipado) são azul. Amostrado por pixel do ícone real:
  `#1875BE` (azul principal) + `#77CCDE` (azul claro secundário) — não chutado. Nova escala `brand`
  em `tokens.js` construída sobre esses 2 valores reais; `Button.tsx` (ghost variant) e o
  `expo-notifications` color em `app.config.ts` também trocados; `expo prebuild` rerodado (regenera
  `android/.../colors.xml` com `notification_icon_color` novo — o pin de CMake 3.30.5 sobrevive, como
  esperado). O SVG do logo (`src/assets/brand-logos.ts`, já usado em `Logo` nas telas de auth/onboarding)
  **já estava com as cores certas** — o descompasso era só na paleta de UI (botões/navegação/estado ativo),
  não no logo em si.

## Time de agentes & estratégia (2026-07-10, 2 rodadas)
- **[docs/ARQUITETURA-AGENTES.md](docs/ARQUITETURA-AGENTES.md)**: doc mestre com missão "estado da arte",
  análise competitiva **pesquisada de verdade** (Kids360, Qustodio, Bark, Family Link, Life360), o time de
  8 agentes especialistas (`.claude/agents/`), o triage dos bugs de campo → dono, e o roadmap priorizado.
- **Bug #2 (criar tarefa não notificava a criança) — CORRIGIDO e deployado em prod.** `createTask` agora
  emite realtime `TaskCreated` + push "Nova tarefa 🎯"; cliente invalida `my-tasks` ao vivo + toque na
  notificação abre `/tasks`.
- **Bug #3 (push de aprovação não chega ao pai) — caminho de código verificado ÍNTEGRO** ponta a ponta.
  Causa provável = runtime: em `pushService.ts:24` (mobile), permissão de notificação não `granted` →
  token vira null silencioso, sem push e sem aviso na UI (Android 13+ exige `POST_NOTIFICATIONS` runtime).
  Verificar no banco se `devices` do pai tem `PushToken` não-nulo.
- **Bug #1 (proteção do modo criança) — 1 fix real aplicado** (Settings essentials, ver acima) + 1 gap de
  design documentado (não corrigido, decisão de produto): em modo firewall, os block-schedules por
  categoria (Jogos/Social/Vídeo) não afetam apps já na whitelist — a whitelist ignora o agendamento.
  Ainda falta validar o kick-out real em aparelho.
- **Bug #4 (errinhos de front) — auditoria completa rodada, 10 achados priorizados, os de severidade alta
  corrigidos:** card de perfil em Settings sem `onPress` (agora navega pra `/profile`); card "Premium" sem
  `onPress` (agora mostra alerta "Em breve" com as chaves i18n que já existiam prontas); chave `common.back`
  usada mas inexistente nos locales (adicionada nos 4 idiomas); export de dados no **web** só fazia
  `console.log` em vez de entregar o arquivo (agora baixa um `.json` de verdade via Blob); `accessibilityLabel`
  ausente em ~10 botões de ação destrutiva (excluir/aprovar/rejeitar/adicionar) em `parental/`, `family.tsx`,
  `elder/[elderUserId].tsx`, `zones/index.tsx`.
  **Achado sistêmico NÃO corrigido (precisa de decisão de design, não é fix pontual):** nenhuma tela trata
  `isError` do TanStack Query — quando uma query falha após as 2 tentativas, o `ActivityIndicator` **gira
  para sempre** sem mensagem de erro nem retry, em praticamente todas as telas com dado remoto. É o
  próximo item de maior prioridade do `mobile-ui`.
  Achados de baixa severidade (documentados, não corrigidos: token `overlay` do design system nunca usado,
  `color="#FFFFFF"` hardcoded em ~9 lugares em vez do token semântico, placeholders não traduzidos,
  flash de lista vazia antes do carregamento) — ver histórico do agente para a lista completa.

## ⬜ Outras pendências de produto
- **Pagamentos/assinaturas** (card "Premium" é placeholder) — escolher Stripe/RevenueCat + contas de loja. Decisão sua.
- **Legal/LGPD** — `docs/PRIVACY.md`/`TERMS.md` são rascunhos, precisam de revisão jurídica.
- **Antifurto Fase 2** (nativo) — Device Admin `lockNow()` + foreground service p/ monitorar em background. Não iniciado.
- **Deep links** — falta hospedar `apple-app-site-association` + `assetlinks.json` em `app.wityu.com`.
- **`family_elder_settings`** — toggles nunca expostos na UI (não gatilham nada ainda; evitar UI morta).
- **Desbloqueio sem internet — FEITO em 2026-12-22 como código de uso único** (pedido do fundador em
  2026-12-21; Bluetooth ficou só como ideia, o código cobre o caso e funciona até por ligação). Ver a seção
  de 2026-12-22 no topo.
- **Manutenção do banco** — trajetos vencidos + extra-time já fecham lazy-on-read; `remote_commands` (que o
  worker .NET expirava) **não é usado no stack Node** → não há o que manter. Item efetivamente fechado.

## ⚠️ Segurança / infra
- **Firewall `AllowAzureServices` (0.0.0.0)** no Postgres `mvp-sf-pg-96164`: os 19 IPs de saída do App Service
  já estão liberados (`webapp-outbound-1..19`), mas a remoção da regra ampla + da `claude-introspect` **o usuário
  optou por manter por enquanto** (2026-07-09). Pra endurecer: remover as duas quando quiser.
- **Dev local fala direto com o banco de PRODUÇÃO** (`apps/api/.env`) — cuidado com escritas; ideal um staging.
- **Google OAuth** funciona mas em modo **Testing** (só *test users*) — publicar o consent screen pra liberar geral.
  Google sign-in **nativo** (client ids iOS/Android) e Facebook seguem não feitos.
- **Maps key web/iOS** ainda na chave legada (Android resolvido); rotacionar a legada.
- **`npm audit`**: sobra vulnerabilidade **moderada** só de ferramenta de build (`uuid`/`@expo/config-plugins`) —
  risco aceito (`audit fix --force` rebaixaria o Expo). O CVE crítico do `fast-jwt` já foi corrigido.

---

## Runbooks

### Deploy da API (autorização durável pra redeployar após mudança de backend)
```bash
# da raiz do repo. az.cmd: C:\Program Files\Microsoft SDKs\Azure\CLI2\wbin\az.cmd (mudou de "(x86)" p/ Program Files em 2026-07; fora do PATH do Git Bash)
az acr build --no-logs -r wityuacr96164 -t wityu-api:latest -f apps/api/Dockerfile . \
  && az webapp restart -n wityu-api-96164 -g mvp-sf   # re-puxa :latest; swap ~45-60s
```
- ✅ **USE `--no-logs`** (confirmado 2026-07-12): sem ele o `az acr build` **crasha ao streamar o log**
  (`UnicodeEncodeError` do `✔` do `tsc` no console cp1252/cp850 do Windows) e **sai com exit 1 mesmo tendo
  publicado a imagem** — o que quebra qualquer `&& restart` e mascara o resultado real. `PYTHONIOENCODING=utf-8`
  **não resolve** (o env não chega no python do `az.cmd`). Com `--no-logs` o comando espera o build, pula o
  stream e retorna o **exit status real** — então `&& az webapp restart` só roda se o build realmente terminou.
- ⚠️ Se por algum motivo streamar sem `--no-logs`: `az acr task list-runs --top 1` pode mostrar "Succeeded" do
  run ANTERIOR se o novo não terminou — **esperar a conclusão** antes de reiniciar, senão serve imagem VELHA.
  `health:200` não garante swap concluído.
- ⚠️ comandos `az` com path com espaços quebram no Git Bash às vezes → usar **PowerShell** (`& "…\az.cmd" …`).
  App settings com valor contendo `()`/`;` (ex.: Key Vault reference) → passar via `--settings @arquivo.json`.

### APK Android (local, sem EAS)
```bash
cd apps/mobile && npx expo prebuild --platform android --no-install   # SÓ se mudou algo nativo (novo pacote nativo)
cd android && ./gradlew.bat :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --no-daemon
# → app/build/outputs/apk/release/app-release.apk (~55MB, arm64, debug keystore)
```
- Rebuild **só-JS** (sem pacote nativo novo) dispensa o prebuild — só `assembleRelease`.
- ⚠️ **Mas `android/` e gerado e gitignored**: qualquer coisa de `app.config.ts` que vira recurso nativo
  (`name` → `strings.xml` `app_name`, scheme/host do manifest, icones) **so muda com `prebuild`**. Pego em
  2026-08-29: rebuild so-JS pos-rename saiu com `application-label:'Wityu'` no launcher. Conferir sempre com
  `aapt dump badging app-release.apk | grep application-label` antes de distribuir.
- **Fix Windows MAX_PATH (obrigatório, New Arch)**: `LongPathsEnabled=1` no registro (admin) **+** CMake `3.30.5`
  pinado em `apps/mobile/android/app/build.gradle`. Após prebuild, apagar `android/app/.cxx`. O pin sobrevive ao prebuild.
- **Distribuição**: Blob `mvpsfapk80840`/container `apk` (`allowBlobPublicAccess=false` → gerar SAS read-only de 7 dias).
  Convenção: `wityu-<YYYYMMDD>-<label>.apk` + sobrescrever `wityu-latest.apk`. Upload via `--account-key`.
- Toolchain portátil em `C:\Android` (JDK17, SDK 35, NDK 27, CMake 3.30.5); `JAVA_HOME=C:\Android\jdk17`, `ANDROID_HOME=C:\Android`.

### Push FCM — LIGADO e verificado em prod (2026-07-10)
- Servidor: `apps/api/src/lib/fcm.ts` (FCM HTTP v1 via `google-auth-library`, lê `FCM_SERVICE_ACCOUNT_JSON`) +
  `services/pushService.ts`. Dispara em join/aprovação/SOS/extra-time/tarefas (junto do realtime).
- Cliente: token **FCM cru** (`getDevicePushTokenAsync`), `usePushRegistration` no AuthGate.
- Credencial: Web App tem managed identity (`3847a63f-…`) com role **Key Vault Secrets User** em `wityu-kv-mvpsf`;
  app setting `FCM_SERVICE_ACCOUNT_JSON=@Microsoft.KeyVault(...SecretName=Fcm--ServiceAccountJson)`.
- **Verificar sem device**: registrar um device com token FCM falso, disparar um push, checar no banco se o
  `PushToken` virou NULL (só limpa se o envio FCM rodou e o Google rejeitou o token).

### e2e / limpeza de dados de teste
- Contas de teste usam sufixo `@test.local`. Limpar sempre com `node --env-file=.env scripts/cleanup-e2e-users.mjs`
  (rodar de `apps/api`). Scripts de e2e: `apps/api/scripts/e2e-{trips,kids}.mjs`.

## Conexões
- `apps/mobile/.env`: `EXPO_PUBLIC_API_BASE_URL` → Azure; `USE_MOCKS=false`; Maps key (legada); Google OAuth client id.
- `apps/api/.env`: `DATABASE_URL` (Postgres prod `safefamily` @ `mvp-sf-pg-96164`); `JWT_*`; Google OAuth id+secret.
- `apps/mobile/google-services.json` (FCM, projeto `wityu-499413`); Google OAuth web client `321122338266-je530…`.

## Notas técnicas (não regredir)
- `react` e `react-dom` **exatamente a mesma versão** (senão o web quebra).
- Tailwind `darkMode: "class"` obrigatório (NativeWind web); `.npmrc` com `legacy-peer-deps=true`.
- Reanimated 4 usa `react-native-worklets/plugin` no babel.
- Não rodar `expo export` junto com o dev server. `tsx watch` local quebra (esbuild bloqueado) → usar `tsc` build + `node`.
- Mobile: `*.test.ts` excluídos do `tsconfig.json` (senão `tsc` pede `@types/node` e colide com globais RN/DOM).
