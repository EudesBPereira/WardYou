# Patch local: expo-task-manager@56.0.21

Dois arquivos `.java` inteiros, copiados sobre os de `node_modules/expo-task-manager/android/...` por
`apps/mobile/scripts/patch-expo-task-manager.js` (sem `patch-package`, sem dependencia nova).

- `TaskService.java`
- `TaskManagerInternalModule.java`

Todo trecho alterado esta entre comentarios `WARDYOU PATCH`. Para ver o diff contra o original:
`git diff --no-index node_modules/expo-task-manager/android/src/main/java/expo/modules/taskManager/TaskService.java apps/mobile/patches/expo-task-manager/TaskService.java`
(depois de `npm install` limpo, antes de aplicar).

## Quando e aplicado

- `postinstall` da raiz (modo `--soft`: avisa, nao quebra o `npm install`);
- `expo prebuild` (`plugins/withExpoTaskManagerPatch.js`, estrito);
- `ship.ps1` e `build-aab.ps1` antes do Gradle (estrito).
- Conferir: `node apps/mobile/scripts/patch-expo-task-manager.js --check`.

O script so sobrescreve um arquivo se ele for EXATAMENTE o original conhecido (sha256). Atualizou o
expo-task-manager? O script falha alto: reabra o patch contra a versao nova (refaca as edicoes
`WARDYOU PATCH` e atualize os hashes em `patch-expo-task-manager.js`), ou descarte o patch se o
upstream ja corrigiu.

## Defeito corrigido

Sintoma (Redmi, crianca): a tarefa `wardyou-presence-location-broadcast` so executava o JS no PRIMEIRO
job de cada processo. Os seguintes chegavam ao `TaskService` ("Handling intent/job") mas
`[wardyou-presence]: entrou` nunca aparecia.

Causa: `TaskService.invalidateAppRecord()` (agendado 2 s depois de cada lote terminar) chamava
`RNHeadlessAppLoader.invalidateApp()` e, se ele devolvesse `true`, apagava INCONDICIONALMENTE o
TaskManager de `sHeadlessTaskManagers`. Mas `invalidateApp` so destroi o ReactHost quando nao ha
Activity dona dele (`lifecycleState == BEFORE_CREATE`); o `true` significa "havia registro", nao
"destrui". Com o app aberto o ReactHost e o `TaskManagerInternalModule` continuam vivos, e o modulo
so se registra no `onCreate`, que nao roda de novo. Resultado: registro perdido para sempre, todo
evento seguinte cai na fila do repositorio, `loadApp` nao tem o que recarregar (o runtime ja existe;
`onReactContextInitialized` nao dispara) e o `eventId` fica em `sEvents` -- nenhum `notifyTaskFinished`
chega -- ate o processo morrer.

## O que o patch muda

1. `invalidateAppRecord` NAO apaga mais o registro; ele so sai no `onDestroy` do modulo
   (`unsetTaskManager`, com checagem de identidade: um modulo velho nao derruba o novo).
2. Rede de seguranca em `executeTask`: sem taskManager mas com `TaskManagerInternalModule` vivo no
   processo, readota-o e entrega tambem a fila antiga.
3. Eventos "em andamento" ha mais de 2 min sao descartados (antes, um evento preso impedia para sempre
   o proximo de iniciar a tarefa headless que mantem os timers do JS vivos).
4. `sEvents` protegido por lock (job, receiver e thread do JS o tocam).
5. Logs de RESULTADO na tag `wardyou-presence` (`taskmgr: ...`), que casam com o log JS pelo `eventId`.
