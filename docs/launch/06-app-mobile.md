# 06 - App mobile (camada JS/TS) - QA de pre-lancamento

Data: 2026-12-06. Escopo: `apps/mobile/app` e `apps/mobile/src` (nao toquei em `modules/` nem `android/`).
Legenda: **[V]** verificado (rodei ou li o codigo) - **[I]** inferido, nao executado em aparelho.

## 1. Resultado das verificacoes

| Verificacao | Resultado |
|---|---|
| `npm run typecheck` (apps/mobile) | **limpo** antes e depois das correcoes [V] |
| `npm test` (apps/mobile) | **80/80 passam**, 0 falhas [V] (ha um aviso `MODULE_TYPELESS_PACKAGE_JSON`, inofensivo) |
| i18n: paridade de chaves pt/en/es/fr | **715 chaves em cada um, 0 faltando, 0 sobrando** [V] (agora 717, apos 2 chaves novas) |
| i18n: placeholders `{{x}}` divergentes | nenhum [V] |
| i18n: chave usada em `t("...")` literal e ausente no pt | nenhuma [V]. 58 usos dinamicos (`roles.${x}`, `protection.issue.${id}.title`...) nao checaveis estaticamente [I] |
| Ocorrencias de "Wityu" em `apps/mobile` (exceto node_modules/android) | **nenhuma** [V] |
| `console.*` com dados pessoais | nenhum no codigo do app [V] |

Observacoes de i18n: 14 valores do `es.json` sao identicos ao pt (todos cognatos legitimos: "Administrador", "Editar medicamento"...). As 12 chaves `protection.issue.*.oemHint` estao vazias nos 4 idiomas (intencional: dica opcional por fabricante) [V].

## 2. Achados

### BLOQUEADORES (para loja / lancamento)

**B1. Nao existe aceite de Termos de Uso / Politica de Privacidade em lugar nenhum do app.** [V]
`app/(auth)/register.tsx` cria conta sem checkbox, sem link, sem confirmacao de idade; nenhuma chave de locale menciona termos/politica; `settings.tsx` tambem nao tem link. Google Play e App Store exigem link da politica de privacidade dentro do app, e o produto trata localizacao continua e dados de menores (LGPD art. 14). So reportado. **[DECISAO DO FUNDADOR]**: texto/URL juridico e portao de idade.

**B2. "Excluir conta" e so um pedido que nao exclui nada.** [V]
`app/privacy.tsx` -> `POST /privacy/delete-account-request` -> `privacyService.requestAccountDeletion` apenas grava uma linha em `audit_logs` e devolve `{requested:true}`. Nao ha processo, fila nem prazo visivel. A tela diz "processada manualmente conforme a LGPD". Politica do Google Play exige caminho de exclusao dentro do app **e** URL web de exclusao, e que o pedido seja de fato atendido. Alem disso o botao so existe para adultos (`settings.tsx` esconde "Privacidade" para idoso; crianca nao tem). So reportado. **[DECISAO DO FUNDADOR]** (exclusao automatica x fluxo manual com SLA + pagina web).

**B3. Push continua chegando para a conta anterior depois do logout.** [V no codigo, [I] no efeito em aparelho]
`authApi.logout()` so chama `POST /auth/logout` (revoga o refresh token). Nao ha chamada que remova o `PushToken` do device (`wardyou_push_device_<userId>` fica no storage; `deviceService.updatePushToken` e o unico escritor e exige string nao vazia). O servidor so ignora tokens de devices `IsActive=false` ou rejeitados pelo FCM. Resultado provavel: troca de conta no mesmo aparelho -> a conta A (incluindo alertas de SOS da familia A) continua notificando o aparelho que agora e da conta B. Correcao mista, **nao feita**: no backend, `logout` deveria anular `PushToken` dos devices do usuario (ou aceitar `pushToken` nulo em `PUT /devices/push-token`) e deduplicar o mesmo token entre usuarios; no app, chamar isso antes de `clear()`. Encaminhar ao `backend-api`/`push-realtime`.

### ALTOS

**A1. Cache do React Query nao era limpo ao trocar de conta - CORRIGIDO.** [V]
Chaves de query sem `userId` (`["profile","me"]`, `["family",...]`), `staleTime` de 5 min no perfil, e nenhum `queryClient.clear()` em lugar algum. Logout + login de outra conta mostrava perfil/familia da anterior e o `AuthGate` roteava pelo `appProfile` errado (ex.: conta nova caindo como "guardian"/"child" da antiga). Correcao: `useSession.subscribe` em `app/_layout.tsx:~70` limpa o cache sempre que o `userId` muda (inclusive ao sair).

**A2. Build de release sem `EXPO_PUBLIC_API_BASE_URL` caia em MOCK silencioso - CORRIGIDO.** [V]
`src/lib/env.ts`: `useMocks = !hasApi || env.useMocks`. Num release gerado sem `.env` (o `.env` e gitignored e so existe nesta maquina; CI/outra maquina nao o tem), o login aceitava **qualquer** e-mail/senha (`mockAuth`) e a UI exibia dados falsos. Agora `useMocks` exige `__DEV__` (`typeof __DEV__` para os testes em Node). O `.env` atual aponta para o QA e `USE_MOCKS=false`, entao a build normal nao muda. Nota: o `.env` aponta para `wardyou-qa-api...` (QA); **nao ha producao** - antes do lancamento a URL de producao precisa ser definida no build. A URL legada `wityu-api-96164` nao aparece no codigo do app (so no `CLAUDE.md`/SUMMARY, desatualizados) [V].

**A3. Deep link `wardyou://antifurto-triggered` dispara SOS + trava de tela por qualquer app/pagina.** [V no codigo, [I] no efeito]
`app/antifurto-triggered.tsx` redireciona para `/sos?nativeTriggeredAt=...` sem nenhuma validacao de origem; `sos.tsx` entao abre o overlay com `lockOnActivate` e dispara `fireSos()` para toda a familia. Um link malicioso (pagina web, SMS, outro app) em um aparelho logado gera falso SOS e tela trancada. Mesmo vetor para `wardyou://blocked`. Nao corrigi (mexe no contrato com o nativo). Sugestao: o nativo grava um nonce/timestamp em prefs e o JS so aceita se `AppBlock` confirmar que a deteccao nativa realmente ocorreu nos ultimos N segundos. Encaminhar ao `native-enforcement`.

**A4. Entrar na familia por link de convite deixava o perfil desatualizado - CORRIGIDO.** [V]
`consumeFamilyInvite` invalidava so `["family"]`; `useJoinFamily` (fluxo manual) invalida tambem `["profile"]`. Como o perfil tem `staleTime` de 5 min, quem se cadastrava e entrava por convite continuava vendo o onboarding/appProfile antigo. Correcao em `src/features/family/useConsumePendingInvite.ts`. Pendente (MEDIO, abaixo): falha do convite ainda e silenciosa.

**A5. Botao "Continuar com Google" visivel, mas o login social esta BLOQUEADO/em modo Testing (SUMMARY).** [V no codigo, estado do OAuth por SUMMARY]
`GoogleSignInButton` e renderizado sempre em login e registro; `EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID` esta vazio. O fluxo e server-side (`/auth/external/google/start`), entao so funciona se o backend de QA tiver o client OAuth; fora de "test users", o Google recusa. Promessa possivelmente falsa na tela mais importante. **[DECISAO DO FUNDADOR]**: esconder ate publicar a tela de consentimento, ou validar antes.

### MEDIOS

**M1. Feedback de erro ausente em acoes criticas - CORRIGIDO** [V]: check-in do idoso e "tomei" (`ElderHome.tsx`), "Estou indo" e "Cancelar SOS" (`(tabs)/sos.tsx`), salvar/remover medicamento (`elder/[elderUserId].tsx`), revogar consentimentos e solicitar exclusao (`privacy.tsx`, que antes lancava promise rejeitada sem aviso). Todos agora mostram `common.genericError`. Detalhe: o idoso tocava em "check-in" e, se a rede falhava, nada acontecia e o cuidador ficava sem o sinal.

**M2. Spinners eternos / becos sem saida - CORRIGIDO onde a tela e de detalhe** [V]: `privacy.tsx` (sem retry), `trips/[tripId]/index.tsx`, `family/[memberId].tsx` (item inexistente/removido) e **`trips/[tripId]/map.tsx` (tela cheia sem botao de voltar)**. Agora mostram `common.loadError` (+ retry/voltar). **Nao corrigido**: `app/(tabs)/_layout.tsx` e o `AuthGate` esperam `useMyProfile` indefinidamente; se `/profile/me` falhar apos o login, a pessoa fica no spinner e so a faixa global "Tentar de novo" ajuda (sem opcao de sair). Sugerido: tela de erro com Retry + Sair. [I] no comportamento em campo.

**M3. Convite invalido/expirado falha em silencio** [V]: `consumeFamilyInvite` engole o erro ("nothing actionable"). A pessoa toca no link, cai na aba Familia sem nada. Falta um aviso (ex.: Alert com `common.genericError`/mensagem propria). Nao corrigi para nao inventar texto novo de produto; sao poucas linhas se o fundador quiser.

**M4. Horario de medicamento aceitava "99:99" - CORRIGIDO** [V]: o cliente validava `^\d{2}:\d{2}$` e a API so `z.string()`; um horario invalido nunca casa com o scheduler, ou seja, **lembrete que nunca toca**. Cliente agora valida `HH:mm` 00-23/00-59. A API continua sem validar (reportar ao `backend-api`).

**M5. Mensagens do servidor aparecem em portugues em todos os idiomas** [V]: `client.ts` repassa `data.message` do servidor e `auth.ts` tem "Falha na autenticacao com o Google." hardcoded; login/registro exibem `e.message`. Usuario em en/es/fr ve erro em pt, e "Request failed (500)" em ingles. Nao corrigi (exigiria mapa de codigos de erro do backend).

**M6. Card "WardYou Premium" em Configuracoes abre "Em breve"** [V] (`settings.tsx:96`). Promessa falsa visivel para todo adulto, em release. **[DECISAO DO FUNDADOR]**: esconder ate haver pagamento.

**M7. Notificacao do servico de viagem e do rastreio so em pt** [V]: `tripLocationTracking.native.ts:424` usa texto hardcoded em pt como fallback (comentario diz que i18next nao esta inicializado em contexto headless). O caminho normal (`useTripLocationBroadcast`) usa `t()`; so o reinicio headless fica em pt. BAIXO/MEDIO, nao alterado.

**M8. Concessao de consentimento de localizacao "em nome de" outro membro** [V] (`consents.tsx` `FamilyPermissions`, sem revogacao por la). Questao LGPD/produto: admin concede LocationSharing/BatteryStatus de um adulto/idoso. O comentario do codigo ja marca "decisao de produto em aberto". **[DECISAO DO FUNDADOR]** / `security-privacy`.

### BAIXOS

- **L1.** `app.config.ts` `version: "0.1.0"` e sem `android.versionCode` / `ios.buildNumber`; o `versionCode` vem do `android/app/build.gradle` gerado (`versionCode 1`). Cada upload na Play Console exige incremento; defina em `app.config.ts`. [V]
- **L2.** Textos de permissao iOS/Face ID misturados: `faceIDPermission` em pt, `photosPermission` e localizacao em ingles (`app.config.ts`). Nao traduzidos para os 4 idiomas (iOS usa `InfoPlist.strings`). [V]
- **L3.** `kitchen-sink` era acessivel em release por `wardyou://kitchen-sink` (texto em ingles hardcoded) - **CORRIGIDO** com redirect quando `!__DEV__`. O atalho em Configuracoes ja era `__DEV__` [V].
- **L4.** `DateRangePicker` tinha `accessibilityLabel` "Previous month"/"Next month" hardcoded - **CORRIGIDO** (chaves `common.previousMonth`/`nextMonth` nos 4 locales).
- **L5.** `settings.tsx` ainda importa `mockUser` como fallback de nome/e-mail; so aparece com sessao nula (transitorio). Inofensivo em release com A2 corrigido. [V]
- **L6.** `ConnectionBanner` mostra `"..."` literal durante retry (nao e texto traduzivel, aceitavel). [V]
- **L7.** Remover medicamento nao pede confirmacao (`elder/[elderUserId].tsx` `remove`). [V]
- **L8.** "WardYou" hardcoded em `<Text>` na home/ElderHome/ChildHome: e o nome da marca, aceitavel. [V]

### Verificado e OK
- Logout exige autenticacao do dono (`confirmSensitive`), revoga o refresh token e limpa o `SecureStore`; refresh compartilhado entre chamadas concorrentes, nao desloga em erro de rede [V].
- Telas de debug/diagnostico em release: nenhuma alem do kitchen-sink (agora guardado) [V]. `+not-found` redireciona para `/` (sem "Unmatched Route") [V].
- `family_elder_settings`: a tabela existe no schema, mas **nem API nem app a usam e nenhuma tela promete esses toggles** (nao ha promessa falsa, so recurso nao implementado) [V].
- Modo idoso (lido, **nunca executado**): `ElderHome` (SOS grande -> aba SOS com segurar, check-in, "tomei") e `elder/` (lista + medicacoes + check-in/historico/adesao) consistentes com os endpoints `/elder/*`. Idoso ve abas home/family/sos/settings; sem acesso a Privacidade/exclusao [I]. Datas usam `i18n.language` (corrigido em 2026-09-11) [V].
- SOS: disparo silencioso, posicao com 2,5s de vantagem sem segurar o alerta, cancelar fecha todos os abertos; recebido: card "Estou indo" com polling de 30s + realtime [V no codigo, [I] em aparelho].

## 3. Correcoes aplicadas (todas em `apps/mobile`, typecheck limpo e 80/80 testes apos)

| Arquivo | Mudanca |
|---|---|
| `src/lib/env.ts` | mocks so em `__DEV__` (A2) |
| `app/_layout.tsx` | `queryClient.clear()` na troca/saida de usuario (A1) |
| `src/features/family/useConsumePendingInvite.ts` | invalida `["profile"]` apos entrar por convite (A4) |
| `app/privacy.tsx` | try/catch com alerta em revogar/excluir; estado de erro + retry no resumo (M1, M2) |
| `src/features/home/ElderHome.tsx` | alerta de erro em check-in e "tomei" (M1) |
| `app/(tabs)/sos.tsx` | alerta de erro em cancelar SOS e "Estou indo" (M1) |
| `app/elder/[elderUserId].tsx` | alerta de erro ao salvar/remover; validacao de horario `HH:mm` 00-23 (M1, M4) |
| `app/trips/[tripId]/map.tsx` | estado de erro com botao Voltar (M2) |
| `app/trips/[tripId]/index.tsx`, `app/family/[memberId].tsx` | estado de erro em vez de spinner eterno (M2) |
| `app/kitchen-sink.tsx` | redirect em release (L3) |
| `src/components/ui/DateRangePicker.tsx` + `src/locales/{pt,en,es,fr}.json` | rotulos de acessibilidade i18n (L4); 2 chaves novas `common.previousMonth`, `common.nextMonth` |

Nao rodei build Android, adb nem git que altere a arvore. Nada foi commitado.

## 4. Pendencias para decisao / outros agentes
1. **[DECISAO]** Termos + Politica de Privacidade + portao de idade (B1); exclusao de conta real (B2); esconder Google (A5) e Premium (M6); consentimento em nome de terceiros (M8).
2. **backend-api / push-realtime:** limpar `PushToken` no logout e deduplicar token entre usuarios (B3); validar `times` HH:mm no `PUT /elder/:id/medications` (M4); codigos de erro estaveis para traduzir mensagens (M5).
3. **native-enforcement:** nonce para `antifurto-triggered`/`blocked` (A3).
4. **mobile (proxima rodada):** tela de erro com Retry/Sair quando `/profile/me` falha (M2); aviso quando convite falha (M3); `versionCode` em `app.config.ts` (L1); permissoes iOS traduzidas (L2).
