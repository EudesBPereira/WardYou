# 01 — Avaliação jurídica e de privacidade para o lançamento do WardYou

> **Autor:** agente "advogado/especialista em privacidade" do time de pré-lançamento.
> **Data da análise:** 2026-12-06.
> **Escopo:** LGPD, ECA Digital (Lei 15.211/2025), CDC, Marco Civil da Internet, políticas da
> Google Play que se ligam ao tema, e o que muda fora do Brasil (COPPA, GDPR).
>
> ⚠️ **Este documento não é parecer jurídico.** Ele é uma triagem técnico-jurídica feita lendo o
> código e as fontes primárias. **Antes de lançar, um advogado inscrito na OAB precisa revisar e
> assinar** os Termos de Uso, a Política de Privacidade, o RIPD e as decisões marcadas aqui. Onde
> eu não consegui confirmar um artigo, um inciso ou uma data, isso está dito no texto.
>
> **Legenda:** *[verificado no código]* = eu li o arquivo e a linha citados. *[inferido]* = conclusão
> minha a partir do código ou dos documentos, sem teste em aparelho. *[fonte secundária]* = a
> informação veio de escritório de advocacia ou da imprensa, não do texto oficial.

Entregáveis que acompanham este relatório:
- [docs/legal/termos-de-uso.md](../legal/termos-de-uso.md)
- [docs/legal/politica-de-privacidade.md](../legal/politica-de-privacidade.md)
- [docs/legal/aviso-crianca.md](../legal/aviso-crianca.md)

Os documentos antigos `docs/TERMS.md` e `docs/PRIVACY.md` **não foram alterados**, mas devem ser
considerados **substituídos** pelos novos. O `PRIVACY.md` antigo contém afirmações que o código
contradiz (ver a seção 4).

---

## 1. Resumo executivo

**Veredito: o WardYou ainda não está pronto, do ponto de vista jurídico, para ser lançado ao
público.** O problema não está no texto dos documentos, que pode ser corrigido em dias. Está no
**fluxo do produto**: hoje o app trata dados de pessoas que **não consentiram**, e isso acontece
em três pontos verificados no código:

1. **Adultos (idoso, cônjuge, qualquer membro) podem ter a localização exposta por decisão de outra
   pessoa.** Quando um administrador aprova um membro como "idoso", o servidor concede
   automaticamente, **em nome dele**, o consentimento de localização (`apps/api/src/routes/family.ts:118-129`).
   O administrador também pode conceder esse consentimento a **qualquer** membro adulto
   (`apps/api/src/services/consentService.ts:272-313`, sem checar o papel do alvo) e trocar o papel de
   qualquer membro para "criança" sem que ele aceite (`apps/api/src/services/familyService.ts:417-436`).
   O consentimento concedido por terceiro **vence a revogação do próprio titular**, porque o mapa
   usa um "OU" (`apps/api/src/services/locationService.ts:192-196`). Na prática, é um vetor de
   *stalkerware*: um cônjuge controlador consegue ver a posição do outro mesmo depois que o outro
   desligou o compartilhamento.
2. **Localização ligada por padrão, sem aceite.** O tipo `LocationSharing` vale como concedido
   para quem nunca mexeu no assunto (`consentService.ts:39-50`). O próprio comentário no código
   (linhas 45-48) registra que isso "precisa estar refletido em docs/PRIVACY.md e no aceite de
   entrada na família antes de existir produção -- hoje não está". Pela LGPD, silêncio não é
   consentimento (art. 5º, XII, e art. 8º).
3. **Não há aceite de Termos nem de Política no cadastro, nem verificação de idade.**
   (`apps/mobile/app/(auth)/register.tsx:22-43`). Uma criança cria a própria conta (nome, e-mail,
   senha) **antes** de qualquer participação do responsável.

Somam-se a isso **lacunas de conformidade que não dependem de produto**: não há encarregado (DPO)
nomeado nem canal do titular; a exclusão de conta **não exclui nada**, só grava uma linha de auditoria
(`apps/api/src/services/privacyService.ts:54-58`); os dados ficam nos EUA (Azure `westus3`) sem as
cláusulas-padrão contratuais da ANPD (Res. CD/ANPD 19/2024); não há registro de IP de acesso
exigido pelo Marco Civil (art. 15); não há prazo de retenção, e a localização de presença é gravada a
cada ~30 s para sempre.

**ECA Digital está em vigor desde 17/03/2026.** O WardYou se encaixa na definição de "produto ou
serviço de monitoramento infantil" (art. 2º) e, por isso, tem obrigações próprias: informar a criança,
em linguagem adequada, que ela está sendo monitorada (art. 19), mostrar aviso claro quando as
ferramentas estão ativas (art. 17) e adotar por padrão a configuração mais protetiva (art. 7º e
art. 17, §4º). O fiscal é a ANPD, hoje agência reguladora.

**Google Play:** a política de *stalkerware* só admite apps de monitoramento feitos
**exclusivamente** para pais monitorarem filhos (ou empresas, funcionários), exige a flag
`isMonitoringTool` no manifesto (verifiquei: **não existe** no projeto) e diz textualmente que esses
apps "cannot be used to track anyone else (a spouse, for example) even with their knowledge and
permission". O modo idoso e o mapa de adultos precisam ser desenhados como **compartilhamento
controlado pelo próprio titular**, não como monitoramento, sob risco de remoção da loja.

**O que dá para resolver rápido:** os documentos (prontos nesta entrega), a nomeação do encarregado, o
e-mail do canal do titular, o link para Termos e Política dentro do app e o aviso "não substitui o
190/192/193" na tela de SOS.

**O que exige obra de engenharia** (seção 3): tela de aceite com consentimento específico, revogação
de consentimento concedido por terceiro, consentimento do próprio idoso, exclusão de conta real,
expurgo por prazo, registro de IP de acesso, consentimento de viagem e exportação completa.

---

## 2. Tabela de lacunas

Severidade: **BLOQUEADOR** = não lançar sem resolver. **ALTO** = resolver antes do lançamento ou
logo depois, com plano datado. **MÉDIO** = resolver no primeiro ciclo após o lançamento.
**BAIXO** = melhoria.

| # | Lacuna | Evidência | Norma | Severidade |
|---|---|---|---|---|
| L1 | Administrador concede consentimento de localização **em nome de adultos** (idoso, cônjuge, "membro"), e isso vence a revogação do próprio titular | `consentService.ts:272-313` (nenhuma checagem do papel do alvo); `family.ts:118-129` (concessão automática para `elder`); `locationService.ts:192-196` (lógica "OU") *[verificado no código]* | LGPD art. 7º, I; art. 8º, §5º; art. 18, IX; Google Play, política de *stalkerware* | **BLOQUEADOR** [DECISÃO DO FUNDADOR] |
| L2 | Administrador troca o papel de **qualquer** membro para "criança" ou "idoso" sem aceite do membro, o que liga controle parental e bloqueio no aparelho de um adulto | `family.ts:135-150`, `familyService.ts:417-436` *[verificado no código]* | LGPD art. 6º, I e VI; Código Penal art. 154-A (invasão de dispositivo) e art. 147-A (perseguição) como risco de uso indevido | **BLOQUEADOR** |
| L3 | `LocationSharing` vale **ligado por padrão** para todos, inclusive adultos, sem tela de aceite | `consentService.ts:39-50` (o comentário das linhas 45-48 admite a pendência) *[verificado no código]* | LGPD art. 5º, XII; art. 8º, *caput* e §2º; art. 9º | **BLOQUEADOR** [DECISÃO DO FUNDADOR] |
| L4 | Cadastro sem aceite de Termos ou Política, sem idade e sem link para os documentos dentro do app | `register.tsx:22-43`; Ajustes só abre a tela interna de privacidade (`app/(tabs)/settings.tsx:137`); nenhuma URL da política no código *[verificado no código]* | LGPD art. 8º, 9º e 14, §2º; Google Play (política de dados do usuário) | **BLOQUEADOR** |
| L5 | Criança cria a própria conta (nome, e-mail, senha) **antes** de qualquer consentimento do responsável; o consentimento parental é só um efeito colateral da aprovação, sem texto específico nem destaque | `register.tsx`; `onboarding.tsx:44-54`; `family.ts:118-129` (versão `auto-dependent-1`) *[verificado no código]* | LGPD art. 14, §1º (consentimento específico e em destaque) e §5º (esforço razoável para verificar quem consente); ECA Digital art. 19 | **BLOQUEADOR** |
| L6 | Dado de saúde do idoso (medicamento, dose, horários, adesão) é cadastrado pelo **cuidador**, sem consentimento do idoso | `apps/api/src/routes/elder.ts:30-35`; `elderService.ts` (`ensureManages`) *[verificado no código]* | LGPD art. 5º, II e art. 11, I (consentimento específico e destacado **do titular**); Lei 13.146/2015 art. 85, §1º (a curatela não alcança a privacidade nem a saúde) | **BLOQUEADOR** [DECISÃO DO FUNDADOR] |
| L7 | "Solicitar exclusão da conta" **não exclui nada**: só grava auditoria, ninguém é avisado e não há processo | `privacyService.ts:54-58`; texto "processada manualmente" (`pt.json:675-677`) *[verificado no código]* | LGPD art. 18, VI; art. 16; Google Play (exclusão de conta no app **e** pela web) | **BLOQUEADOR** |
| L8 | Encarregado (DPO) não nomeado e sem canal de contato público | `docs/PRIVACY.md:11-12` com campos vazios *[verificado]* | LGPD art. 41; Res. CD/ANPD 18/2024; a dispensa da Res. CD/ANPD 2/2022 não socorre quem faz tratamento de alto risco (ver 5.1) | **BLOQUEADOR** |
| L9 | Transferência internacional (Azure `westus3`, Google/Firebase) sem instrumento do art. 33 | CLAUDE.md (QA em `westus3`); `docs/PRIVACY.md:60-63` admite que "o fundador/DPO deve confirmar" | LGPD art. 33, II, "b"; Res. CD/ANPD 19/2024 (prazo de adequação encerrado em ago/2025, segundo [fonte secundária]) | **BLOQUEADOR** [DECISÃO DO FUNDADOR: hospedar produção no Brasil?] |
| L10 | App sem a flag `isMonitoringTool` e com monitoramento de adultos | `grep isMonitoringTool` não acha nada no projeto *[verificado]* | Google Play, política de *stalkerware* | **BLOQUEADOR para a Play Store** |
| L11 | Revogar "Compartilhar localização" **não** revoga o consentimento familiar concedido por outro; a tela diz "desligado" e o mapa continua mostrando a última posição | `consentService.ts:209-246` (revoga só `user_consents`); `locationService.ts:192-196`; `consents.tsx:72-96` (selo sem opção de revogar) *[verificado no código]* | LGPD art. 8º, §5º; art. 18, IX; art. 9º, §1º (informação enganosa anula o consentimento) | **ALTO** |
| L12 | Entrar numa viagem compartilha localização, bateria e SOS **sem tela de aceite**; a tabela `consent_grants` só aparece numa deleção | SUMMARY.md:246; `trips.ts:565` é a única referência a `consent_grants` *[verificado]* | LGPD art. 7º, I; art. 8º; art. 9º | **ALTO** |
| L13 | Localização de presença gravada a cada ~30 s, **sem prazo de retenção**; nada apaga `location_events` fora da exclusão de viagem | `locationService.ts:12-13`; único `deleteMany` de `location_events` em `trips.ts:564` *[verificado]* | LGPD art. 6º, III (necessidade); art. 15 e 16 | **ALTO** [DECISÃO DO FUNDADOR: prazos] |
| L14 | Não se guarda IP nem porta do acesso. `audit_logs` não tem coluna de IP, e o login audita sem IP | `schema.prisma:77-92`; `routes/auth.ts:100` *[verificado]*. Logs de ingresso do Azure podem ter IP, mas isso não está configurado nem garantido *[inferido]* | Marco Civil art. 15 (6 meses) e art. 5º, VIII | **ALTO** |
| L15 | Textos de permissão e de consentimento dizem "durante viagens e emergências", mas o app rastreia **o tempo todo** com o app fechado | `app.config.ts:109-112` (em inglês, mesmo no pt-BR); `pt.json:389` ("o tempo todo [...] durante viagens e emergências", contraditório); `presenceTrackingRules.ts:1-10` (rastreamento 24h) *[verificado]* | LGPD art. 9º e §1º; Google Play (divulgação em destaque de localização em segundo plano) | **ALTO** |
| L16 | Nenhum aviso de que o SOS não aciona 190/192/193 | `grep` por "190", "192" e "193" em `pt.json`: nenhuma ocorrência *[verificado]* | CDC art. 6º, III e art. 31 (informação adequada sobre riscos) | **ALTO** |
| L17 | Ausência de aviso à criança em linguagem adequada (ECA Digital art. 19) e de aviso sobre **quais** controles estão ativos (art. 17) | A notificação diz só "Este aparelho está protegido pela sua família" (`modules/app-block/android/src/main/res/values/strings.xml:5-6`) *[verificado]* | ECA Digital art. 17 e 19; LGPD art. 14, §6º | **ALTO** (o texto está pronto em `aviso-crianca.md`; falta a tela) |
| L18 | Exportação de dados incompleta: só 200 posições, sem medicamentos, tarefas, uso de apps, apps instalados, zonas, viagens ou auditoria | `privacyService.ts:27-33` *[verificado]* | LGPD art. 18, II e V; art. 19 | **MÉDIO** |
| L19 | O `PRIVACY.md` antigo diz que o usuário vê "quem acessou seus dados", mas **não existe** ação de auditoria para visualização de localização | `docs/PRIVACY.md:71`; lista de ações em `auditService.ts:7-38` *[verificado]* | LGPD art. 9º, §1º; art. 6º, VI | **MÉDIO** (o novo texto não promete isso) |
| L20 | A criança pode desligar sozinha a própria localização | `consents.tsx` sem portão por papel; SUMMARY.md:258 *[verificado]* | ECA Digital art. 4º (autonomia progressiva) versus art. 14 da LGPD (melhor interesse) | **MÉDIO** [DECISÃO DO FUNDADOR] |
| L21 | Voz da sirene gerada no ElevenLabs: não há registro de que foi gerada em plano pago | SUMMARY.md:68-69 e 140-143; nenhuma referência em código ou nota fiscal no repositório *[verificado]* | Termos do ElevenLabs: o plano gratuito **não** dá licença comercial | **MÉDIO** (BLOQUEADOR se tiver sido gerada no plano gratuito) |
| L22 | A frase da sirene afirma "O dono já foi avisado e a localização está sendo rastreada", mas o SOS pode não sair no MIUI | SUMMARY.md:96-99 *[verificado no SUMMARY]* | CDC art. 37, §1º (informação falsa); risco de acusar terceiro de furto | **BAIXO/MÉDIO** |
| L23 | Ninguém chama `acknowledge`; SOS expira em 6 h | SUMMARY.md:152-155 | Responsabilidade civil: o Termo precisa explicar o ciclo de vida do alerta | **BAIXO** (só documental) |
| L24 | Não há representante legal nem empresa identificados nos documentos | `docs/TERMS.md`/`PRIVACY.md` sem razão social nem CNPJ | ECA Digital art. 40; Decreto 7.962/2013 art. 2º (identificação do fornecedor no site) | **BLOQUEADOR** (preenchimento) |
| L25 | Não existe RIPD/DPIA nem registro das operações de tratamento | nada no repositório | LGPD art. 37 e 38 | **ALTO** |
| L26 | Card "Premium — em breve" sem cobrança | SUMMARY.md:245 | CDC art. 30 e 37 (oferta vincula; não anunciar o que não existe com preço) | **BAIXO** [DECISÃO DO FUNDADOR] |

---

## 3. O que exige mudança no app (com arquivo)

Em ordem de prioridade. Nada disso foi alterado por mim; outros agentes são donos desses arquivos.

1. **Consentimento de adultos só pelo próprio adulto (L1, L2, L3, L11).**
   - `apps/api/src/services/consentService.ts` → `grantFamilyConsent`: recusar quando o alvo **não**
     for `child` (ou `dependent` menor). Para `elder`, `member`, `guardian` e `admin`, o único
     consentimento válido é o `user_consents` do próprio titular.
   - `apps/api/src/routes/family.ts:118-129`: **remover** a concessão automática para `elder`. Para
     `child`, substituir por um consentimento parental **explícito** (ver item 3).
   - `apps/api/src/services/locationService.ts:192-196`: uma revogação explícita do titular adulto
     deve vencer qualquer consentimento familiar. Para criança, ver a decisão L20.
   - `apps/api/src/services/familyService.ts:417` (`setMemberRole`) e a aprovação: mudar alguém
     para `child`/`elder` ou de `member` para um papel monitorado deve exigir **aceite do próprio
     membro** no aparelho dele, com texto explicando o que muda.
   - Criar a **revogação** do consentimento familiar (API + `app/consents.tsx`) para quem concedeu
     **e** para o titular, quando ele for adolescente ou adulto.
2. **Tela de aceite ao entrar na família ou na viagem (L3, L12, L15).** Na entrada
   (`app/join/*`, `pending-approval.tsx`, convite de viagem em `app/travel/invite`), mostrar: "Ao
   entrar, **[nomes]** verão sua localização **o tempo todo, mesmo com o app fechado**, além da
   bateria e dos seus alertas de SOS. Você pode desligar quando quiser em Ajustes → Consentimentos."
   Gravar `user_consents` com `Version` do texto aceito, como já faz `accept()`. Isso transforma
   o *default-on* do fundador em consentimento válido, sem mudar a experiência.
3. **Consentimento parental específico e em destaque (L5).** Quando o responsável aprova um membro
   como criança, abrir uma tela própria (não um botão genérico) com: declaração de que é pai, mãe
   ou responsável legal; lista do que será coletado (localização contínua, apps instalados, tempo de
   uso, regras de bloqueio, tarefas); confirmação com reautenticação (`confirmSensitive` já
   existe). Guardar a versão do texto, data e IP (a coluna `IpAddress` já existe em `family_consents`).
   **Recomendado [DECISÃO DO FUNDADOR]:** a conta da criança ser criada **a partir da conta do
   responsável** (código ou QR gerado por ele), em vez de a criança se cadastrar sozinha com e-mail.
4. **Idade no cadastro e aceite dos documentos (L4).** Em `app/(auth)/register.tsx`: data de
   nascimento (ou faixa etária); checkbox **não pré-marcado** "Li e aceito os Termos de Uso e a
   Política de Privacidade" com links para `wardyou.com/termos` e `wardyou.com/privacidade`.
   Menores de 18 anos não podem escolher "Sou responsável" no onboarding (`onboarding.tsx`).
   Gravar a aceitação (versão e data).
5. **Consentimento do idoso para dados de saúde (L6).** No primeiro uso do modo idoso, uma tela no
   aparelho **do idoso**: "Quem cuida de você vai poder cadastrar seus remédios e ver se você tomou.
   Você concorda?" Sem esse aceite, `PUT /elder/:id/medications` deve responder 403. O mesmo vale
   para o alerta de inatividade (`apps/api/src/scheduler.ts`).
6. **Exclusão de conta real (L7).** `privacyService.requestAccountDeletion`: executar a exclusão
   (ou anonimização) em até 15 dias, com confirmação por e-mail. Se ficar manual, **no mínimo**
   avisar o encarregado por e-mail e registrar um prazo. Página web `wardyou.com/excluir-conta`
   (exigência da Google Play). O responsável precisa conseguir excluir a conta da criança.
7. **Expurgo por prazo (L13).** Job de retenção (o `scheduler.ts` já existe) com os prazos da
   seção 7 da Política. Os backups do Postgres têm de entrar na conta: conferir a retenção
   configurada no Azure.
8. **Registro de acesso do Marco Civil (L14).** Guardar IP, porta de origem (quando houver) e
   data/hora com fuso de cada autenticação e renovação de token, por 6 meses, em tabela
   separada com acesso restrito. Não misturar com `audit_logs`, que o titular vê.
9. **Textos de permissão (L15).** `app.config.ts:109-112`: traduzir e dizer a verdade ("para que
   sua família veja onde você está, inclusive com o app fechado"). `pt.json:389` e equivalentes em
   en/es/fr: remover "durante viagens e emergências". Criar a **divulgação em destaque**
   (*prominent disclosure*) antes de pedir localização em segundo plano, exigida pela Google Play.
10. **Aviso de emergência (L16).** Na tela de SOS e no primeiro uso: "O SOS avisa sua família.
    Ele **não** chama a polícia nem o SAMU. Em perigo, ligue 190 (Polícia), 192 (SAMU) ou 193
    (Bombeiros)." Nos 4 idiomas; para en/es/fr os números mudam por país (ver seção 6).
11. **ECA Digital (L17).** Tela "O que meu responsável vê" no modo criança, com o texto de
    `aviso-crianca.md`, e a notificação persistente dizendo **quais** controles estão ativos
    ("Localização compartilhada · Limite de tela · Bloqueio de apps").
12. **Google Play (L10).** Manifesto: `<meta-data android:name="com.google.android.gms.isMonitoringTool" android:value="child_monitoring" />`,
    confirmando o nome exato na documentação da Play antes. Descrição da loja declarando o
    monitoramento. Avaliar com o agente de loja se o compartilhamento entre adultos fica no
    mesmo binário.
13. **Exportação completa (L18).** Incluir todas as tabelas em que o usuário é titular.
14. **Link para os documentos dentro do app** (Ajustes → Sobre → Termos e Privacidade).

---

## 4. O que o app FAZ e o que os documentos DIZEM

| Afirmação no documento antigo | Realidade no código | Status |
|---|---|---|
| "região *West Central US*" (`docs/PRIVACY.md:54-56`) | QA em `westus3` (CLAUDE.md, seção "Deployed API — QA"). Produção ainda não existe | **Divergente** |
| Localização capturada "quando você compartilha com a família/trajetos" (`PRIVACY.md:17-18`) | Rastreamento de presença 24 h com o app fechado, ligado por padrão (`presenceTrackingRules.ts`, `consentService.ts:50`) | **Divergente** |
| "a posição só é exposta a quem tem consentimento ativo — não há acesso 'por padrão'" (`PRIVACY.md:33-35`) | Há acesso **por padrão** (`DEFAULT_ON_TYPES`) | **Falso** |
| "Revogar consentimentos: desativar todas as permissões ativas" (`PRIVACY.md:68`) | O botão "Revogar todos" de fato revoga `user_consents` e `family_consents` (`privacyService.ts:61-68`). Já o toggle individual **não** revoga o familiar | Parcialmente verdadeiro |
| "Eliminar: solicitar a exclusão da conta (processada pela equipe)" | Grava só auditoria; não há equipe nem fila (`privacyService.ts:54-58`) | **Promessa sem processo** |
| "ver [...] quem acessou seus dados" (`PRIVACY.md:71`) | Não existe auditoria de visualização (`auditService.ts:7-38`) | **Falso** |
| "não há expurgo automático" (`PRIVACY.md:78-82`) | Correto, e é exatamente o problema L13 | Verdadeiro (mas inaceitável) |
| "consentimento específico e em destaque do responsável [...] exercido ao adicioná-la à família" (`PRIVACY.md:100-102`) | Concessão automática, sem tela, versão `auto-dependent-1` (`family.ts:118-129`) | **Não atende** ao art. 14, §1º |
| Operadores: só Azure e FCM (`PRIVACY.md:54-59`) | Também: Azure Communication Services (e-mail de redefinição, `lib/mailer.ts`), Google Sign-In (`routes/auth.ts:48-49`), Google Maps SDK no aparelho, geocodificação reversa do sistema (`services/location/locationService.ts:103`) | **Incompleto** |
| Acessibilidade "nada é enviado para fora do aparelho" (`strings.xml:3`) | Para **sites** é coerente com o SUMMARY (o host não é logado nem enviado). O uso de apps e a lista de apps instalados **são** enviados ao servidor, mas por outro mecanismo (`PACKAGE_USAGE_STATS`, `parentalService.ts:867`) | Coerente, mas precisa estar na Política |
| ElevenLabs | Usado só para **gerar um arquivo de áudio estático** durante o desenvolvimento; nenhuma chamada em tempo de execução *[verificado: nenhuma referência no código]*. **Não é operador de dados pessoais** | Não precisa constar como operador |
| Biometria | O app chama a biometria do sistema (`expo-local-authentication`); o WardYou não recebe a digital nem o rosto *[inferido do funcionamento da API do sistema]* | Declarar como "não coletamos" |

---

## 5. Análise por norma

### 5.1 LGPD (Lei 13.709/2018) — <https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm>

**Papéis.** O WardYou (empresa) é **controlador** dos dados tratados na plataforma. O responsável
que monitora o filho age, em regra, para fins particulares e familiares (art. 4º, I). Isso não tira
do WardYou as obrigações de controlador sobre a infraestrutura e o desenho do produto.

**Base legal por finalidade.** A tabela completa está na Política (seção 5). Pontos críticos:
- **Localização de adultos:** consentimento (art. 7º, I). Precisa ser livre, informado e inequívoco
  (art. 5º, XII), e o ônus da prova é do controlador (art. 8º, §2º). *Default-on* sem aceite não
  serve (L3).
- **Crianças (até 12 anos incompletos):** art. 14, §1º, consentimento específico e em destaque de
  pelo menos um dos pais ou do responsável legal. O controlador deve fazer "todos os esforços
  razoáveis" para verificar que quem consentiu é o responsável (art. 14, §5º). O **Enunciado CD/ANPD
  nº 1/2023** admite outras bases dos arts. 7º e 11, desde que prevaleça o melhor interesse
  [fonte secundária: Mayer Brown e Felsberg, abaixo]. Para um produto de **vigilância** de criança,
  recomendo manter o consentimento parental como base principal: é a mais defensável.
- **Adolescentes (12 a 17 anos):** o §1º do art. 14 fala em "criança". Para adolescentes vale o
  *caput* (melhor interesse) e o Enunciado 1/2023. Recomendação: consentimento do responsável **e**
  informação ao adolescente, que deve conseguir ver o que é compartilhado. O Código Civil trata
  como absolutamente incapaz quem tem menos de 16 anos (art. 3º) e como relativamente incapaz quem
  tem 16 ou 17 (art. 4º, I). O advogado deve dizer se o adolescente de 16 ou 17 anos precisa
  consentir junto.
- **Saúde do idoso (medicamentos, adesão, check-in, inatividade):** dado sensível (art. 5º, II).
  Base: consentimento específico e destacado **do titular** (art. 11, I). A proteção da vida
  (art. 11, II, "e") não cobre um cadastro de rotina de remédios. Se o idoso estiver sob curatela,
  a Lei 13.146/2015, art. 85, §1º, diz que a curatela **não alcança** o direito à privacidade nem à
  saúde, então nem o curador substitui o consentimento sem decisão judicial específica. **Ponto
  para o advogado.**
- **SOS (envio da posição no alerta):** execução de contrato (art. 7º, V), com reforço da proteção
  da vida (art. 7º, VII).
- **Registros de acesso:** cumprimento de obrigação legal (art. 7º, II, combinado com o Marco
  Civil, art. 15).

**Direitos do titular (art. 18) e prazos (art. 19).** Confirmação e acesso: formato simplificado
imediato, ou declaração completa em até **15 dias** (art. 19, II). O app oferece exportação parcial
(L18) e exclusão inexistente (L7). A revisão de decisão automatizada (art. 20) se aplica ao bloqueio
automático de apps; o canal deve ser o responsável **e** o encarregado.

**Encarregado (art. 41).** A Res. CD/ANPD 2/2022 dispensa o agente de pequeno porte de indicar
encarregado (art. 11), mas exige um canal de comunicação com o titular (art. 11, §1º). O tratamento
diferenciado **não** se aplica a quem faz tratamento de alto risco. Pelo art. 4º da mesma resolução,
é de alto risco o tratamento que reúne um critério geral, como larga escala ou afetar
significativamente direitos fundamentais, e um específico. Entre os específicos está o inciso II,
"d": "utilização de dados pessoais sensíveis ou de dados pessoais de crianças, de adolescentes e de
idosos". O WardYou cumpre o critério específico em todos os modos; o critério geral é provável
(localização contínua afeta direitos fundamentais). **Conclusão: nomeie um encarregado**, com
identidade e contato publicados no site (art. 41, §1º; Res. CD/ANPD 18/2024).
Fontes: <https://www.normasbrasil.com.br/norma/resolucao-2-2022_426801.html> (texto da Res. 2/2022).

**Transferência internacional (art. 33).** Os EUA não têm decisão de adequação da ANPD *[não
encontrei nenhuma; o advogado deve confirmar]*. O caminho prático é o das **cláusulas-padrão
contratuais** (art. 33, II, "b"; Res. CD/ANPD 19/2024, que deu 12 meses de adequação, encerrados em
agosto de 2025 segundo [fonte secundária: Mayer Brown]). Ações:
1. Verificar se os DPAs da Microsoft (Azure) e do Google (Firebase/Maps) incorporam as cláusulas-padrão
   da ANPD. Se não incorporarem, celebrar aditivo. *Não verifiquei os DPAs atuais.*
2. **[DECISÃO DO FUNDADOR]** Criar a produção em **Azure Brazil South**. Isso elimina a transferência
   para o grosso dos dados (banco e API). Push e Maps continuam passando pelo Google.
3. Informar a transferência na Política (feito na seção 11).
Fontes: <https://www.gov.br/anpd/pt-br/assuntos/assuntos-internacionais/international-affairs>,
<https://www.mayerbrown.com/pt/insights/publications/2025/08/end-of-grace-period-implementation-of-brazils-standard-contractual-clauses-in-international-transfers-of-personal-data>.

**Incidentes (art. 48).** A Res. CD/ANPD 15/2024 fixa **3 dias úteis** para comunicar à ANPD e aos
titulares um incidente que possa gerar risco ou dano relevante; o prazo é em dobro para agente de
pequeno porte [fonte secundária: Machado Meyer e Mattos Filho]. É preciso um plano de resposta a
incidentes escrito. Fonte: <https://www.mattosfilho.com.br/unico/regulamento-incidente-seguranca/>.

**RIPD e registro (arts. 37 e 38).** Com dados de crianças, de saúde e localização contínua, a ANPD
pode exigir o RIPD. Faça antes do lançamento.

**Sanções (art. 52):** advertência, multa de até 2% do faturamento no Brasil limitada a R$ 50
milhões por infração, publicização, bloqueio e eliminação dos dados, entre outras.

### 5.2 ECA Digital (Lei 15.211/2025) — <https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/L15211.htm>

**Status em 2026-12-06:** **em vigor desde 17/03/2026.** A data consta do art. 41-A, incluído pela
Lei 15.352/2026. A redação anterior, dada pela MP 1.319/2025, previa vigência seis meses após a
publicação. A lei foi regulamentada pelo **Decreto 12.880/2026**
(<https://legis.senado.leg.br/norma/42908005>), **cujo conteúdo não li**. A fiscalização é da
**ANPD**, designada autoridade administrativa autônoma (Decreto 12.622/2025) e transformada em agência
reguladora pela Lei 15.352/2026 [fonte secundária: <https://teletime.com.br/26/02/2026/lei-que-torna-anpd-agencia-e-fixa-vigencia-do-eca-digital-e-sancionada/>;
página oficial: <https://www.gov.br/anpd/pt-br/assuntos/eca-digital/eca-digital-english>].

Leitura do texto compilado no Planalto em 2026-12-06. **O advogado deve conferir os incisos**, porque
a ferramenta que usei resume o texto e não garante transcrição literal:

| Dispositivo | Conteúdo | Impacto no WardYou |
|---|---|---|
| Art. 1º | Aplica-se a produtos de TI **direcionados** a crianças e adolescentes ou **de acesso provável** por eles | Aplica-se: o app tem modo criança |
| Art. 2º | Define "produto ou serviço de monitoramento infantil": serviço de TI "destinado ao acompanhamento, por pais ou responsáveis legais" | **O WardYou é um deles** |
| Art. 4º | Princípios, entre eles melhor interesse e respeito à autonomia progressiva | Base para a decisão L20 e para tratar adolescentes de outro modo |
| Art. 7º | Configuração padrão no nível mais protetivo de privacidade | Padrões do modo criança |
| Art. 17 | Ferramentas de supervisão parental acessíveis; **aviso claro e visível quando ativas, indicando os controles aplicados** (inciso III); padrões no mais alto nível de proteção, incluindo restringir o compartilhamento de geolocalização (§4º) | L17. O §4º fala de geolocalização com **terceiros**; compartilhar com o próprio responsável é a função de supervisão. **Peça ao advogado para confirmar essa leitura** |
| Art. 18 | Funções mínimas de supervisão, com informações em português; vedação de interface que enfraqueça as salvaguardas (§2º) | O app já tem a maior parte. Os artigos sobre compras e contatos não se aplicam enquanto não houver chat nem compras |
| **Art. 19** | Produtos de monitoramento infantil devem garantir a integridade dos dados e ter **mecanismos que informem crianças e adolescentes, em linguagem apropriada, sobre o monitoramento**; o desenvolvimento e o uso devem seguir o melhor interesse | **Obrigação direta.** Atendida por `aviso-crianca.md` + tela no app (item 11 da seção 3) |
| Arts. 22 e 26 | Vedado o perfilamento de crianças e adolescentes para publicidade | O WardYou não faz publicidade. Manter assim e dizer isso na Política |
| Art. 24 | Contas de até 16 anos vinculadas a um responsável, **em redes sociais** | Não é rede social, mas o WardYou já vincula a conta da criança ao responsável: bom sinal |
| Art. 35 | Sanções: advertência; multa de até 10% do faturamento no Brasil ou, sem faturamento, de R$ 10 a R$ 1.000 por usuário cadastrado, limitada a R$ 50 milhões por infração; suspensão e proibição por ordem judicial | — |
| Art. 40 | Representante legal no Brasil | Se a empresa for brasileira, é ela mesma. Preencher nos documentos |

### 5.3 CDC (Lei 8.078/1990) — <https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm>

- **Informação clara** (art. 6º, III; art. 31): limites do SOS, do antifurto e do bloqueio
  (contornável, depende da acessibilidade e do fabricante).
- **Cláusulas abusivas** (art. 51, I; art. 25): **não é possível exonerar** o fornecedor por vício
  ou defeito do serviço com consumidor pessoa física. O Termo foi escrito para **descrever os limites
  técnicos** do serviço, não para excluir responsabilidade. O advogado deve calibrar a redação.
- **Direito de arrependimento** (art. 49): 7 dias para contratação fora do estabelecimento comercial,
  o que inclui assinatura no app. O Decreto 7.962/2013 (art. 5º) exige que o arrependimento possa
  ser exercido pelo mesmo meio da contratação e que o fornecedor informe as lojas para estorno.
  Cobrança via Google Play ou App Store não afasta o CDC: o WardYou continua responsável perante o
  consumidor brasileiro *[inferido; confirmar com o advogado como compatibilizar com as políticas de
  reembolso das lojas]*.
- **Identificação do fornecedor no site** (Decreto 7.962/2013, art. 2º): razão social, CNPJ,
  endereço físico e eletrônico. <https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2013/decreto/d7962.htm>
- **Foro:** o consumidor pode demandar no próprio domicílio (art. 101, I). Cláusula de foro que o
  prejudique é abusiva. O Termo elege o domicílio do consumidor.
- **Oferta vincula** (art. 30): o card "Premium" com preço ou benefício anunciado e não entregue gera
  risco. Enquanto não houver cobrança, manter "em breve", sem preço.

### 5.4 Marco Civil da Internet (Lei 12.965/2014) — <https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2014/lei/l12965.htm>

- **Art. 15:** o provedor de aplicações constituído como pessoa jurídica, com atividade organizada,
  profissional e com fins econômicos, **deve** guardar os registros de acesso a aplicações (data e
  hora de uso a partir de um IP, art. 5º, VIII) por **6 meses**, sob sigilo e em ambiente seguro.
  O WardYou **não guarda** (L14).
- **Art. 7º, VIII e X:** informações claras sobre coleta e uso; exclusão definitiva dos dados ao fim
  da relação, ressalvada a guarda obrigatória. Reforça L7.
- O Decreto 8.771/2016 detalha os padrões de segurança dos registros. *Não li o texto atual
  nesta análise.*

### 5.5 Outras normas relevantes para os riscos do produto

- **Código Penal, art. 147-A (perseguição, incluído pela Lei 14.132/2021)** e **art. 154-A (invasão
  de dispositivo informático)**: usar o WardYou para vigiar um adulto sem consentimento pode
  configurar crime. Isso está nos Termos como uso proibido, com exemplos.
- **Lei Maria da Penha (Lei 11.340/2006):** a violência psicológica inclui vigilância constante e
  controle (art. 7º, II). *Confirme a redação atual do inciso; não reli o texto.* Por isso a
  Política e os Termos apontam o **Ligue 180**.
- **Estatuto da Pessoa Idosa (Lei 10.741/2003), art. 10:** direito à liberdade, ao respeito e à
  preservação da autonomia. O modo idoso precisa ser **serviço ao idoso**, não vigilância sobre ele.

---

## 6. Riscos específicos do produto

| Risco | Análise | Recomendação |
|---|---|---|
| **Monitoramento de adultos / stalkerware / violência doméstica** | É o maior risco jurídico e reputacional. Hoje um parceiro pode: (a) aprovar o outro como "membro" e conceder localização em nome dele; (b) mudar o papel para "criança" e, com acesso físico ao aparelho, ligar acessibilidade e Device Admin, que **impede desinstalar** (`protection-setup.tsx:58-82`). A Play proíbe isso expressamente | L1/L2 no produto; Termos com proibição expressa; canal de denúncia; texto no app para quem é monitorado ("Você está compartilhando com: X, Y. Desligar"). Considerar avisar o titular de forma periódica, como faz o Google Maps |
| **Adolescentes** | Autonomia progressiva (ECA Digital art. 4º). Um adolescente de 16 anos com o mesmo tratamento de uma criança de 7 é desproporcional | [DECISÃO DO FUNDADOR] perfis por faixa etária. Adolescente sempre vê o que é compartilhado e recebe aviso quando uma regra muda |
| **Consentimento de viagem inexistente** (L12) | Viajante pode nem ser da família. Entrar pelo convite é um ato positivo, mas sem informação adequada (art. 9º, §1º) | Tela de aceite no convite de viagem, com prazo: o compartilhamento termina quando a viagem termina |
| **Consentimento em nome de outro sem revogação** (L11) | Viola o direito de revogar (art. 8º, §5º) e a tela mente ("desligado") | Revogação para quem concedeu e para o titular adolescente ou adulto |
| **Criança desligar a própria localização** (L20) | Juridicamente não é um bloqueio. É decisão de produto entre autonomia e proteção | [DECISÃO DO FUNDADOR]. Sugestão: abaixo de 12 anos, só o responsável desliga; de 12 a 17, o adolescente pode pausar e o responsável é avisado (`notifyLocationSharingChange` já avisa) |
| **Voz do ElevenLabs** (L21) | Pelos termos do ElevenLabs, o plano gratuito não tem licença comercial e exige atribuição; o pago permite uso comercial, inclusive depois de cancelar o plano, nos termos do contrato [fonte: <https://help.elevenlabs.io/hc/en-us/articles/13313564601361>]. A voz "Adam" é de biblioteca, não um clone de pessoa real *[inferido do nome; confirmar]* | Confirmar o plano na data da geração e guardar o comprovante. Se foi no plano gratuito, **gerar de novo num plano pago antes do lançamento** |
| **SOS** | Não é serviço de emergência; pode falhar (rede, bateria, MIUI); expira em 6 h; o responsável não consegue dizer "vi". Risco de alegação de defeito do serviço (CDC art. 14) se a falha decorrer do app | Aviso em destaque (L16); Termos seção 9; nunca usar marketing como "garante sua segurança" |
| **Antifurto** | Sirene em volume máximo em local público; falso positivo (o aparelho cai); a frase afirma coisas que podem não ser verdade (L22); trava de tela | Termos seção 10. Trocar a frase por algo sempre verdadeiro ("Este aparelho tem proteção antifurto. O dono pode ser avisado.") [DECISÃO DO FUNDADOR] |
| **Dados de saúde no modo idoso** | Ver L6. Também: lembrete de remédio **não é orientação médica** | Consentimento do idoso; Termos seção 12 |
| **Exclusão e portabilidade** | L7, L18 | Itens 6 e 13 da seção 3 |
| **Logs de auditoria** | Bons para segurança. Riscos: (a) retenção indefinida; (b) o titular só vê as **próprias** ações; (c) mascaramento de coordenadas declarado no `PRIVACY.md` antigo e não auditado por mim | Prazo de 2 anos [DECISÃO]; não prometer "quem acessou" enquanto não existir |

### Fora do Brasil (locales en/es/fr)

**Recomendação: lançar só no Brasil** (restringir países na Play Console) até haver avaliação
própria. Os idiomas en/es/fr podem continuar no app para brasileiros e estrangeiros residentes.

- **EUA — COPPA.** Regra emendada publicada em 22/04/2025, vigente desde 23/06/2025, com
  cumprimento obrigatório desde **22/04/2026**
  (<https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule>).
  Para menores de 13 anos: consentimento parental **verificável** (um checkbox não basta), política
  escrita de retenção, consentimento separado para divulgação a terceiros e programa de segurança.
  Há também leis estaduais (Califórnia e outras) que não avaliei.
- **UE — GDPR.** Art. 8º: idade de consentimento digital de 16 anos, que os Estados podem baixar até
  13. Art. 9º: saúde é categoria especial. Art. 27: representante na UE. Art. 35: DPIA obrigatória
  para monitoramento sistemático. Arts. 44 e seguintes: transferências. O "GDPR-K" é o conjunto art.
  8º + considerando 38 + códigos nacionais (no Reino Unido, o *Children's Code* do ICO). Fonte:
  <https://eur-lex.europa.eu/eli/reg/2016/679/oj>.
- **Números de emergência** diferem por país (911, 112): o aviso de SOS teria de ser localizado
  por país, não só por idioma.

---

## 7. O que exige advogado humano inscrito na OAB

Eu **não substituo** parecer jurídico. Precisam de advogado, nesta ordem:

1. Revisar e assinar os **Termos de Uso** e a **Política de Privacidade** (rascunhos desta entrega).
2. Parecer sobre a **base legal para adolescentes** e sobre a necessidade de o adolescente de 16 ou
   17 anos consentir junto com o responsável.
3. Parecer sobre **idoso com declínio cognitivo e curatela** (Lei 13.146/2015, art. 85) no modo
   idoso.
4. Leitura do **Decreto 12.880/2026** e das orientações da ANPD sobre o ECA Digital, para confirmar
   se o WardYou tem obrigações além das listadas aqui. **Eu não li o decreto.**
5. Confirmação de que o **art. 17, §4º do ECA Digital** ("restringir o compartilhamento de
   geolocalização" por padrão) não conflita com o compartilhamento com o responsável.
6. **Transferência internacional:** conferir os DPAs da Microsoft e do Google contra a Res. CD/ANPD
   19/2024 e redigir os aditivos.
7. **Limitação de responsabilidade** compatível com o CDC (SOS, antifurto, bloqueio).
8. **Direito de arrependimento** com cobrança pelas lojas.
9. Constituição societária, CNPJ, **representante legal** (ECA Digital art. 40) e o ato formal de
   nomeação do encarregado (Res. CD/ANPD 18/2024).
10. Revisão do **RIPD**.

---

## 8. Checklist antes do lançamento

**Empresa e governança**
- [ ] Razão social, CNPJ e endereço definidos e preenchidos nos documentos e no rodapé do site
- [ ] Encarregado nomeado por ato formal; nome e e-mail publicados em `wardyou.com/privacidade`
- [ ] Caixa `privacidade@wardyou.com` [PREENCHER] monitorada, com prazo interno de 15 dias
- [ ] Registro das operações de tratamento (art. 37)
- [ ] **RIPD** cobrindo localização contínua, crianças, idosos e saúde, revisado pelo advogado
- [ ] Plano de resposta a incidentes (3 dias úteis; Res. CD/ANPD 15/2024)
- [ ] Contratos e DPAs com operadores: Microsoft (Azure, ACS), Google (Firebase, Maps, Sign-In), Apple (se houver iOS)
- [ ] Instrumento de transferência internacional (cláusulas-padrão da ANPD) **ou** produção em Brazil South
- [ ] Comprovante de licença comercial da voz do ElevenLabs
- [ ] Parecer do advogado assinado

**Produto (bloqueadores)**
- [ ] L1/L2: consentimento de adulto só pelo próprio adulto; troca de papel com aceite
- [ ] L3/L15: tela de aceite ao entrar na família, com o texto verdadeiro ("o tempo todo")
- [ ] L4: idade + aceite de Termos e Política no cadastro + links dentro do app
- [ ] L5: consentimento parental específico e em destaque, com reautenticação e versão gravada
- [ ] L6: consentimento do idoso para medicamentos e inatividade
- [ ] L7: exclusão de conta que exclui (no app **e** em `wardyou.com/excluir-conta`)
- [ ] L10: `isMonitoringTool` + declaração na Play + revisão do desenho para adultos

**Produto (altos)**
- [ ] L11 revogação de consentimento familiar · L12 aceite de viagem · L13 expurgo · L14 registro de IP · L16 aviso 190/192/193 · L17 tela "o que meu responsável vê" + notificação com os controles ativos

**Lojas**
- [ ] URL da Política na Play Console e na App Store
- [ ] Formulário de Segurança dos Dados (Data Safety) coerente com a tabela da Política
- [ ] Declaração de localização em segundo plano, de AccessibilityService, de `QUERY_ALL_PACKAGES`, de `USE_FULL_SCREEN_INTENT` e de Device Admin. *Não li as políticas específicas de cada uma; o agente de loja deve conferir.*
- [ ] Distribuição restrita ao Brasil

---

## 9. Fontes consultadas (2026-12-06)

Primárias:
- LGPD: <https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm>
- ECA Digital (texto compilado): <https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/L15211.htm>
- Decreto 12.880/2026 (só confirmei a existência): <https://legis.senado.leg.br/norma/42908005>
- ANPD, ECA Digital: <https://www.gov.br/anpd/pt-br/assuntos/eca-digital/eca-digital-english>
- Res. CD/ANPD 2/2022: <https://www.normasbrasil.com.br/norma/resolucao-2-2022_426801.html>
- ANPD, transferência internacional: <https://www.gov.br/anpd/pt-br/assuntos/assuntos-internacionais/international-affairs>
- CDC: <https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm>
- Decreto 7.962/2013: <https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2013/decreto/d7962.htm>
- Marco Civil: <https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2014/lei/l12965.htm>
- COPPA (regra emendada): <https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule>
- GDPR: <https://eur-lex.europa.eu/eli/reg/2016/679/oj>
- Google Play, políticas sobre malware e *stalkerware*: <https://support.google.com/googleplay/android-developer/answer/9888380?hl=en>
- Google Play, flag `isMonitoringTool`: <https://support.google.com/googleplay/android-developer/answer/12955211?hl=en>
- ElevenLabs, uso comercial: <https://help.elevenlabs.io/hc/en-us/articles/13313564601361>

Secundárias (usadas só onde dito):
- Vigência do ECA Digital: <https://www.machadomeyer.com.br/pt/inteligencia-juridica/publicacoes-ij/direito-digital/estatuto-digital-da-crianca-e-do-adolescente-lei-n-15-211-2025-entra-em-vigor-em-17-de-marco-de-2026>
- ANPD como agência: <https://teletime.com.br/26/02/2026/lei-que-torna-anpd-agencia-e-fixa-vigencia-do-eca-digital-e-sancionada/>
- Enunciado CD/ANPD 1/2023: <https://www.mayerbrown.com/pt/insights/publications/2023/05/brazilian-anpd-publishes-statement-on-youth-data-processing>, <https://www.felsberg.com.br/importante-anpd-publica-enunciado-sobre-o-tratamento-de-dados-pessoais-de-criancas-e-adolescentes/>
- Cláusulas-padrão, fim do prazo: <https://www.mayerbrown.com/pt/insights/publications/2025/08/end-of-grace-period-implementation-of-brazils-standard-contractual-clauses-in-international-transfers-of-personal-data>
- Res. CD/ANPD 15/2024: <https://www.mattosfilho.com.br/unico/regulamento-incidente-seguranca/>

**Não verifiquei:** o texto do Decreto 12.880/2026; o texto da Res. CD/ANPD 18/2024; o teor atual dos
DPAs da Microsoft e do Google; o inciso exato da Lei Maria da Penha; as políticas específicas da
Play para Accessibility, `QUERY_ALL_PACKAGES`, `USE_FULL_SCREEN_INTENT` e localização em segundo plano.
