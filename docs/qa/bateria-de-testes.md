# Bateria de testes pré-lojas — WardYou

Rodada iniciada em **2026-12-11**. Aparelhos:
- **R** = `eb2b48c0`, Android 14 HyperOS, conta **QA Responsável** (idioma do aparelho: inglês).
- **C** = `1166437c`, Redmi Note 10, Android 12 MIUI 14, conta **Ana Teste**, criança de 11 anos (pt-BR).

A API é local (`localhost:3000` via `adb reverse`), sobre o Postgres local. Push FCM fica **desligado** nesse ambiente, então os testes de push exigem o QA no Azure.

Legenda:
- ✅ passou no aparelho;
- 🤖 passou no teste automatizado (e2e/unitário);
- ❌ falhou;
- 🔧 falhou, já corrigido, e precisa de reteste;
- ⏳ pendente;
- 🚫 bloqueado (motivo ao lado).

## 0. Automatizado (rodada de 2026-12-11, time de agentes)

| Suíte | Resultado |
|---|---|
| Typecheck api + mobile | 🤖 ok |
| Unitários api | 🤖 121/121 → 157/157 depois dos agentes de conformidade |
| Unitários mobile | 🤖 141/141 → 154/154 depois dos agentes de conformidade |
| e2e-launch | 🤖 55/55 |
| e2e-antifurto-native | 🤖 37/37 |
| e2e-kids | 🤖 46/46 |
| e2e-trips | 🤖 15/15 |
| e2e-approval-realtime | 🤖 9/9 |
| e2e-retention | 🤖 7/7 |
| test-socket | 🤖 ok |

## 0b. Build de conformidade (R8 + permissões), 2026-12-11 21:43

| # | Verificação | Status | Evidência / nota |
|---|---|---|---|
| 0b.1 | Build release com R8/shrink | 🔧✅ | O 1º build quebrou: comentário XML com `--` no keep de recursos (`1583871`). O 2º passou. O APK caiu de 57,2 para 45,5 MB. |
| 0b.2 | `raw/siren` sobrevive ao shrink | ✅ | Está no `aapt2 dump resources`, e no aparelho a sirene toca: "teste da sirene TOCANDO volumeAlarme=2/7". Não apareceu "AUSENTE". |
| 0b.3 | Permissões removidas | ✅ | O `aapt2 dump permissions` lista 23. Sumiram badges, `READ_EXTERNAL_STORAGE` e `ACCESS_WIFI_STATE`. |
| 0b.4 | Sem crash de R8 ao abrir e navegar | ✅ | `AndroidRuntime:E` vazio (C). |
| 0b.5 | Seletor de foto sem pedir permissão (Android 12) | ✅ | Abre direto o Photo Picker do sistema (`PICK_IMAGES`), sem prompt de permissão. |

## 1. Conta e acesso

| # | Recurso | Aparelho | Status | Evidência / nota |
|---|---|---|---|---|
| 1.1 | Cadastro com e-mail, ano de nascimento e Termos (checkbox desmarcado) | C | ✅ | Conta criada como menor (2015). |
| 1.2 | Menor não pode escolher "Sou responsável" | C | ✅ | Alerta "Só para maiores de 18". |
| 1.3 | Login | R | ✅ | |
| 1.4 | Login não pede digital logo depois da senha | R | ✅ | Corrigido em `c64b6b8`. |
| 1.5 | Bloqueio do app (biometria) ao voltar do segundo plano | R | ⏳ | |
| 1.6 | Esqueci a senha | R | ⏳ | O e-mail depende de SMTP no QA. |
| 1.7 | Login com Google | — | 🚫 | O botão está oculto por flag. |
| 1.8 | Aceite tardio de Termos (conta Google) | — | 🤖 | e2e-launch |
| 1.9 | Excluir conta pelo app | R | ⏳ | Usar uma conta descartável. |
| 1.10 | Sair e trocar de conta no mesmo aparelho (o SOS da conta antiga para) | C | ⏳ | Plano §3.6. |

## 2. Família

| # | Recurso | Aparelho | Status | Evidência / nota |
|---|---|---|---|---|
| 2.1 | Criar família | R | ✅ | "Familia Teste". |
| 2.2 | Convite com papel embutido (Criança/Idoso/Membro/Responsável) | R | ✅ | A folha de compartilhar abre direto. |
| 2.3 | Entrar com código | C | ✅ | |
| 2.4 | Pedido aparece no responsável em tempo real | R | ✅ | "Ana Teste — Wants to join as Child". |
| 2.5 | Aprovação com consentimento parental (LGPD art. 14), declaração desmarcada | R | ✅ | |
| 2.6 | Aviso de transparência para a criança | C | ✅ | Mostra o que o responsável vê e o que não vê. |
| 2.7 | Entrar por link de convite (`wardyou://join/...`) | C | ⏳ | |
| 2.8 | Rejeitar pedido | R | ⏳ | |
| 2.9 | Remover membro / sair da família | R/C | ⏳ | |
| 2.10 | Bateria desconhecida no card da família | R | 🔧 | Era `null`→0%, mostrado com o selo de bateria baixa. Corrigido em `3153b67`; falta reteste. |

## 3. Criança: configuração do aparelho

| # | Recurso | Aparelho | Status | Evidência / nota |
|---|---|---|---|---|
| 3.1 | Passo 1/6: acessibilidade, com divulgação em destaque | C | 🟡 | A divulgação está ok. O nome do menu estava em inglês: 🔧 `5b97bb9`. Falta o fundador ligar. |
| 3.2 | Passo 2/6: acesso de uso (divulgação → lista → WardYou) | C | 🟡 | Divulgação e lista ok. Na MIUI aparece a tela "Perigo", com risco e contagem, que o app não avisava: 🔧 aviso nos 4 idiomas. Falta o fundador confirmar. |
| 3.2b | Passos 3–6 (sobreposição, bateria, Device Admin, localização) | C | 🟡 | Localização ✅: divulgação → "Durante o uso" → divulgação de 2º plano → "Permitir o tempo todo". O card baixou de 4 para 3 críticos sozinho. A isenção de bateria abria o seletor "Complete a ação usando" da MIUI: 🔧 `8b74c64`. |
| 3.3 | Card de proteção da criança fica verde com tudo ligado | C | ⏳ | |
| 3.4 | Desligar a acessibilidade avisa o responsável ("protection-off") | C→R | ⏳ | |

## 4. Criança: controle parental

| # | Recurso | Aparelho | Status | Evidência / nota |
|---|---|---|---|---|
| 4.1 | Lista de apps instalados chega ao responsável | C→R | ⏳ | |
| 4.2 | Liberar/bloquear app; app bloqueado mostra o escudo | R→C | ⏳ | |
| 4.3 | Essenciais (sempre liberados) | R | ⏳ | |
| 4.4 | Limite de tempo diário por app | R→C | ⏳ | |
| 4.5 | Horários (dormir/escola) | R→C | ⏳ | |
| 4.6 | Bloqueio de site, incluindo redirecionamento 301 | R→C | ⏳ | Plano §3.1. |
| 4.7 | Uso por app (tempo de tela) visível ao responsável | C→R | ⏳ | |
| 4.8 | App novo instalado → aviso ao responsável | C→R | ⏳ | |
| 4.9 | Pedido de tempo extra → responsável decide | C↔R | ⏳ | |
| 4.10 | Tarefas: criar, concluir, aprovar, crédito de tempo | R↔C | 🔧✅ | A tarefa chega à criança em tempo real; "Concluí!" → "Aguardando aprovação" → pendente no responsável. **Bug:** aprovar 2x ao mesmo tempo creditava 2x (2 × 15 min). Corrigido em `7bf5841` (update condicional + transação); e2e prova 200/409/409 e crédito único. |
| 4.11 | Criança não consegue desinstalar nem desligar a proteção | C | ⏳ | |
| 4.12 | Escudo sobrevive a reiniciar o aparelho | C | ⏳ | |

## 5. Localização, mapa e zonas

| # | Recurso | Aparelho | Status | Evidência / nota |
|---|---|---|---|---|
| 5.1 | Posição da criança no mapa da família | C→R | 🟡 | API ✅: `/families/map` devolve a posição de agora, com endereço e bateria 45 %. Falta conferir a tela do R. |
| 5.2 | Posição atualiza com o app da criança fechado | C→R | ⏳ | |
| 5.3 | Criar zona (casa/escola) | R | 🟡 | API ✅: 201. Falta pela tela do R. |
| 5.4 | Chegada/saída de zona → alerta | C→R | ⏳ | O push exige o QA. A transição exige deslocamento físico (teste de campo). |
| 5.4b | Geofencing API: zona nova chega ao aparelho e vira cerca | R→C | ✅ | `ZonesChanged` (realtime) → "token escopado entregue ao nativo" → "cercas registradas: 2 (1 de entrada, 1 de saida)" → linha de base; API `geofence-token` 200. |
| 5.5 | Histórico de localização | R | ⏳ | |
| 5.6 | Adulto só aparece no mapa com consentimento próprio (política de stalkerware) | R | ⏳ | Correção em andamento (agente). |

## 6. SOS e antifurto

| # | Recurso | Aparelho | Status | Evidência / nota |
|---|---|---|---|---|
| 6.1 | SOS manual (segurar) → responsável recebe | C→R | 🟡 | C: "SOS ativo, enviado para 1 pessoa"; `/sos/incoming` do R traz o SOS com posição. Falta a tela do R (aparelho bloqueado) e o push (QA). |
| 6.2 | "Vi e estou indo" volta para quem pediu | R→C | ✅ | Ack pela API → C mostra "QA Responsavel viu e está indo" em tempo real. |
| 6.3 | Encerrar SOS | C | ✅ | Confirmação → volta ao botão; `/sos/incoming` vazio. |
| 6.4 | Antifurto: arranque detectado, tela trava, sirene no máximo | R | ✅ | 2026-12-07, fundador aprovou. |
| 6.5 | Antifurto: volume-down não abaixa a sirene | R | ✅ | 2026-12-07 |
| 6.6 | Antifurto: SOS nativo sem rede (retentativa de 30 min) | R | ⏳ | Corrigido em `56043d5`, falta reteste. |
| 6.7 | Botão "Testar sirene" (30 %) | C | ✅ | Toca 3 s e encerra sozinho ("tempo esgotado"). Build com R8. |
| 6.8 | Antifurto volta sozinho após update/reboot (autostart) | R | ✅ | 2026-12-07 |
| 6.9 | Antifurto com a tela apagada por 30 min + consumo de bateria | R | ⏳ | Plano §3.2. |

## 7. Idoso

| # | Recurso | Aparelho | Status | Evidência / nota |
|---|---|---|---|---|
| 7.1 | Convite como Idoso + aceite pelo próprio idoso | C | ⏳ | Exige uma conta adulta nova no C. |
| 7.2 | Modo simplificado (SOS grande) | C | ⏳ | |
| 7.3 | Lembrete de remédio toca | C | ⏳ | |
| 7.4 | Aviso de inatividade ao responsável | C→R | ⏳ | |
| 7.5 | Responsável vê a tela do idoso (`elder/[id]`) | R | ⏳ | |

## 8. Viajante / trajetos

| # | Recurso | Aparelho | Status | Evidência / nota |
|---|---|---|---|---|
| 8.1 | Onboarding "Sou viajante" | C | ⏳ | |
| 8.2 | Iniciar trajeto e convidar acompanhante | C→R | ⏳ | |
| 8.3 | Acompanhante vê a posição ao vivo | R | ⏳ | |
| 8.4 | Posição continua com a tela apagada | C→R | ⏳ | |
| 8.5 | Chegada / encerrar trajeto | C→R | ⏳ | |

## 9. Ajustes, privacidade e LGPD

| # | Recurso | Aparelho | Status | Evidência / nota |
|---|---|---|---|---|
| 9.1 | Consentimentos: ver e revogar | R | ⏳ | |
| 9.2 | Privacidade: exportar dados | R | ⏳ | |
| 9.3 | Perfil: editar nome/foto | R | ⏳ | |
| 9.4 | Notificações (lista) | R | ⏳ | |
| 9.5 | Idiomas pt/en/es/fr | R/C | ✅ | C, nas 4 abas da criança (~93 textos por idioma): nenhum texto de outro idioma. Ressalva de tom: o francês mistura "tu" (cards da criança) com "vous" na mesma tela do SOS. |

## 10. Proteção da home (diagnóstico honesto)

| # | Recurso | Aparelho | Status | Evidência / nota |
|---|---|---|---|---|
| 10.1 | Instalação limpa mostra os itens pendentes reais | R | ✅ | 5 itens (2 críticos). Com as permissões ficou 1 (autostart). |
| 10.2 | Cada item abre a tela certa do sistema | R | ✅ | Validado em 2026-12-06. |

## 11. Site e páginas exigidas pelas lojas (Chrome)

| # | Recurso | Status | Evidência / nota |
|---|---|---|---|
| 11.1 | Site local: páginas, links e idiomas | ✅ | 42 páginas e 46 links internos, todos 200. 4 avisos esperados (`[PREENCHER]` jurídico, TEAMID da Apple). |
| 11.2 | Política de privacidade pública | 🚫 | `wardyou.com` não resolve, e o texto tem `[PREENCHER]`. |
| 11.3 | Página web de exclusão de conta | 🔧 | Contradizia o app: dizia "solicitar, a equipe processa", mas o app exclui na hora; e dizia que apaga o SOS, que na verdade fica sem coordenadas. Corrigido nos 4 idiomas em `56d7d3d`. |

## 12. Achados desta rodada

| Achado | Status |
|---|---|
| App pedia digital logo depois de digitar a senha / criar a conta | 🔧 `c64b6b8`, ✅ validado em R |
| Passo de acessibilidade citava "Downloaded apps" em inglês nos 4 idiomas | 🔧 `5b97bb9` |
| SOS nativo do antifurto desistia após 40 s sem rede | 🔧 `56043d5`, ⏳ reteste |
| Bateria "0%" no card do próprio responsável | 🔧 `3153b67` |
| MIUI mostra a tela "Perigo" ao liberar o acesso de uso, sem aviso no app | 🔧 aviso no passo (4 idiomas) |
| Build com R8 quebrava: `--` dentro de comentário XML | 🔧 `1583871`, ✅ |
| Página de exclusão de conta do site contradizia o app (exclusão imediata, SOS mantido) | 🔧 `56d7d3d` |
| Isenção de bateria abria o seletor "Complete a ação usando" na MIUI (3 telas; uma nem concede) | 🔧 `8b74c64`, ✅ build 22:17: abre direto `RequestIgnoreBatteryOptimizations`; "Permitir" põe o app na whitelist (`deviceidle`). |
| Aprovar tarefa 2x ao mesmo tempo creditava o tempo em dobro; o mesmo padrão em recusar e no tempo extra | 🔧 `7bf5841`, ✅ e2e |
| `/:id` malformado devolvia 500 (P2023 do Prisma) | 🔧 `7bf5841`, ✅ e2e (400) |
| Criança não tem "Excluir conta" no app (só o responsável exclui) | ⚠️ decisão do fundador (política de exclusão da Play) |
| Mais 10 corridas do mesmo tipo: tarefa 4x (40 min por 10), tempo extra, convite de uso único furado, 0 admins, SOS duplicado, remédio, consentimento, device, entrar na viagem | 🔧 `5e5180d`, ✅ e2e (kids 71/71, trips 18/18) |
