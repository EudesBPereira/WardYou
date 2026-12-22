# Patch local: expo-location@56.0.18

Um arquivo inteiro, `LocationModule.kt`, copiado sobre o de `node_modules/expo-location/android/...`
pelo mesmo script do expo-task-manager (`apps/mobile/scripts/patch-expo-task-manager.js`), com a
mesma trava de sha256 e as mesmas chamadas (postinstall, prebuild, ship.ps1, build-aab.ps1).
`expo-location` precisa estar em `expo.autolinking.android.buildFromSource` (apps/mobile/package.json).

## O defeito

`startLocationUpdatesAsync` com `foregroundService` recusava SEMPRE que o app estava em segundo
plano (`ForegroundServiceStartNotAllowedException`), mesmo quando a tarefa ja estava rodando e a
chamada so trocaria as opcoes do pedido de localizacao.

Consequencia medida no Xiaomi 22101320G (Android 14) em 2026-12-21: o GPS adaptativo do trajeto
(`src/services/location/tripPowerRules.ts`) decidia "parado -> sair do GPS", mas o `dumpsys location`
continuava mostrando `HIGH_ACCURACY` a cada 15 s. Com o app fechado a cadencia nunca mudava -- que e
justamente quando a bateria importa. A retomada por push (`resumeTripTrackingFromPush`) batia no
mesmo muro.

## A correcao

Se a tarefa ja esta registrada (`taskHasConsumerOfClass`), a chamada passa e vira
`TaskService.registerTask` -> `LocationTaskConsumer.setOptions`: refaz o pedido ao fused provider.
O `maybeStartForegroundService()` do upstream ja nao tenta subir servico em segundo plano, entao nada
de novo e iniciado ali. Tarefa NAO registrada continua recusada como antes.

Diff contra o original:
`git diff --no-index node_modules/expo-location/android/src/main/java/expo/modules/location/LocationModule.kt apps/mobile/patches/expo-location/LocationModule.kt`
(depois de `npm install` limpo, antes de aplicar).

## Segundo arquivo: `taskConsumers/LocationTaskConsumer.kt` (2026-12-22)

### O defeito

`maybeStartForegroundService()` desistia sempre que o app estava em segundo plano
("Foreground location task cannot be started while the app is in the background!"). Depois de
reiniciar o telefone, a retomada por push (`trip-resume`) acordava o app, o JS logava
"rastreamento de volta" e nenhum servico subia: medido no emulador Android 14, zero posicoes.
Sem o servico em primeiro plano o Android entrega localizacao em segundo plano poucas vezes por hora.

### A correcao

O Android 12+ libera subir servico em primeiro plano por alguns segundos depois de um push FCM de
**alta prioridade** (o `dataOnly` do servidor ja vai `priority: high`, `apps/api/src/lib/fcm.ts`), e a
viagem pede localizacao "sempre". Entao o consumer TENTA mesmo em segundo plano; se o sistema recusar
(`ForegroundServiceStartNotAllowedException`, sem push recente), captura e loga "RECUSADO" -- sem
derrubar o app. Quando sobe, loga "INICIADO". O log do JS deixou de afirmar o resultado.
