# WardYou — Plano de lançamento (consolidado pelo arquiteto)

> Rodada de pré-lançamento de 2026-12-06. Oito especialistas trabalharam em paralelo; este documento
> junta o que eles acharam, tira as duplicatas e põe tudo numa ordem só. Os detalhes, com evidência
> `arquivo:linha` e fontes, ficam nos relatórios de cada área:
>
> | # | Área | Relatório |
> |---|---|---|
> | 01 | Jurídico / LGPD / ECA Digital | [01-juridico.md](01-juridico.md) + rascunhos em [docs/legal/](../legal/) |
> | 02 | Aprovação Google Play e App Store | [02-lojas.md](02-lojas.md) + textos prontos em [02b-play-console-rascunhos.md](02b-play-console-rascunhos.md) |
> | 03 | UX (inclui comparação tela a tela com o Kids360) | [03-ux.md](03-ux.md) |
> | 04 | Concorrência, preço e posicionamento | [04-concorrencia.md](04-concorrencia.md) |
> | 05 | Backend, segurança e plano de produção | [05-backend-seguranca.md](05-backend-seguranca.md) |
> | 06 | App mobile (JS/TS) — bugs | [06-app-mobile.md](06-app-mobile.md) |
> | 07 | Camada nativa Android — bugs e burla | [07-nativo-android.md](07-nativo-android.md) |
> | 08 | Site institucional | [apps/website/README.md](../../apps/website/README.md) |

## Veredito

**Ainda não dá para lançar — mas o que falta é conhecido, delimitado e quase todo de conformidade,
não de arquitetura.** A base técnica aguenta: typecheck limpo nos dois workspaces, 80/80 testes no
mobile, 57/57 na API, 715 chaves de i18n idênticas nos 4 idiomas.

O que impede o lançamento cai em três grupos:

1. **Consentimento.** Hoje o app trata dados de quem não aceitou: localização ligada por padrão,
   administrador concedendo consentimento em nome de adultos (e vencendo a revogação do próprio
   titular), cadastro sem aceite de Termos, criança criando conta antes de o responsável consentir,
   remédios do idoso cadastrados sem o idoso concordar. Isso é bloqueador **na LGPD e na Google
   Play ao mesmo tempo** — a política de stalkerware proíbe monitorar adultos "mesmo com permissão".
2. **Exigências formais das lojas.** Divulgação em destaque antes de acessibilidade e localização em
   segundo plano, exclusão de conta que de fato exclui (no app e na web), política publicada em URL,
   AAB assinado com upload key, `isMonitoringTool` (feito nesta rodada).
3. **Nada do coração do produto foi validado em aparelho depois das mudanças.** Bloqueio de apps e
   sites, antifurto com tela apagada por 30 min, SOS com app fechado no Android 14+, modo idoso
   inteiro. A lição registrada no SUMMARY vale aqui: nenhum dos seis defeitos do antifurto apareceu em
   typecheck ou teste — todos vieram do aparelho.

**Estratégia recomendada: Android primeiro, pela Play. iOS na fase 2**, só com família, localização,
SOS, trajetos, zonas e modo idoso (sem controle parental nem antifurto). Pedir **já** o entitlement
FamilyControls da Apple, porque a fila é de semanas a meses.

---

## 0. Decisões que só o fundador pode tomar (destravam o resto)

Em ordem de urgência — as primeiras bloqueiam trabalho de engenharia.

| # | Decisão | Recomendação do time | Fonte |
|---|---|---|---|
| D1 | **Conta de desenvolvedor Google: pessoal ou organização?** Conta pessoal nova exige teste fechado com 12 testadores por 14 dias seguidos | Organização (exige CNPJ + D-U-N-S). Se for pessoal, recrutar os 12 testadores **hoje** — vira o caminho crítico | 02 GP-06 |
| D2 | **Empresa**: razão social, CNPJ, endereço, representante legal | Necessário para Termos, Política, site (Decreto 7.962) e conta Play | 01 L24 |
| D3 | **Encarregado (DPO)** e e-mail do canal do titular | Nomear pessoa + `privacidade@wardyou.com` | 01 L8 |
| D4 | **Adultos no mapa**: modelo "cada adulto compartilha a própria posição, liga explicitamente e desliga quando quiser" | Sim. `LocationSharing` vira opt-in para adultos; o consentimento do titular vence o de terceiros; papel não muda sem aceite | 01 L1–L3, 02 GP-15 |
| D5 | **Conta da criança**: criada a partir da conta do responsável (código de pareamento) em vez de a criança se cadastrar com e-mail | Sim no médio prazo; no lançamento, ao menos o consentimento parental específico e em destaque na aprovação | 01 L5, 03 C6 |
| D6 | **Modo idoso**: o idoso consente no próprio aparelho (localização e dados de saúde) | Sim — é exigência de LGPD art. 11 e da Play | 01 L6 |
| D7 | **Produção em Azure Brazil South**, réplica única (min=max=1) no lançamento | Sim. Evita a transferência internacional (art. 33) e o cold start do SOS. ~US$ 105–180/mês sem HA. Fora da subscription de benefício Visual Studio | 05 §6 |
| D8 | **Prazos de retenção** | 30 dias de histórico de localização, 12 meses de auditoria, 6 meses de registro de acesso (Marco Civil) | 05 B-5, 01 L13–L14 |
| D9 | **Premium**: esconder, lista de espera ou cobrar já | Lançar sem cobrança e com lista de espera; proposta de preço quando houver: grátis (SOS, antifurto, mapa, 2 zonas, 1 criança informativa) + Família R$ 14,90/mês ou R$ 99,90/ano **por família**, 7 dias de teste, sem cronômetro falso | 04, 01 L26 |
| D10 | **Antifurto num aparelho adulto travar só via Device Admin** (sem acessibilidade) | Sim — reduz a declaração de acessibilidade a "controle parental" | 02 GP-13 |
| D11 | A criança/adolescente pode pausar a própria localização? | Pausa temporária com aviso ao responsável (autonomia progressiva do ECA Digital) | 01 L20 |
| D12 | Voz do ElevenLabs foi gerada em plano **pago**? Frase "o dono já foi avisado" pode ser falsa se o SOS não sair | Confirmar a nota; trocar a frase para "este aparelho está sendo rastreado" | 01 L21–L22 |
| D13 | **Ninguém chama `acknowledge`**: o responsável não tem "vi, estou indo" | Botão **Estou indo** no card de SOS recebido (entra no item E6) | SUMMARY, 03 S1 |
| D14 | Login com Google: publicar o consent screen ou esconder o botão no lançamento | Esconder até publicar (e no iOS exigiria Sign in with Apple) | 06 A5, 02 |
| D15 | Posicionamento | "Um app. A família inteira em segurança." | 04 |

---

## 1. Já feito nesta rodada (não commitado até o fim da rodada; ver git log)

**API** ([05](05-backend-seguranca.md) §4)
- 🔴 **Membro pendente (só com o código de convite) via mapa, endereços, aparelhos e zonas da família**
  antes de ser aprovado — agora só membro ativo lê (location/device/consent/zone/family services, realtime).
- Responsável removido da família continuava com poder sobre as crianças e os idosos dela — corrigido.
- SOS: valida `familyId`, deduplicação em janela de 10 min, lock por usuário.
- JWT passa a sair com `iss`/`aud` (antes o verify não validava nada); compatível com tokens antigos.
- Rate limit por e-mail/usuário em login, esqueci-senha, convite e cadastro; `email_verified` do Google.
- Logout com `deviceId` limpa o PushToken do aparelho (troca de conta não recebe mais o SOS da conta
  anterior). **O app já envia** (`src/services/api/auth.ts`).
- Logs sem token; cabeçalhos de segurança; ZodError vira 400.
- `npm test` da API não rodava sem `.env` — CI ganhou variáveis de teste.

**App mobile** ([06](06-app-mobile.md))
- 🔴 Build release sem `.env` caía em **mock e aceitava qualquer login** — mocks só em `__DEV__`.
- Troca de conta mostrava perfil e família da conta anterior (cache do React Query) — limpo por `userId`.
- Horário de remédio aceitava "99:99" (o lembrete nunca tocaria).
- Cinco telas com spinner eterno quando a rede falha (uma sem botão de voltar) agora mostram erro; quatro
  falhas silenciosas agora avisam; `kitchen-sink` fechado em release.

**Nativo Android** ([07](07-nativo-android.md))
- `startForeground` protegido nos três serviços — antes uma exceção derrubava o processo **e a
  acessibilidade junto**.
- Launchers instalados, tela de chamada, alerta de emergência e diálogos de permissão entram nos
  essenciais (fim do loop de Home ao trocar de launcher); cache de essenciais expira.
- Sirene: falha de volume não cala mais o alarme; `MediaPlayer` não vaza.
- Funções novas `canUseFullScreenIntent`, `requestFullScreenIntentPermission`, `isDeviceSecure`.

**Arquiteto (regra "recurso que depende de permissão se declara na home")**
- Modo Guarda armado agora gera três avisos novos no card de proteção, nos 4 idiomas:
  telefone **sem bloqueio de tela** (a "trava" é um deslize — crítica), **Android 14+ sem tela cheia**
  (trava e sirene funcionam, o alerta à família não sai — degrada), **sem alarmes exatos** (o Modo
  Guarda não se recupera se o sistema o matar — crítica).
- `isMonitoringTool=child_monitoring` no manifesto (exigência da política de stalkerware).
- Removidas do manifesto permissões que plugins puxavam sem uso: microfone, câmera, reconhecimento de
  atividade, escrita em armazenamento.

**Documentos e site**
- Termos de Uso, Política de Privacidade e aviso à criança completos em pt-BR ([docs/legal/](../legal/))
  — **rascunhos para advogado inscrito na OAB**, com marcadores `[PREENCHER]`/`[CONDICIONADO]`.
- Textos prontos para o Play Console: declarações de cada permissão, divulgações em destaque (pt/en),
  Data safety, roteiros de vídeo, ficha da loja ([02b](02b-play-console-rascunhos.md)).
- Site `apps/website` (ver §5).

---

## 2. Bloqueadores de engenharia — ordem de ataque

Esforço: P (≤1 dia), M (2–4 dias), G (1 semana+). "Depende" = espera decisão da seção 0.

| # | Item | Esforço | Depende | Fontes |
|---|---|---|---|---|
| E1 | **Cadastro com aceite de Termos/Política + idade**, links para os documentos em Ajustes, versão do texto gravada | P | D2 (textos finais) | 01 L4, 02 GP-31, 03 #1, 06 B1 |
| E2 | **Componente único de divulgação em destaque + consentimento** antes de: acessibilidade, acesso de uso, localização em segundo plano (3 pontos de chamada), Device Admin, lista de apps. "Concordo" / "Agora não", aceite gravado | M | — | 02 GP-11/16, 03 #1 |
| E3 | **Modelo de consentimento**: `LocationSharing` opt-in para adultos; titular vence terceiro (fim do "OU" em `locationService.ts:192`); revogar consentimento familiar; papel não muda sem aceite do membro; consentimento do idoso (localização e saúde); consentimento parental específico na aprovação da criança; aceite ao entrar numa viagem | G | D4, D5, D6 | 01 L1–L6, L11–L12 |
| E4 | **Exclusão de conta real** (API por tabela + caso da criança gerida + prazo) + tela no app com logout + página `/excluir-conta` no site (já existe) | G (~1 sem) | — | 05 §5.2, 01 L7, 02 GP-30 |
| E5 | **Retenção e expurgo** + registro de IP de acesso (Marco Civil art. 15) | M | D8 | 05 B-5, 01 L13–L14 |
| E6 | **Card de SOS recebido** com onde/quando, bateria, **Ligar**, **Ver no mapa**, **Estou indo** (chama `acknowledge`); aviso "o SOS não chama 190/192/193" | M | D13 | 03 S1, 01 L16 |
| E7 | **Convite por link** carrega o papel e abre o cadastro (hoje vira "Membro" e a criança recebe o app de adulto) | M | — | 03 C5 |
| E8 | **Aviso à criança** (ECA Digital art. 17/19): tela na configuração + notificação persistente dizendo **quais** controles estão ativos | P | — | 01 L17, `docs/legal/aviso-crianca.md` |
| E9 | **Passo "Configuração restrita"** (Android 13+): explicar como liberar a acessibilidade. Atinge todo APK fora da Play — inclusive os testadores | P | — | 03 C2, 07 |
| E10 | **`QUERY_ALL_PACKAGES` → `<queries>`** (launcher/home/dial); remover FGS `mediaPlayback` se não usado; subtype do Shield | M | — | 02 GP-18/19 |
| E11 | **`npm audit fix`** na API (fastify, fast-jwt — o SUMMARY dizia corrigido, **não está** —, engine.io, ws) + e2e | P | — | 05 B-4 |
| E12 | **Release**: upload keystore, AAB, Play App Signing, `versionCode` incremental, `versionName` 1.0.0; atualizar SHA-1 no Firebase e no `assetlinks.json` | P | D1 | 02 GP-01/02/03, 06 |
| E13 | **Produção**: Brazil South, min=max=1, Postgres com PITR e firewall privado, Key Vault, App Insights + alerta, `api.wardyou.com`, CI/CD; `.env` do app apontando para lá | M | D7 | 05 §6 |
| E14 | **Criança não pode "Sair da conta"** sem autorização do responsável; responsável avisado quando a proteção cai (acessibilidade/Device Admin desligados com o app fechado — hoje ninguém é avisado) | M | — | 03 #10, 07 ALTO-4 |
| E15 | **Esconder** Premium "em breve" e o botão Google (até D9/D14) | P | D9, D14 | 03 P1, 06 A5 |
| E16 | Deep link `wardyou://antifurto-triggered` dispara SOS e trava a tela sem validar a origem — exigir nonce do nativo | P | — | 06 A3 |

## 3. Validação em aparelho obrigatória antes de publicar

Nenhum agente consegue fazer isto sozinho: o app pede biometria. Roteiros detalhados em 07 e no SUMMARY.

1. **Bloqueio de apps e de sites** com o build novo (o item que o SUMMARY manda "não lançar sem testar").
   Incluir site com redirecionamento 301 (`g1.com.br → g1.globo.com`): hoje **não bloqueia** — decidir se
   o servidor segue o redirect ao salvar a regra ou se o recurso sai do marketing.
2. **Antifurto com a tela apagada por 30 min** (o detector não segura wakelock; a CPU pode dormir —
   inferido, não medido). Medir bateria no mesmo teste.
3. **SOS do antifurto com o app fechado** em Android 14+ e em MIUI (full-screen intent).
4. **Modo idoso inteiro** — nunca executado.
5. **Instalação limpa num Android 13+** (configuração restrita) e num Samsung — o Redmi é Android 12.
6. Troca de conta no mesmo aparelho: o SOS da conta antiga não chega mais.

## 4. Alto, antes ou logo depois do lançamento (UX)

Do [03-ux.md](03-ux.md) §5, na ordem do designer: assistente sequencial de configuração do celular da
criança (uma permissão por tela — hoje são 10–13 numa lista só; maior risco de abandono); hero da home
refletindo o pior estado real (sai o "Todos seguros" incondicional); checklist "Primeiros passos" do
responsável; liberação guiada dos apps essenciais logo após aprovar a criança; priming de push e
localização; acessibilidade (rótulo nos 15 interruptores, alvos ≥ 44 dp, contraste dos tons `*-500`);
idoso com SOS direto na home e tipografia maior; aprovações na home do responsável com o nome da
criança; bloqueio por horário editável.

## 5. Site — `apps/website`

Ver o README do site para build e deploy. Para publicar, falta: DNS de `wardyou.com` (e
`app.wardyou.com` servindo `/.well-known/` para os deep links), criar o Azure Static Web App, preencher
link da Play, e-mail de contato, dados da empresa, e liberar `wardyou.com` no `CORS_ORIGIN` da API.
As páginas legais saem com faixa "rascunho em revisão jurídica" enquanto houver `[PREENCHER]`.
O formulário de contato precisa de `CONTACT_TO` + e-mail (ACS) configurados no Container App: sem isso a
API responde 202 e a mensagem **só vai para o log**.
⚠️ `Image/wardyou-logo.png` ainda tem o texto "wityu" e o xadrez de transparência desenhado nos pixels — o
site usa o ícone do app. Falta um logo oficial WardYou (SVG) para site, loja e imprensa.
**Não publicar a política antes da revisão do advogado** — mas ela precisa estar no ar, em URL pública,
antes da submissão à Play.

## 6. Pós-lançamento (produto)

Do [04-concorrencia.md](04-concorrencia.md): alerta de app novo instalado com decisão em 2 toques;
"tocar o celular do filho no silencioso" (a sirene nativa já existe — esforço baixo); relatório semanal e
"usado hoje" por app; gamificação de tarefas; zona criada no mapa com busca de endereço; iOS fase 2.
Maior lacuna estrutural da categoria segue sendo IA de risco em mensagens (Bark/Qustodio) — médio prazo.

## 7. Caminho crítico sugerido

```
Semana 1  D1–D7 decididas · E1 E2 E11 E12 E15 E16 · advogado recebe docs/legal · pedir FamilyControls
          · se conta pessoal: recrutar 12 testadores
Semana 2  E3 (consentimento) · E4 (exclusão) · E6 E7 E8 E9 · E13 produção no ar
Semana 3  E5 E10 E14 · build AAB · validação em aparelho (seção 3) · site no ar com política revisada
Semana 4  Teste fechado na Play (14 dias se conta pessoal) · declarações + vídeos (02b) · UX alto (seção 4)
```
