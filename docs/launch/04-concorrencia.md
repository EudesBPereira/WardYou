# 04 — Concorrência, posicionamento e preço (pré-lançamento Brasil)

> Autor: analista de produto e concorrência. Data da pesquisa: **2026-12-06**.
> Atualiza a matriz de 2026-07 de `docs/ARQUITETURA-AGENTES.md` §2 (não a repete).
> Convenção: todo número traz **data + URL**. "Não confirmado" = tentei e não consegui fonte primária.
> Itens marcados **[DECISÃO DO FUNDADOR]** não devem ser implementados nem publicados sem aval.
> Itens marcados **[CONFIRMAR]** dependem de verificação técnica/jurídica interna antes de virar texto público.

---

## 1. Resumo executivo

1. **O mercado brasileiro tem um teto de preço claro: ~R$ 20/mês ou ~R$ 100–120/ano.** Kids360 cobra R$ 19,90/mês e R$ 119/ano (R$ 9,99/mês) na própria tela de planos (screenshot `kids360/chosse-plan.jpeg`, 2026-06-08), com oferta "65% off" de R$ 89,90/ano e contagem regressiva de 24h (`kids360/active-allfeatures.jpeg`). Life360 Gold custa R$ 19,90/mês (Mobile Time, 2026-05-25). O Family Link é grátis e é o piso psicológico de "controle parental".
2. **A categoria inteira é mal avaliada onde importa: confiança.** Trustpilot (consultado em 2026-12-06): Life360 **1,6/5** (341 av.), Findmykids **2,3/5** (513), Qustodio **2,4/5** (736), Kids360 **3,5-3,7/5** (285). Os padrões se repetem: suporte só por chatbot, cobrança que continua depois de cancelar, bloqueio que não segura, localização imprecisa. Ver §5.
3. **Kids360 é o concorrente a vencer no Brasil** (nota 4,6 na App Store BR com 4,2 mil avaliações, 2026-12-06). Mas ele exige **dois apps + código de pareamento**, tem **plano grátis só "informativo"** (o limite diário avisa e não bloqueia — help do próprio Kids360, citado por Gardion, 2026-12-06), não tem SOS, nem elder care, nem antifurto, e a reputação de cobrança é ruim.
4. **Houve uma mudança estrutural que ninguém no mercado está explorando: o ECA Digital (Lei 15.211/2025) está em vigor desde 17/03/2026.** Exige mecanismos de supervisão parental acessíveis e em português, aferição de idade que não seja só autodeclaração, e proíbe publicidade direcionada a menores de 18 e perfilamento para anúncio (Agência Senado, 2026-03-17/20). O site do Kids360 não menciona LGPD nem ECA Digital (varredura de 2026-12-06). **Quem se apresentar como "feito para o ECA Digital e a LGPD" tem um argumento de confiança que o líder não usa.** Exige revisão jurídica antes de publicar (§9).
5. **O WardYou não compete em "mais um controle parental".** Compete como **o app da família inteira** (mapa + SOS + trajetos + controle parental + idosos + antifurto) em **um app só, com papéis**. Nenhum concorrente pesquisado cobre idosos nem SOS silencioso + antifurto falado no mesmo produto.
6. **O maior risco comercial não é feature faltando — é o bloqueio ainda não provado em aparelho real** (SUMMARY.md, seção "PARQUEADO": redirecionamento de sites burla a regra; kick-out de apps não validado). É exatamente a queixa nº 1 de todos os concorrentes. Se o WardYou vender "controle parental" e o bloqueio falhar, repete o problema da categoria. Recomendação: **vender no lançamento o que está provado (mapa, SOS, trajeto, antifurto, tempo de tela/horário de dormir/tarefas) e tratar bloqueio de sites como "beta" até validar** (§8.3).
7. **Proposta de preço (marcada [DECISÃO DO FUNDADOR], §8.5):** grátis de verdade para segurança (mapa, SOS, antifurto, 1 criança com limites informativos); **WardYou Família a R$ 14,90/mês ou R$ 99,90/ano, por família (não por criança), com teste de 7 dias sem pegadinha**. Fica abaixo do Kids360 (R$ 119/ano) e da média do mercado, e com cobrança "limpa" como argumento.

---

## 2. Método e limites desta pesquisa

- Fontes: páginas oficiais, App Store Brasil (valores em R$ e notas), Trustpilot, imprensa brasileira, e os 31 screenshots em `kids360/`. As ferramentas de busca bloquearam (HTTP 403) `life360.com`, `bark.us` e `play.google.com` (a página da Play Store só devolve o título). **Nota da Play Store por concorrente: não confirmada diretamente**; uso App Store BR (confirmada) e agregadores (rotulados).
- **Reclame Aqui:** não achei página de Kids360, Qustodio, Life360 nem FamiSafe nas buscas de 2026-12-06 (resultados eram de empresas homônimas, ex.: PlayKids). Não afirmo nada sobre Reclame Aqui. Recomendo o fundador checar manualmente `reclameaqui.com.br` por "Kids360" e "Qustodio".
- **Reddit:** a busca não devolveu threads. As reclamações vêm de Trustpilot, avaliações da App Store BR e Justuseapp. Reclamações de blogs de concorrentes (AirDroid, FlashGet, Gardion, Wondershare) estão sinalizadas como **fonte interessada**.
- **Findmykids x Kids360 "mesma empresa":** **não confirmado** em fonte. O que consta: Kids360 e Alli360 pertencem à MINDCARE LAB LTD, Limassol, Chipre (Internet Matters / europeanpurpose.com, 2026-12-06); o Findmykids lista endereço em Nicósia, Chipre, e e-mail `info@findmykids.org` (findmykids.org, 2026-12-06). Ambos Chipre, produtos de perfil parecido; vínculo societário não demonstrado.
- Preços de loja variam por SKU e por ciclo (a App Store BR lista vários SKUs antigos por app). Quando duas fontes divergem, as duas estão na tabela.

---

## 3. Perfis (proposta de valor, features, nota, preço, 5 reclamações)

### 3.1 Kids360 + Alli360 (MINDCARE LAB LTD) — o concorrente direto

- **Proposta de valor:** "limitar tela com tarefas": o filho **ganha tempo** fazendo tarefas educativas/exercícios; pais limitam por app, agendam sono/estudo, veem localização e histórico. Mensagem do site: "Mais de 1 milhão" de pais, "2,5x menos tempo de tela", nota 4,6 App Store e 4,7 Google Play, "mais de 100 mil avaliações" (kids360.app/pt, 2026-12-06; **números autodeclarados**).
- **Features (site + App Store BR + screenshots):** limite diário por app e por "entretenimento" (jogos/vídeo/redes), horário de sono/estudo, bloqueio de apps, "Sempre liberados / Sempre bloqueados", bloquear instalação de novos apps, localização em tempo real + bateria + "Silent" (modo silencioso do aparelho do filho), histórico de navegação e de YouTube, **Sinal Alto** (toca o aparelho do filho mesmo sem atender), tarefas (lógica, matemática, memória, **exercícios por câmera: pular, agachar**, passos), convite de segundo adulto, PIN. App Store BR: "limites diários, horários programados, controle de aplicativos, jogos e redes sociais; tempo extra por tarefas educativas ou exercícios físicos reconhecidos pela câmera; localização em tempo real, relatórios de uso e filtros de sites". Exige **Kids360 no pai + Alli360 no filho**; no iOS do filho os recursos são reduzidos (reclamações em Justuseapp).
- **Preço no Brasil (confirmado por screenshot Android de 2026-06-08 e App Store BR 2026-12-06):** ver §4. **Teste grátis:** 7 dias no Reino Unido (Internet Matters, 2026-12-06); no Brasil **não confirmado**.
- **Nota:** App Store BR **4,6 (4,2 mil avaliações)** (apps.apple.com/BR/app/id1596059191, 2026-12-06). Trustpilot **3,5-3,7/5, 285 av.**, 45% 5 estrelas e 33% 1 estrela (ca.trustpilot.com/review/kids360.app, 2026-12-06). Play Store: **não confirmada**; agregadores divergem (4,4-4,5; 205.832 av. segundo grand-screen.com; 5,9 a 9,2 milhões de instalações) — usar só como ordem de grandeza.
- **5 reclamações mais comuns:**
  1. **Suporte só por chatbot / e-mail sem solução** (Trustpilot; App Store BR; Justuseapp).
  2. **Cobrança indevida, anual cobrado sem autorização ou valor diferente, cobrança após cancelar trial** (App Store BR; Justuseapp; sikayetvar.com em turco).
  3. **Localização imprecisa/erros** (Trustpilot).
  4. **Bloqueios inesperados / bloqueia o celular inteiro e não só os apps** ("Family Link é melhor", App Store BR); filho não consegue desinstalar... e o pai também não, por causa do Device Admin (Justuseapp; Gardion — fonte interessada).
  5. **Instalação trava no aparelho do filho; falhas no iPhone; "não deixa escolher quais apps bloquear" no iOS** (Justuseapp; Trustpilot).
  - Outras: conflito de confiança pai-filho (adolescente de 11 anos no App Store BR); limite do plano grátis é só informativo.

### 3.2 Findmykids (Chipre) — app de localização + relógio GPS

- **Proposta:** localizar a criança, ouvir o ambiente ("Sound Around"), "Super Signal" (alerta sonoro mesmo no silencioso), SOS, alertas de lugar, histórico, estatísticas de apps, bloqueio de ligações indesejadas, "Family Circles". Vende também **relógio GPS infantil** (findmykids.org, 2026-12-06).
- **Preço (USD, anual selecionado, 2026-12-06):** Basic US$ 0; Care US$ 29,09/ano; Plus US$ 49,99/ano (controle de apps, filtro de chamadas, proteção contra remoção). **Preço em R$: não confirmado** (o site está só em inglês nesta consulta).
- **Prova social declarada:** 4,7 com ~1 milhão de avaliações; 3,4 milhões de pais por mês; 180 países; "82% dos pais se preocupam menos (pesquisa com 8.400 usuários)"; mídia BBC, Vanity Fair, The Sun, Mirror (findmykids.org, 2026-12-06; autodeclarado).
- **Trustpilot:** **2,3/5, 513 av.**, 38% 1 estrela (trustpilot.com/review/findmykids.org, 2026-12-06). **Reclamações:** (1) localização lenta/errada/"para de atualizar"; (2) falhas e login; (3) suporte = chatbot de IA, e-mail sem resposta; (4) cobrança após cancelamento, dificuldade de reembolso; (5) **upsell e anúncios agressivos**.

### 3.3 Life360 — o mapa familiar global

- **Proposta:** "Circles" de localização, alertas de lugar, SOS, relatório de direção, detecção de acidente, bateria dos membros. **Não é controle parental** (não gerencia apps nem restringe uso — Mobile Time, 2026-05-25).
- **Escala:** ~96 milhões de usuários ativos por mês, 180+ países (Mobile Time, 2026-05-25).
- **Preço BR:** Silver R$ 15,90 e Gold R$ 19,90 (App Store BR, 2026-12-06); Gold R$ 19,90/mês (Mobile Time, 2026-05-25). Grátis: 2 alertas de lugar. No EUA: Gold US$ 14,99/mês ou US$ 99,99/ano, Platinum US$ 24,99/mês (life360.com/plans-pricing via busca, 2026-12-06; **não é preço BR**). Platinum em R$: **não confirmado**. Tags de rastreio **não são vendidas no Brasil** pelo app (Mobile Time, 2026-05-25).
- **Nota:** App Store BR **4,9 (≈260 mil)** (apps.apple.com/BR/app/id384830320, 2026-12-06). Trustpilot **1,6/5, 341 av., 71% 1 estrela** (2026-12-06; a própria página diz que a empresa não convida clientes a avaliar). Play Store: **não confirmada**.
- **5 reclamações:** (1) localização imprecisa/atrasada (testador brasileiro: viagens curtas de <200 m perto de casa são detectadas tarde ou nunca — Mobile Time, 2026-05-25); (2) notificações excessivas que não se desligam; (3) suporte ineficiente; (4) bugs de login e confusão com o app Tile; (5) cobrança: aumento de preço no meio do ciclo, dificuldade de cancelar. Contexto de privacidade: histórico público de acusações de venda de dados de localização (The Markup, citado em greenmatters.com, 2026-12-06 — **alegação não verificada em fonte primária**) e rótulo da App Store BR mostra localização usada para publicidade de terceiros.

### 3.4 Google Family Link — o piso gratuito

- **Proposta:** limites diários, horário escolar/de descanso, limite por app, aprovação de instalação, filtros nos serviços Google (Chrome, Play, YouTube, Pesquisa), mapa com alertas de chegada/saída, toque no dispositivo, bateria (families.google/intl/pt-BR/familylink, 2026-12-06). **Grátis.**
- **Nota:** App Store BR **4,7 (≈169 mil)** (apps.apple.com/BR/app/id1150085200, 2026-12-06).
- **Limites conhecidos:** no iOS o filho só tem supervisão parcial; se a criança navega logada pela web, limites de tela/localização/restrição de site **não funcionam** (central de ajuda do Google); contabilização ruim com mais de um aparelho e falhas de sincronização (guia da AirDroid — **fonte interessada**); reclamações éticas de "invasão de privacidade" nas avaliações da App Store.
- **Implicação:** qualquer plano pago precisa entregar claramente **mais** que o Family Link; o que fica de graça no WardYou precisa ser **melhor ou diferente** (SOS, idosos, antifurto, tarefas), não só "limite de tela".

### 3.5 Qustodio (Qoria) — o mais "completo" em monitoramento

- **Proposta:** filtro web, limites, monitoramento de redes sociais/WhatsApp/chamadas/SMS (Android), alertas de voz em jogos, "App insights", localizador com alertas, relatórios diários/semanais. Site: **9 milhões de famílias**, **4 bilhões de ameaças evitadas**, **4,3 estrelas**; prêmios Mom's Choice 2025 e PTPA; selo Internet Matters 2025 (qustodio.com/pt-br, 2026-12-06; **autodeclarado**).
- **Preço BR (site, 2026-12-06):** grátis para 1 aparelho; **Basic R$ 84,95/ano** (até 5 aparelhos); **Complete R$ 149,95/ano** (ilimitado); garantia de 30 dias. **A App Store BR mostra valores bem mais altos para os mesmos planos** (Basic R$ 199,90/ano; Complete R$ 349,90/ano — 2026-12-06): a taxa e o repasse da loja encarecem a assinatura.
- **Nota:** App Store BR **4,4 (≈2,4 mil)** (2026-12-06). Trustpilot **2,4/5, 736 av., 47% 1 estrela** (2026-12-06).
- **5 reclamações:** (1) app com problemas de instalação/funcionamento entre plataformas; (2) configuração confusa com vários filhos/aparelhos; (3) alertas falsos, localização inconsistente, **criança contorna bloqueio (VPN)** (AirDroid, fonte interessada); (4) suporte lento/pouco resolutivo; (5) planos anuais, **dificuldade de cancelar e reembolsar**; na App Store BR, queixa de preço promocional cobrado ~3x.

### 3.6 FamiSafe (Wondershare)

- **Proposta:** pacote cheio: localização, geofence, relatório de atividade, tempo de tela, bloqueio de app e web, YouTube, **detecção de conteúdo explícito em redes sociais/SMS e de fotos suspeitas na galeria**; iOS, Android, Windows, Mac, Kindle; 7 dias de garantia (famisafe.wondershare.com/br/pricing-plan.html, 2026-12-06).
- **Preço BR (site, 2026-12-06):** anual R$ 239,99 (R$ 19,99/mês equivalente, até 10 aparelhos); trimestral R$ 79,99; mensal R$ 39,99 (a página tem inconsistência interna). **App Store BR (2026-12-06):** anual R$ 499,90, mensal R$ 79,90, semanal R$ 59,90 — fonte de queixas de "preço".
- **Nota:** App Store BR **4,5 (≈1,6 mil)** (2026-12-06). A Wondershare declara 4,9 e "25 mil+" na Play Store (autodeclarado).
- **Reclamações (App Store BR):** bloqueio que o pai não consegue remover; não consegue desinstalar; som ambiente que falha; arrependimento com anual.

### 3.7 AirDroid Parental Control

- **Preço:** site US$ 9,99/mês, US$ 19,99/trimestre, US$ 59,99/ano (airdroid.com/pt/pricing, via busca, 2026-12-06); **App Store BR:** mensal R$ 49,90, trimestral R$ 99,90, anual **R$ 299,90** (2026-12-06; duplicidades na listagem). Nota/avaliações: **não confirmadas**. iPhone do filho com recursos mais limitados (declarado pela própria empresa).

### 3.8 Bark

- **Não opera no Brasil** (artigo em português de junho de 2026 citado em busca; **sem fonte oficial** — tratar como "indisponível, provável"). Preço nos EUA: Jr. US$ 5/mês ou US$ 49/ano; Premium US$ 14/mês ou US$ 99/ano; 7 dias de teste (bark.us, via busca, 2026-12-06). Core: monitoramento de mensagens/e-mail/30+ apps com IA. **Preço em R$: não existe.** Útil só como referência da categoria "IA de risco".

---

## 4. Tabela de preços em R$ (datas e fontes)

| Produto | Grátis | Mensal | Anual | Trial / garantia | Fonte e data |
|---|---|---|---|---|---|
| **Kids360** (Play, Android) | Mostra tempo de tela; limite diário é só "informativo" | **R$ 19,90** | **R$ 119** (R$ 9,99/mês); **oferta "65% off": R$ 89,90 (R$ 7,49/mês)** com cronômetro 24h | Trial BR **não confirmado**; reembolso integral em 24h (joinchargeback.com — **fonte terceira, não verificada**) | Screenshots `kids360/chosse-plan.jpeg`, `active-allfeatures.jpeg`, 2026-06-08 |
| Kids360 (App Store BR) | — | R$ 19,99 / 24,90 / 26,99 (SKUs) | R$ 99,90 a R$ 199,90 (vários SKUs); "1 ano" R$ 159,90 | — | apps.apple.com/BR/app/id1596059191, 2026-12-06 |
| **Life360** | 2 alertas de lugar | Silver R$ 15,90; **Gold R$ 19,90** | R$ 129,90 (provável anual do "Premium"; **inferência**) | 7 dias nos EUA; BR **não confirmado** | App Store BR id384830320 e Mobile Time (2026-05-25), 2026-12-06 |
| **Qustodio** (site) | 1 aparelho | — | **Basic R$ 84,95; Complete R$ 149,95** | Garantia 30 dias | qustodio.com/pt-br/premium, 2026-12-06 |
| Qustodio (App Store BR) | 1 aparelho | — | Basic R$ 199,90; Complete R$ 349,90 | — | apps.apple.com/BR/app/id1501720596, 2026-12-06 |
| **FamiSafe** (site) | — | R$ 39,99 | R$ 239,99 (trim. R$ 79,99) | Garantia 7 dias | famisafe.wondershare.com/br/pricing-plan.html, 2026-12-06 |
| FamiSafe (App Store BR) | — | R$ 79,90 (semanal R$ 59,90) | R$ 499,90 (também R$ 117,90 em outro SKU) | — | apps.apple.com/br/app/id1385417904, 2026-12-06 |
| **AirDroid PC** (App Store BR) | — | R$ 49,90 | R$ 299,90 (trim. R$ 99,90) | — | apps.apple.com/BR/app/id1525339567 (via busca), 2026-12-06 |
| **Findmykids** | Basic grátis | **R$ não confirmado** | US$ 29,09 (Care) / US$ 49,99 (Plus) | — | findmykids.org, 2026-12-06 |
| **Bark** | — | **não vende no BR** (US$ 5 / US$ 14) | (US$ 49 / US$ 99) | 7 dias (EUA) | bark.us via busca, 2026-12-06 |
| **Google Family Link** | **Tudo** | — | — | — | families.google, 2026-12-06 |

**Leituras úteis:**
- A **faixa de ancoragem do consumidor** é R$ 9,99-R$ 19,90/mês (Kids360, Life360, FamiSafe anual). Mensal acima de R$ 20 só aparece em FamiSafe e AirDroid, que são os piores em reclamações de preço.
- **Preço de loja ≠ preço de site** (Qustodio e FamiSafe cobram muito mais na App Store BR). O WardYou vai vender pela Play Store (Android) e, no futuro, App Store: o preço é o da loja, e a comissão da loja entra na conta. **Percentual da comissão: [CONFIRMAR] na documentação atual do Google Play antes de fechar a margem** — não verifiquei nesta pesquisa.
- O Kids360 usa **cronômetro de 24h + desconto de 65%** — padrão de pressão que ele próprio paga em reclamação de cobrança. **Não copiar.**

---

## 5. Matriz de features atualizada (WardYou x concorrentes)

Legenda WardYou: **P** = provado em aparelho/ambiente real; **C** = código pronto, **não validado** em aparelho; **parcial**; **não**. (Fonte do estado: `SUMMARY.md` 2026-09-13 e leitura do código em 2026-12-06 — confirmar com o arquiteto o que mudou depois.)

| Pilar | WardYou | Kids360 | Life360 | Qustodio | Family Link | Findmykids | FamiSafe |
|---|---|---|---|---|---|---|---|
| **Um app só, papéis (sem pareamento de dois apps)** | **Sim** | Não (2 apps + código) | Sim | Não (app pai + app filho) | Não (2 apps) | Não | Não |
| Mapa da família ao vivo | Sim (P: viagem com app fechado) | Sim (só criança) | **Sim (líder)** | Sim | Sim | Sim | Sim |
| Alerta de chegada/saída de zona | Zonas com flags de aviso; **push de entrada/saída: [CONFIRMAR]** | Sim | Sim (2 grátis) | Sim (pago) | Sim | Sim | Sim |
| **SOS** | **Sim, silencioso, escala ao responsável, TTL 6h (P)** | Não | Sim | Não | Não | Sim (botão SOS) | Não |
| **Trajeto seguro com rastreio ao vivo** | **Sim (P)** | Não | Relatório de direção | Não | Não | Não | Não |
| **Antifurto com sirene falada** | **Sim; detecção com app fechado validada pelo fundador; trava de tela depende de acessibilidade** | Não | "Stolen Phone Protection" (pago, EUA) | Não | Não | Não | Não |
| **Idosos (medicação, check-in, inatividade)** | **Sim; detecção de queda: não** | Não | Não | Não | Não | Não | Não |
| Limite diário de tempo por app | C (UsageStats) | Sim (pago; grátis é informativo) | — | Sim | Sim | Sim (Plus) | Sim |
| Horário de dormir / escolar | C | Sim | — | Sim | Sim | — | Sim |
| Bloqueio de apps (kick-out) | C — **não validado**; modelo firewall/default-deny | Sim | — | Sim | Sim | Sim (Plus) | Sim |
| Bloqueio de sites | C — **parqueado**; sites com redirecionamento burlam a regra | Sim ("controle web") | — | Sim | Só serviços Google | — | Sim |
| Filtro por categoria / SafeSearch | **Não** | Parcial | — | Sim | Via Google | — | Sim |
| Alerta de app novo instalado / bloquear instalação | Parcial (o aparelho reporta apps instalados e o tutor decide; **sem push dedicado [CONFIRMAR]**) | **Sim** (toggle "bloquear instalação") | — | Aprovação | **Aprovação nativa** | — | Sim |
| **Tarefas -> tempo de tela** | **Sim (aprovação do responsável + crédito)** | **Sim (+ tarefas educativas prontas e exercícios por câmera)** | Não | Não | Não | Não | Não |
| Gamificação (streak, metas, catálogo de tarefas prontas) | Não | Sim (catálogo, contador diário) | Não | Não | Não | Não | Não |
| Histórico de navegação / YouTube | Não | Sim | Não | Sim | Parcial | — | Sim |
| Relatório/insight semanal | Resumo genérico | Timeline por app | Relatório de direção | **Sim (diário/semanal)** | Sim | Estatísticas | Sim |
| **Tocar o aparelho do filho ("Sinal alto")** | **Não** (há sirene nativa no antifurto: reaproveitável) | **Sim** | Não | Não | **Sim** ("tocar") | **Sim** ("Super Signal") | — |
| Segundo adulto/responsável | Sim (papéis, família) | Sim | Sim | Sim | Sim | Sim | Sim |
| Monitoramento de mensagens/redes + IA de risco | **Não** | **Não** | Não | **Sim** | Não | Não | **Sim** |
| Anti-desinstalação (Device Admin) | **[CONFIRMAR]** (há referência a desinstalação em `protection-setup.tsx`) | Sim | — | Sim | Sim (nativo) | Sim (Plus) | Sim |
| Controle em iPhone do filho | **Não / limitado** (Expo; enforcement é Android) | Limitado | Sim (localização) | Parcial | Parcial | Sim | Parcial |
| Português nativo no produto e no site | **Sim (app 4 idiomas)** | Sim (site tem pt) | Sim | Sim | Sim | **Site só em inglês na consulta** | Sim |

**Leitura:** o WardYou é **o único com SOS + trajeto + antifurto + idosos + tarefas num app com papéis.** As lacunas estão em **insumos de "venda de controle parental"** (relatórios, alerta de app novo, categorias de site, "sinal alto") e em **provar** o bloqueio.

---

## 6. Reclamações dos usuários como oportunidade

Consolidação das queixas recorrentes (§3) em **8 promessas verificáveis** que o WardYou pode fazer e cumprir:

| # | Dor do mercado (quem sofre) | Oportunidade WardYou | O que precisa existir (dono) |
|---|---|---|---|
| 1 | **Cobrança após cancelar / anual surpresa / aumento no meio do ciclo** (Kids360, Qustodio, Findmykids, Life360) | "**Cancelou, parou.** Aviso 2 dias antes de renovar. Sem contagem regressiva." | Assinatura via Play Billing com aviso antes da renovação, botão "gerenciar assinatura" no app, política de reembolso escrita (produto + `security-privacy`) |
| 2 | **Suporte só chatbot, e-mail sem resposta** (todos) | "Fale com uma pessoa" com prazo publicado. SLA honesto (ex.: resposta em 1 dia útil) **[DECISÃO DO FUNDADOR: precisa de capacidade real]** | Canal WhatsApp/e-mail + central de ajuda; "Reportar problema" no app com log técnico anexado |
| 3 | **Localização imprecisa/atrasada** (Life360, Findmykids, Kids360) | Mostrar **"visto às HH:MM" e "sem sinal"** em vez de ponto falso (já feito: aviso de GPS desligado, selo "Sem sinal" — SUMMARY 2026-09-11) | Honestidade de estado já provada; transformar em argumento de marketing |
| 4 | **Bloqueio que não segura / burlável** (Qustodio, Kids360, FamiSafe) | "Se a proteção cair, **você é avisado na hora**" — o card de proteção da home já é uma afirmação auditável (`diagnosticar()`) | Manter o card honesto; push ao tutor quando acessibilidade/permissão cair no aparelho do filho |
| 5 | **Bloqueia o celular inteiro / não deixa escolher quais apps** (Kids360 App Store BR) | Bloqueio por app e horário, **com contas liberadas sempre** (ligar, mapa, SOS, WhatsApp opcional) | SOS e emergência **nunca bloqueados** (regra de produto) |
| 6 | **Desinstalar é impossível, até para o pai** (Kids360, FamiSafe) | **Caminho de saída claro**: "Desativar proteção" com biometria do responsável | Fluxo documentado + FAQ |
| 7 | **Desconfiança pai-filho / "invasão de privacidade"** (Family Link, Qustodio, Life360 em avaliações) | "**A criança sabe o que o responsável vê.**" Tela transparente no aparelho dela (consentimento já existe por gating de localização) | Reaproveitar `consentService` + tela "o que meus responsáveis veem" |
| 8 | **Upsell e anúncios agressivos** (Findmykids, Life360) | **Sem anúncios.** ECA Digital já proíbe publicidade direcionada por perfilamento a menores | Compromisso público (confirmado em `docs/PRIVACY.md`: "Não vendemos dados a terceiros") |

---

## 7. O que vale copiar ou superar do Kids360 (feature, não visual) — ranqueado por valor x esforço

Esforço: P/M/G conforme a infraestrutura já existente (zonas, `reportInstalledApps`, sirene nativa, tarefas, realtime). **Dono sugerido** entre parênteses.

| # | Feature do Kids360 (tela) | Valor p/ vender | Esforço | Como ficar **melhor** que a referência |
|---|---|---|---|---|
| 1 | **"Sinal Alto / Loud Signal"** — toca o aparelho do filho mesmo no silencioso (`menu_settig.jpeg`) | Alto: dor concreta ("meu filho não atende") | **P** (sirene nativa e push de alta prioridade existem) (`push-realtime` + `native-enforcement`) | Mesma tecla do SOS e do antifurto; **confirma no mapa que o aparelho tocou** e mostra bateria; limite de uso para não virar assédio (cooldown) |
| 2 | **Alerta/bloqueio de instalação de app novo** ("Block installation of new apps", `menu_settig.jpeg`) | Alto, e já listado como gap #1 em 07/2026 | **P-M** (infra `reportInstalledApps` existe) (`backend-api` + `mobile-ui`) | **Push "Novo app: TikTok. Liberar ou bloquear?"** com 2 toques; pelo modelo default-deny do WardYou, app novo já nasce bloqueado até aprovar |
| 3 | **Home com "Sempre liberados (46) / Sempre bloqueados / Limite para um app"** (`home-family-parental.jpeg`) | Alto: é a tela que o pai usa todo dia | **M** (dados já existem; é UX) (`mobile-ui`) | Mostrar **tempo usado hoje por app** em cima de cada app liberado (o Kids360 mostra "1 min") e um resumo de uma frase: "Hoje: 1h40 de 2h" |
| 4 | **Tarefas com catálogo pronto + exercício por câmera + passos** (`taks.jpeg`) | Alto: é o diferencial e o Kids360 mostra "100.758 tarefas hoje" no site | **M** (tarefas e crédito existem; faltam catálogo e passos) (`backend-api` + `mobile-ui`) | **Passos via pedômetro do aparelho** (sem câmera: mais privado), **catálogo de tarefas domésticas em pt-BR** (arrumar a cama, lição) e **sequência (streak)** com meta semanal; tudo aprovado pelo responsável (loop de aprovação que o Kids360 não tem) |
| 5 | **Limite "Entretenimento" agregado (jogos+vídeo+redes) com recomendação "médicos recomendam 2h/dia"** (`set-daily-limit.jpeg`) | Médio-alto: reduz a fricção de configurar app por app | **P** (UsageStats + categoria) (`mobile-ui`) | Pré-sugerir por idade; texto honesto sem citar autoridade médica que não possamos referenciar |
| 6 | **Horário de sono simples com 2 campos** (`set-sleep.jpeg`) | Médio (já temos sleep) | **P** | Manter; **SOS e ligação liberados** durante o sono |
| 7 | **Histórico de navegação e de YouTube (aba História)** (`history.jpeg`) | Médio; **sensível** (privacidade) | **M-G** (leitura de URL via acessibilidade já existe para bloquear sites; não loga host por LGPD) | **Só com consentimento visível ao filho** e retenção curta; decisão de produto/LGPD antes de construir **[DECISÃO DO FUNDADOR + `security-privacy`]** |
| 8 | **Convidar segundo adulto (modal)** (`invite-adult.jpeg`) | Médio (famílias com 2 responsáveis) | **P** (papéis já existem) | Convite por link/WhatsApp (deep link `wardyou://` já planejado), sem exigir código |
| 9 | **"Avaliar precisão da localização hoje" (5 estrelas)** (`map.jpeg`) | Baixo-médio: coleta sinal de qualidade | **P** | Útil como telemetria interna de precisão; não precisa ser feature de marca |
| 10 | **Onboarding emocional** ("isso é familiar?", antes/depois) e **pareamento** (`Who's going to use this device?`) | Alto em conversão, **é UX**, fora do escopo (outro agente) | — | O WardYou já tem escolha de papel **sem código de pareamento** — este é um **ponto de venda**, não algo a copiar |

**Não copiar:** cronômetro de 24h com "65% off" (padrão de pressão ligado às queixas de cobrança); depoimento falso/estrangeiro no paywall (a tela mostra "Paul Kim, dad of two kids" em inglês; não usar depoimento que não seja de cliente real); paywall que esconde recursos básicos (Kids360 esconde "Daily limits", "Schedules", "Child on the map" e "Web control" atrás do "Activate all features").

---

## 8. Recomendações

### 8.1 Posicionamento e mensagem principal

**Conceito:** *a família inteira em um app só*, com **papéis** (responsável, criança, idoso, viajante), onde **segurança fundamental é grátis** e o controle parental vive junto de localização, SOS e cuidado com idosos — **sem dois apps e sem código de pareamento**.

**Três opções de tagline (pt-BR):**

| # | Tagline | Quando usar | Risco |
|---|---|---|---|
| A | **"Um app. A família inteira em segurança."** | Home, Play Store (título curto), ads | Genérica, mas é verdade e é o diferencial estrutural |
| B | **"Cuide de quem você ama, sem complicar."** | Campanhas emocionais, mãe/pai e filhos de idosos | Menos específica; boa para o público 45+ (filhos de idosos) |
| C | **"Segurança e confiança, juntas: a criança sabe o que você vê."** | Diferenciação de privacidade vs. Qustodio/Life360 | Promessa forte: só publicar depois de existir a tela de transparência para a criança (§6 item 7) e revisão jurídica |

**Recomendação:** **A como tagline principal, C como pilar de confiança** (subtítulo/seção da home), e **B para o segmento idosos**. Mensagem de apoio de uma linha: *"Mapa da família, SOS silencioso, trajetos seguros, tempo de tela com tarefas e cuidado com idosos — num app só."*

### 8.2 Diferenciais defensáveis (e o que sustenta cada um)

1. **App único com papéis, sem pareamento** — estrutural; concorrentes exigem dois apps (Kids360 + Alli360, Findmykids, FamiSafe).
2. **Idosos (medicação, check-in, alerta de inatividade)** — ninguém no recorte pesquisado cobre. O mercado existe: **32.113.490 pessoas com 60+ no Brasil (Censo 2022, IBGE)**, 15,6-15,8% da população; 17,9 milhões mulheres (IBGE, 2026-12-06: ibge.gov.br/novo-portal-destaques/38244). Falta **queda** para fechar a narrativa.
3. **SOS silencioso + antifurto falado** — o Anuário Brasileiro de Segurança Pública registra ~830 mil celulares roubados/furtados em 2025 (média de um a cada 38 segundos, SBT News; O Povo cita 792.284 ocorrências e 78,8% da população teme o roubo — Datafolha/FBSP março/2026; 2026-12-06). **Nota: as duas fontes divergem; citar "cerca de 800 mil".** Segurança fundamental no plano grátis é a melhor propaganda.
4. **Tarefas -> tempo de tela com aprovação** — Kids360 faz tarefas educativas prontas, mas não tem o **loop de aprovação do responsável** nem tarefas do mundo real.
5. **Compliance como produto: ECA Digital + LGPD** — o líder não fala disso. Só afirmar o que for revisado por advogado **[CONFIRMAR]**.
6. **Honestidade de estado** — card de proteção que diz a verdade, "visto às", "sem sinal" (já construído): é o antídoto da queixa nº 1 do mercado.

### 8.3 Lacunas: o que impede vender no lançamento x o que pode esperar

**Bloqueiam a venda no dia 1 (sem isto, não cobrar):**

| # | Lacuna | Por quê | Observação |
|---|---|---|---|
| 1 | **Bloqueio de apps provado em aparelho real (kick-out) e anti-burla** | Queixa nº 1 do mercado; sem prova, a promessa do plano pago é falsa | Parqueado por decisão do fundador; **precisa voltar antes de cobrar** |
| 2 | **Bloqueio de site que segue redirecionamento** (`g1.com.br` -> `g1.globo.com`) | Falha de produto documentada em SUMMARY 2026-09-13; o pai pensa que bloqueou | Ou resolver ou **vender como "beta" e sem prometer** |
| 3 | **Assinatura/paywall** (Play Billing) + **trial claro** + gestão de assinatura no app | Sem isto não há receita; é também onde o mercado perde confiança | Decisão de preço do §8.5 |
| 4 | **Textos legais revisados (Privacidade/Termos, consentimento parental, ECA Digital)** e **verificação de idade/vínculo de responsável** | `docs/PRIVACY.md` e `TERMS.md` ainda são rascunho (SUMMARY); ECA Digital vigente desde 2026-03-17 | `security-privacy` + jurídico; Play também pede declaração do uso de acessibilidade (a política cita exceção "temporária" para apps de controle parental — **[CONFIRMAR]** em support.google.com/googleplay/android-developer/answer/10964491) |
| 5 | **Alerta de app novo + "Sinal Alto"** | Itens simples que fecham a prateleira "Kids360 também tem"; o "Sinal Alto" vira argumento de segurança | Esforço baixo (§7) |
| 6 | **Push de entrada/saída de zona confirmado ponta a ponta** | Todos os concorrentes têm; ver se `NotifyOnEntry/Exit` chega ao tutor | **[CONFIRMAR]** com `push-realtime` |

**Podem esperar (pós-lançamento, por ordem):**
1. **Relatório semanal** (top apps, tendência, tempo de tela) — vale, mas não impede a compra.
2. **Detecção de queda para idosos** — diferencial de categoria; exige validação de acelerômetro (base do antifurto existe).
3. **Filtro por categoria + SafeSearch** — parcial no Family Link, completo em Qustodio/FamiSafe.
4. **Gamificação (streak, metas, catálogo)** — expande o diferencial (§7 item 4).
5. **IA de risco em mensagens (Bark/Qustodio)** — **não perseguir no lançamento**: caro, de alto risco de LGPD/ECA, e o ambiente jurídico (menores) exige cautela; manter fora da promessa.
6. **iOS como aparelho supervisionado** — a limitação é de plataforma (o enforcement é Android). Site e loja devem **dizer isso com clareza** (ver FAQ) — o Kids360 também reduz funções no iPhone e é criticado por isso.

### 8.4 As 5 features de maior valor que faltam (resumo)

1. **Bloqueio provado + anti-burla** (apps e sites com redirecionamento) — pré-requisito da venda.
2. **Alerta de app novo instalado** com decisão em 2 toques.
3. **"Sinal Alto"** (tocar o aparelho do filho no silencioso).
4. **Relatório/insight semanal** + home com "usado hoje" por app.
5. **Gamificação de tarefas** (catálogo pt-BR, passos via pedômetro, streak/meta).

(Complementares fora do top 5, mas críticos: paywall/assinatura, push de geofence confirmado, detecção de queda.)

### 8.5 Preço e freemium **[DECISÃO DO FUNDADOR]**

**Princípios:** (a) **preço por família, não por criança nem por aparelho** — todo concorrente cobra por dispositivo ou plano de dispositivos e isso dói numa família com 2-3 filhos; (b) **segurança fundamental nunca é paga** (SOS, antifurto básico, mapa) — é marketing e ética; (c) **cobrar pelo que dá trabalho contínuo** (enforcement, histórico, relatórios, extras); (d) **assinatura sem pegadinha**.

**O que fica GRÁTIS:**
- Família com membros ilimitados e mapa ao vivo (consentido).
- **SOS silencioso** e **antifurto com sirene falada** (principal gancho de aquisição no Brasil).
- Trajeto seguro (rastreio ao vivo).
- **1 criança** com **tempo de tela e horário de dormir informativos** (aviso) e **tarefas simples** — o suficiente para sentir o valor sem concorrer com o Family Link (que é grátis).
- Zonas: **2 zonas com alerta** (igual Life360 grátis).
- Modo idoso **básico:** check-in diário e 1 lembrete de medicação.

**O que é PAGO — "WardYou Família":**
- **Bloqueio automático** de apps e sites, limites por app, horários e kick-out.
- **Mais de 1 criança** com enforcement (sem cobrar por criança).
- **Alerta de app novo** com aprovação, **"Sinal Alto"**, **relatórios** semanais, histórico de localização estendido (30 dias).
- **Zonas ilimitadas**, **gamificação completa** (streaks, catálogo).
- **Idosos completo:** medicação ilimitada, alerta de inatividade, (futuro) detecção de queda.

**Preço proposto (3 cenários):**

| Cenário | Mensal | Anual | Argumento |
|---|---|---|---|
| **A (recomendado)** | **R$ 14,90** | **R$ 99,90** (R$ 8,33/mês) | Abaixo do Kids360 (R$ 19,90 e R$ 119) e abaixo do Qustodio Complete no site (R$ 149,95); cobre a família toda. Anual economiza ~44% |
| B (paridade com o líder) | R$ 19,90 | R$ 119 | Mesmo preço do Kids360, vende por mais valor; menos agressivo comercialmente |
| C (entrada agressiva de lançamento) | R$ 9,90 | R$ 79,90 | Cobertura de preço; arrisca margem após comissão da loja; só se houver meta de aquisição de base |

**Trial:** 7 dias, com **aviso 2 dias antes da cobrança** (push + e-mail) e **botão de cancelar dentro do app**. O Kids360 tem 7 dias no Reino Unido (Internet Matters, 2026-12-06); Bark e Life360 também (EUA). **Sem cronômetro de urgência.**

**Comissão da loja e margem:** **[CONFIRMAR]** percentual vigente do Google Play para assinaturas no Brasil e impostos antes de fechar o cenário. Não verificado nesta pesquisa.

**Plano "Família + Cuidado" (idosos) como add-on futuro** pode capturar o público 45-60 sem inflar o plano base **[DECISÃO DO FUNDADOR]**.

### 8.6 Palavras-chave de ASO (pt-BR)

Observação: **volume e dificuldade não foram medidos** (sem acesso a ferramenta de ASO nesta pesquisa). A lista abaixo é de **hipóteses por intenção**, a validar na Play Console (Search terms) e em uma ferramenta de ASO.

- **Núcleo (intenção direta):** controle parental, controle parental celular, bloquear aplicativos, limitar tempo de tela, tempo de tela crianças, bloqueador de apps, aplicativo para monitorar filho.
- **Localização (família):** localizar família, rastrear celular, localização em tempo real, compartilhar localização, onde está meu filho, mapa da família, trajeto seguro, chegada em casa.
- **Segurança:** botão de pânico, SOS emergência, alerta de emergência, antifurto celular, alarme anti-roubo celular, celular roubado.
- **Idosos (nicho com pouca disputa aparente):** cuidar de idosos, lembrete de remédio, lembrete de medicação, check-in diário, monitorar idoso, aplicativo para idosos família.
- **Concorrentes (para campanhas de busca, não para o título):** alternativa Kids360, alternativa Qustodio, alternativa Family Link, Life360 em português. **Cuidado com marca registrada:** não usar nome de concorrente no título/descrição da loja (política de metadados do Google Play **[CONFIRMAR]**).
- **Título sugerido (30 caracteres):** "WardYou: Família Segura" · **Subtítulo/descrição curta:** "Controle parental, localização, SOS e cuidado com idosos num app só."

---

## 9. Riscos regulatórios e de plataforma (para o fundador e `security-privacy`)

1. **ECA Digital (Lei 15.211/2025, vigente desde 2026-03-17; Decreto 12.880/2026; ANPD fiscaliza).** Exige supervisão parental acessível e **em português**, aferição de idade além da autodeclaração, vedação de publicidade direcionada e perfilamento de menores; relatórios semestrais só para provedores com +1 milhão de menores (Agência Senado 2026-03-17 e 2026-03-20; ANPD FAQ 2026-03-18, **PDF não pôde ser lido nesta consulta — HTTP 401**). Isto **favorece** o WardYou (é ferramenta de supervisão), mas **obriga** o app a ter vínculo comprovado criança-responsável e sem anúncios a menores. **[CONFIRMAR] com jurídico** como a criança é identificada hoje.
2. **LGPD Art. 14 (dados de crianças):** exige consentimento específico de ao menos um dos pais. O código já tem gating de consentimento de localização; revisar o fluxo de consentimento parental completo.
3. **Google Play: AccessibilityService.** A política exige declaração de uso e existe regra especial para apps de controle parental (a página trata essa elegibilidade como **temporária** em um espelho — verificar texto oficial) (support.google.com/googleplay/android-developer/answer/10964491, 2026-12-06). Sem aprovação o app **pode ser rejeitado**. É o risco de plataforma nº 1 e **afeta os recursos que vendemos**.
4. **Idade/compra:** Play exige maioridade para assinar; garantir que a **criança nunca veja o paywall**.

---

## 10. Insumos para o site

### 10.1 O que os concorrentes fazem (para não reinventar)

| Site | Estrutura observada (2026-12-06) | Provas sociais | Privacidade | Suporte |
|---|---|---|---|---|
| **kids360.app/pt** | Menu: Recursos (limites, bloqueador, segurança na internet, estatísticas, Sinal Alto, localização, tarefas), blog "Útil para pais e mães", Suporte, Baixar, 10 idiomas. Home: hero + teste grátis + notas; "Apareceu em" (7 logos); cards tarefas; supervisão e controle (4 funções); tarefas (3 tipos + contador ao vivo "100.758 hoje"); uso inteligente; **configuração em 3 passos**; mapa de usuários; **5 depoimentos** datados de Google Play/App Store/Huawei; CTA lojas; newsletter. **Sem preço, sem FAQ.** | "Mais de 1 milhão" de pais, "2,5x menos tela", 4,6/4,7 estrelas, "100 mil avaliações" | Só links para Política e Termos; **nenhuma menção a LGPD**; banner de cookies com publicidade/personalização | Help Center, `support@kids360.app`, razão social MINDCARE LAB LTD |
| **qustodio.com/pt-br** | Hero com problema (ciberbullying, sono, vício), features, comparativo com Family Link/Screen Time (`/parental-control-apps-comparison`), plano grátis e "sem cartão", **Care Plus** (suporte prioritário), blog e relatórios de pesquisa ("investigations"), imprensa | "9 milhões de famílias", "4 bilhões de ameaças evitadas", 4,3 estrelas, prêmios Mom's Choice/PTPA/Internet Matters (autodeclarados) | Política de privacidade da família + **DPO `dpo@qustodio.com`** | Central de ajuda, página de contato |
| **findmykids.org** | QR de download, features, 3 passos, relógio GPS, depoimentos, mídia, planos, números, blog, **FAQ** (inclui "rastrear sem o filho saber?", "diferença do Find My da Apple") | 4,7 com ~1 milhão av.; 3,4 milhões de pais; "82% se preocupam menos" (pesquisa 8.400) | — | Help Center, `info@findmykids.org` |
| **life360.com** | **Não consegui abrir (403).** Pela imprensa: marca forte de "Circles" e planos Free/Silver/Gold/Platinum | 96 mi usuários ativos por mês (Mobile Time 2026-05-25) | — | — |
| **families.google/familylink** | Visão geral, regras do ambiente digital, filtros e privacidade, "conexão em qualquer lugar", download, **link para FAQ**, **Guia de privacidade para crianças e adolescentes** | — | **Declaração para as famílias**, guia de privacidade, regras de idade mínima por país | support.google.com/families |

### 10.2 Estrutura de páginas sugerida (sitemap)

- **/** Home
- **/como-funciona** (3 passos + papéis: responsável, criança, idoso, viajante)
- **/recursos** (âncoras: Mapa, SOS, Trajetos, Tempo de tela, Tarefas, Idosos, Antifurto)
  - opcional páginas de apoio SEO: `/recursos/controle-parental`, `/recursos/cuidar-de-idosos`, `/recursos/antifurto-celular`, `/recursos/sos-familia`
- **/precos** (grátis vs. Família; anual/mensal; **FAQ de cobrança**; "como cancelar")
- **/privacidade-e-seguranca** (página de confiança: o que coletamos, por que, quem vê, como apagar; ECA Digital/LGPD **[CONFIRMAR]**)
- **/para-criancas** (texto simples: "o que seu responsável vê" — apoia a tagline C)
- **/ajuda** (FAQ + guias de instalação em passos; **Android do filho**, permissões de acessibilidade/uso, como desativar a proteção)
- **/blog** (SEO: tempo de tela por idade, primeiro celular, conversa sobre segurança online, cuidar de pais idosos à distância, o que fazer se roubarem o celular)
- **/contato** (e-mail, WhatsApp **[DECISÃO DO FUNDADOR]**, formulário, **DPO**)
- **/termos**, **/privacidade** (documentos legais), **/imprensa** (kit de logo) — opcional no lançamento
- **/baixar** (Play Store; iOS "em breve" com explicação honesta)

### 10.3 Seções da home (ordem sugerida)

1. **Hero:** tagline A + subtítulo + botão "Baixar no Google Play" + selo "Grátis para começar".
2. **"Quem usa" por papel (4 cards):** responsável, criança/adolescente, idoso, viajante — cada um com 1 frase e 1 ação ("Veja onde estão", "Acione ajuda em silêncio").
3. **Problema e promessa:** "Cada família tem 4 apps para cuidar de si. O WardYou junta todos." (sem ataque nominal a concorrentes no texto).
4. **Segurança de verdade:** SOS silencioso, trajeto seguro, antifurto com sirene que fala (**vídeo curto de 20s do antifurto** — prova real, não ilustração).
5. **Controle parental sem briga:** tempo de tela, horário de dormir, **tarefas que valem tempo** (diferencial).
6. **Cuidado com idosos:** medicação, check-in, alerta de inatividade.
7. **Como começar em 3 passos** (instalar, escolher papel, convidar a família — **sem código de pareamento**).
8. **Privacidade e confiança:** "A criança sabe o que você vê", "não vendemos dados", "sem anúncios" (apenas o que estiver confirmado).
9. **Preços:** grátis x Família; link para política de cancelamento.
10. **FAQ** (10-12 perguntas; ver 10.4).
11. **CTA final:** botão da loja.
12. **Rodapé:** Termos, Privacidade, Contato/DPO, Ajuda, redes sociais, razão social/CNPJ **[preencher]**.

### 10.4 FAQ sugerido (12 perguntas e respostas em pt-BR)

> Rascunho de comunicação; **[CONFIRMAR]** itens dependentes de decisões ou revisão jurídica. Não prometer o que o aparelho não entrega.

1. **O que é o WardYou?**
   Um aplicativo único para cuidar da família: mapa da família, SOS, trajetos seguros, controle parental no Android, cuidado com idosos e antifurto. Cada pessoa usa o mesmo app com um papel: responsável, criança, idoso ou viajante.

2. **Preciso instalar dois aplicativos, um no meu celular e outro no do meu filho?**
   Não. É o mesmo app nos dois aparelhos. Você escolhe o papel de cada pessoa ao entrar, sem código de pareamento. *(Verificar o texto do fluxo de convite antes de publicar.)*

3. **Funciona em iPhone?**
   O app roda em Android; o **controle parental com bloqueio de apps e sites funciona no aparelho Android da criança**. No iPhone, a plataforma da Apple limita o que um app pode bloquear, então as funções de localização, SOS e tarefas funcionam, mas o bloqueio de apps **não**. *(Confirmar a disponibilidade no iOS e a lista exata de recursos antes de publicar.)*

4. **O que é grátis e o que é pago?**
   Mapa da família, SOS, antifurto e 1 criança com limites informativos são grátis. O plano Família libera bloqueio automático, relatórios e extras para a família toda, **sem cobrar por criança**. *(Depende da decisão de preço, §8.5.)*

5. **Quanto custa e como cancelo?**
   *[R$ 14,90/mês ou R$ 99,90/ano, se aprovado.]* O teste é de 7 dias, avisamos 2 dias antes de cobrar, e você cancela no próprio app ou na Google Play. Cancelou, para de cobrar.

6. **Meu filho vai saber que estou monitorando?**
   Sim, e achamos que deve saber. O aparelho dele mostra o que os responsáveis conseguem ver. Isso preserva a confiança e é a forma mais eficaz de proteger. *(Só publicar depois de existir a tela de transparência.)*

7. **O WardYou vê minhas mensagens ou fotos?**
   Não. Não lemos mensagens, ligações nem a galeria. *(Confirmar com o time técnico: hoje o app lê, via acessibilidade, o endereço do navegador para bloquear sites, sem armazenar o endereço no log; descrever isso honestamente na página de privacidade.)*

8. **Como vocês protegem os dados da minha família? E a LGPD?**
   Coletamos só o necessário para as funções que você ligar, mostramos quem vê o quê, não vendemos dados e não mostramos anúncios. Você pode pedir exclusão da conta e dos dados a qualquer momento (encarregado/DPO: *[e-mail]*). *(Revisar com jurídico; citar a política e o ECA Digital só após revisão.)*

9. **O que é o SOS silencioso?**
   Um botão que avisa seus responsáveis e envia sua localização sem fazer barulho no seu aparelho, para você poder pedir ajuda sem chamar atenção. Se ninguém reconhecer o alerta, ele expira em 6 horas. *(Hoje ninguém "reconhece" o SOS no app: ajustar o texto quando existir o botão "estou indo".)*

10. **Como o antifurto funciona? Preciso deixar o app aberto?**
    Não. Com o antifurto armado, se o aparelho for arrancado da sua mão, a tela trava e toca uma sirene que fala: "Este aparelho pode estar sendo roubado". Você tem 5 segundos para cancelar. Para travar a tela, o Android exige que a acessibilidade esteja ligada. Sem ela, a sirene toca mas a tela não trava.

11. **E se meu filho tentar desligar a proteção?**
    A tela inicial mostra o estado da proteção em cada aparelho. Se uma permissão cair, o responsável é avisado. *(Confirmar que o aviso push existe antes de prometer.)* Nenhum app consegue impedir tudo no Android; por isso priorizamos aviso rápido e conversa em família.

12. **O app funciona para cuidar dos meus pais idosos?**
    Sim. O modo idoso tem lembrete de medicação, check-in diário e alerta de inatividade para os responsáveis. *(Detecção de queda não existe ainda: não prometer.)*

13. *(Extra, se couber)* **O que acontece com os dados se eu cancelar ou excluir a conta?**
    Resposta depende da política de retenção, ainda a definir (`docs/PRIVACY.md` §7: hoje não há prazos automáticos; há solicitação de exclusão). **[DECISÃO DO FUNDADOR + jurídico]**

### 10.5 Provas de confiança que podemos usar honestamente

**Podemos usar (verdade verificável hoje):**
- **Estrutural:** "um app só, sem código de pareamento" — é fato do produto.
- **Feitos e provados em aparelho real** (com data): rastreamento de viagem com app fechado, SOS silencioso, antifurto detectando com app fechado, aviso de GPS desligado. Mostrar com **vídeo de tela e data**, não com adjetivo.
- **"Não vendemos dados a terceiros"** — consta em `docs/PRIVACY.md` (rascunho: confirmar após revisão).
- **"Sem anúncios"** — coerente com ECA Digital e com a posição do produto **[CONFIRMAR decisão]**.
- **Contexto público e citável:** 32,1 milhões de brasileiros com 60+ (IBGE Censo 2022); cerca de 800 mil celulares roubados ou furtados em 2025 (Anuário de Segurança Pública, com divergência entre veículos); ECA Digital em vigor desde 17/03/2026. Sempre com **fonte e data** no rodapé.
- **Transparência de empresa:** razão social, CNPJ, endereço, **nome e e-mail do DPO** (pendentes no rascunho de privacidade).
- **Prova técnica de privacidade:** o app **não grava o host/URL** no log de bloqueio (apenas tamanho da barra e se casou — SUMMARY 2026-09-13).
- **Comparativo honesto** em tabela (grátis vs. pago; o que funciona no iPhone e o que não).

**NÃO usar (não temos e seria inventar):**
- Número de usuários, famílias protegidas, avaliações, "nota 4,x", prêmios, selos, imprensa, depoimentos. **Nenhum existe ainda.** Não copiar o padrão "mais de 1 milhão de pais" nem depoimentos traduzidos.
- "Aprovado por médicos/psicólogos" ou "recomendado por especialistas" sem pessoa e documento reais.
- "100% seguro", "impossível burlar", "bloqueia tudo".
- "Em conformidade com a LGPD/ECA Digital" **sem parecer jurídico**.
- "Dados armazenados no Brasil": o ambiente atual de QA está na Azure westus3 (CLAUDE.md); **não afirmar** até haver produção definida.

**Como ganhar provas reais depois do lançamento:** programa de **teste fechado com 10-20 famílias** (convite direto, depoimentos autorizados por escrito, com nome e foto opcional); contador público "tarefas concluídas hoje" só quando houver massa; pedir avaliação na loja **só após um momento positivo** (não logo após a instalação — o Justuseapp sinaliza que o Kids360 pede nota imediatamente após instalar); publicar relatório de transparência semestral voluntário (alinhado ao espírito do ECA Digital).

### 10.6 Como falar de privacidade (tom)

- **Linguagem simples e fatos concretos:** "O que coletamos / por quê / quem vê / como apagar." Tabela de 4 colunas.
- **Mostrar o direito da criança:** "A criança vê o que o responsável vê."
- **Admitir limites:** "No iPhone, o bloqueio de apps é limitado pela Apple."
- **Página própria e curta** (Family Link e Qustodio têm guia próprio e DPO identificado; Kids360 só tem link e banner de cookies).

---

## 11. Próximos passos sugeridos ao Arquiteto (sequência)

1. **Validar bloqueio de apps/sites em aparelho** e decidir "beta" no site (item 1-2 de §8.3).
2. **Decidir preço e freemium** (§8.5) e disparar `security-privacy` para consentimento parental + ECA Digital.
3. **Entregar "Sinal Alto" e alerta de app novo** (baixo esforço, alto sinal de paridade).
4. **Confirmar push de geofence** ponta a ponta.
5. **Preparar a declaração de acessibilidade da Play Console.**
6. **Teste fechado com famílias reais** para gerar as primeiras provas honestas.

---

## 12. Fontes (consultadas em 2026-12-06, salvo indicação)

- Kids360 site: https://kids360.app/pt/
- Kids360 App Store BR: https://apps.apple.com/BR/app/id1596059191
- Kids360 Trustpilot: https://ca.trustpilot.com/review/kids360.app
- Kids360 Justuseapp: https://justuseapp.com/en/app/1596059191/kids360-parental-control/reviews
- Kids360 Internet Matters: https://www.internetmatters.org/advice/apps-and-platforms/monitoring/kids360/
- Kids360 Gardion (fonte interessada): https://gardion.io/blog/kids360-alternative/
- Kids360 Similarweb Brasil: https://www.similarweb.com/app/google/app.kids360.parent/brazil
- Agregadores Play Store Kids360 (ordem de grandeza): https://appwisp.com/app/android/app.kids360.parent e https://grand-screen.com/apps/kids360-parental-control-app/
- Findmykids: https://findmykids.org/ e https://www.trustpilot.com/review/findmykids.org
- Life360 App Store BR: https://apps.apple.com/BR/app/id384830320
- Life360 Mobile Time (2026-05-25): https://www.mobiletime.com.br/tapps/25/05/2026/life-360-localizacao/
- Life360 Trustpilot: https://www.trustpilot.com/review/life360.com
- Qustodio planos: https://www.qustodio.com/pt-br/premium/ · Home: https://www.qustodio.com/pt-br/ · App Store BR: https://apps.apple.com/BR/app/id1501720596 · Trustpilot: https://ca.trustpilot.com/review/www.qustodio.com
- FamiSafe planos: https://famisafe.wondershare.com/br/pricing-plan.html · App Store BR: https://apps.apple.com/br/app/famisafe-controle-parental/id1385417904
- AirDroid: https://www.airdroid.com/pt/pricing/airdroid-parental-control/ · App Store BR: https://apps.apple.com/BR/app/id1525339567
- Bark: https://www.bark.us/pricing/ (não abriu; dados via busca)
- Google Family Link: https://families.google/intl/pt-BR/familylink/ · App Store BR: https://apps.apple.com/BR/app/id1150085200
- ECA Digital (Agência Senado): https://www12.senado.leg.br/noticias/materias/2026/03/17/eca-digital-para-protecao-on-line-de-criancas-e-adolescentes-entra-em-vigor e https://www12.senado.leg.br/noticias/materias/2026/03/20/eca-digital-o-que-cabe-as-empresas-as-familias-e-ao-estado
- ANPD FAQ ECA Digital (não abriu, 401): https://www.gov.br/anpd/pt-br/assuntos/eca-digital/perguntas_respostas_eca_digital_18032026.pdf/@@download/file
- IBGE Censo 2022, 60+: https://www.ibge.gov.br/novo-portal-destaques/38244-ibge-divulga-hoje-em-1-de-novembro-o-texto-censo-demografico-2022-populacao-por-idade-e-sexo-pessoas-de-60-anos-ou-mais-de-idade.html
- TIC Kids Online Brasil 2025 (92% dos 9-17 anos usuários de internet): https://www.cetic.br/media/analises/tic_kids_online_brasil_2025_principais_resultados.pdf
- Roubo/furto de celulares 2025: https://sbtnews.sbt.com.br/noticia/brasil/um-celular-foi-levado-a-cada-38-segundos-no-brasil-em-2025-1 e https://www.opovo.com.br/noticias/brasil/2026/08/06/amp/mais-de-830-mil-celulares-foram-subtraidos-em-2025-aponta-relatorio.html
- Política de acessibilidade do Google Play: https://support.google.com/googleplay/android-developer/answer/10964491
- Screenshots Kids360 locais: `c:\source\WardYou\kids360\` (planos: `chosse-plan.jpeg`; oferta: `active-allfeatures.jpeg`; Home: `home-family-parental.jpeg`; tarefas: `taks.jpeg`; menu: `menu_settig.jpeg`; histórico: `history.jpeg`; limite: `set-daily-limit.jpeg`; sono: `set-sleep.jpeg`; adulto: `invite-adult.jpeg`; mapa: `map.jpeg`) — datados de 2026-06-08.
