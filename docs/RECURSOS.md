# WardYou: recursos e testes

Situação em 2026-12-26. Lista de tudo o que o sistema faz, com a marca do que foi testado e como.

O app Android está pronto para o teste fechado da Play: todos os modos (criança, responsável, idoso,
viajante e dois adultos com consentimento) foram exercitados de ponta a ponta, e os defeitos achados
foram corrigidos. O que impede o lançamento está fora do código: produção, empresa, textos legais, conta
na Play, DNS e e-mail.

## Como ler as marcas

| Marca | Significa |
| --- | --- |
| Aparelho real | Testado num dos dois telefones de QA: Redmi Note 10 (Android 12, criança) ou o Android 14 do responsável |
| Emulador | Testado no emulador Android 14, com telas e toques reais, sem telefone físico |
| Teste automático | Coberto pelos testes de ponta a ponta contra o servidor de QA ou por testes unitários, sem tela |
| Não testado | Existe no código e não foi exercitado |

Baterias automáticas, todas passando no QA em 2026-12-26: crianças 93/93, lançamento 84/84, trajetos
21/21, aprovação em tempo real 9/9, modos 98/98, antifurto 37/37, pais separados 13/13. Testes unitários: app 304/304,
servidor 270/270.

## Resumo

| Área | Recursos | Aparelho real | Emulador | Só automático | Não testado |
| --- | --- | --- | --- | --- | --- |
| Conta e acesso | 9 | 2 | 6 | 0 | 1 |
| Família | 10 | 2 | 8 | 0 | 0 |
| Mapa e localização | 6 | 3 | 3 | 0 | 0 |
| Zonas de segurança | 5 | 1 | 4 | 0 | 0 |
| SOS | 8 | 4 | 4 | 0 | 0 |
| Antifurto (Modo Guarda) | 10 | 4 | 5 | 0 | 1 |
| Sinal Alto | 5 | 2 | 3 | 0 | 0 |
| Criança: configuração do aparelho | 8 | 4 | 4 | 0 | 0 |
| Criança: regras e bloqueios | 16 | 15 | 1 | 0 | 0 |
| Criança: pedidos, tempo extra e tarefas | 9 | 7 | 2 | 0 | 0 |
| Painel do responsável | 7 | 4 | 3 | 0 | 0 |
| Modo idoso | 9 | 8 | 1 | 0 | 0 |
| Modo viajante | 13 | 9 | 4 | 0 | 0 |
| Dois adultos e consentimento | 5 | 2 | 2 | 1 | 0 |
| Privacidade e LGPD | 8 | 0 | 6 | 2 | 0 |
| Notificações, ajustes e idiomas | 8 | 2 | 6 | 0 | 0 |
| Sem internet | 7 | 3 | 4 | 0 | 0 |
| Uso fora do Brasil | 10 | 1 | 7 | 2 | 0 |
| Diagnóstico de proteção | 6 | 3 | 3 | 0 | 0 |
| Servidor e operação | 6 | 0 | 0 | 6 | 0 |
| **Total** | **165** | **76** | **76** | **11** | **2** |

## Conta e acesso

| Recurso | O que faz | Marca | Evidência |
| --- | --- | --- | --- |
| Cadastro | Nome, e-mail, senha, ano de nascimento e aceite dos Termos; a idade define o caminho (criança, adulto, idoso) | Emulador | Cadastro de criança (2016), idoso e viajante pela tela |
| Login e saída | E-mail e senha; sair pede o PIN quando o Modo Guarda está armado | Aparelho real | Telefones de QA; saída com PIN no emulador |
| Escolha do tipo de aparelho | "Este aparelho é de uma criança", "de um idoso" ou "Sou viajante" leva à tela certa | Emulador | Os três caminhos percorridos |
| Esqueci a senha | Pede o e-mail; sem internet mostra erro em vez de dizer que enviou | Emulador | Tela e erro sem rede. O e-mail não sai: o QA não tem serviço de e-mail |
| Trava do app | Pede digital, rosto ou PIN do telefone ao abrir; ligada por padrão; aparece também em telefone só com PIN | Emulador | Abre com PIN; desligar pede o PIN. Tela limpa desde 26/12 (cadeado, título e um botão); bloqueado, o leitor de tela não vê o app por trás |
| Aceite de Termos registrado no servidor | Guarda a versão aceita e a divulgação de permissões | Emulador | Cadastro pela tela: sem marcar a caixa o botão fica desligado; marcada, o servidor grava a versão 2026-12-06. A tela de reaceite ("One last step") também foi usada |
| Login com Google | Botão escondido até o consentimento do Google ser publicado | Não testado | Decisão de lançamento (D14) |
| Renovação de sessão | Token vence e renova sozinho; tempo real reconecta com o token novo | Aparelho real | Uso contínuo de horas nos telefones |
| Exclusão de conta | O próprio adulto ou o responsável pela criança apaga a conta e os dados | Emulador | Criança apagada pelo responsável: aparelho liberado por push com o app em segundo plano |

## Família

| Recurso | O que faz | Marca | Evidência |
| --- | --- | --- | --- |
| Criar família e código de convite | Gera código e link `wardyou://join/...` | Emulador | Criado pela tela |
| Entrar por código ou link | O link abre o cadastro se a pessoa não tem conta; quem já é membro recebe o aviso certo; idoso e criança vão para a própria tela | Emulador | Os três casos |
| Pedido de entrada ao vivo | O pedido aparece para o administrador sem recarregar | Emulador | Tempo real |
| Aprovar com papel | Responsável, membro, criança ou idoso; criança exige consentimento parental e PIN | Aparelho real | Crianca QA aprovada; recusa sem consentimento (400) |
| Aviso de transparência à criança | Tela "O que seu responsável consegue ver e não consegue" ao ser aprovada | Aparelho real | Redmi e emulador |
| Remover membro | Administrador remove; pede PIN | Emulador | Pela tela |
| Sair da família | Adulto sai sem aprovação, com PIN; os administradores são avisados | Emulador | Pela tela: saiu na hora e voltou à escolha de modo; aviso coberto pela bateria de modos |
| Celular da criança liberado ao sair | Removida da família ou com a conta apagada, o celular deixa de bloquear na hora | Emulador | Liberado em menos de 1 s com o app em segundo plano; Chrome abre |
| Convidar o outro responsável | Cartão na aba Família quando há criança e um só responsável | Emulador | Cartão visto |
| Primeiros passos | Guia de 3 passos na home do responsável | Emulador | Visto e conferido |

## Mapa e localização

| Recurso | O que faz | Marca | Evidência |
| --- | --- | --- | --- |
| Mapa da família | Posição, bateria e "visto há" de cada membro que compartilha | Aparelho real | Responsável viu a criança no mesmo segundo |
| Localização em segundo plano | Envia a posição a cada 12 min com o app fechado | Aparelho real | Redmi: primeiro envio com processo frio e outro 15 min depois |
| Online e offline | Selo verde enquanto o último sinal tem menos de 15 min | Aparelho real | Telefones de QA |
| Ocultar quem não compartilha | Sem consentimento, a posição não sai do servidor | Emulador | Adulto sem consentimento aparece sem posição |
| Mapa em tela cheia | Abre o mapa grande com os membros | Emulador | Visto |
| Bateria junto da posição | Bateria segue a mesma regra da localização | Emulador | Recusa respeitada no servidor |

## Zonas de segurança

| Recurso | O que faz | Marca | Evidência |
| --- | --- | --- | --- |
| Criar zona | Na posição atual, com círculo no mapa e raio ajustável | Emulador | Criada e salva |
| Mover o centro | Toque no mapa ou busca de endereço | Emulador | Os dois caminhos |
| Aviso de chegada e saída | Push para a família ao entrar e sair, com o app fechado | Emulador | Entrada e saída simuladas; servidor registrou na hora |
| Cerca armada no aparelho | O celular passa a vigiar a zona logo após ela ser criada | Aparelho real | Redmi armou 1 s após criar |
| Erro visível | Alterar sem internet mostra "Não deu certo" | Emulador | Testado |

## SOS

| Recurso | O que faz | Marca | Evidência |
| --- | --- | --- | --- |
| Segurar para SOS | 4 s segurando envia posição, bateria e aviso à família | Aparelho real | Redmi: chegou ao responsável |
| SOS sem GPS | Envia sem posição e completa quando a posição chega | Emulador | Posição anexada cerca de 50 s depois |
| "Estou indo" | Quem recebe avisa que viu; quem pediu recebe push | Aparelho real | Push "Alguém viu seu SOS" |
| Encerrar alerta | Quem pediu encerra; a família encerra um alerta já atendido, com confirmação | Aparelho real | Criança encerrou; cuidador encerrou o do idoso |
| Orientação de emergência | O app avisa a família e orienta a procurar o serviço de emergência local, sem mostrar números (decisão de 26/12: o app é global) | Emulador | Texto em 4 idiomas; falta ver no APK novo |
| SOS sem internet | Avisa que está sem conexão e envia sozinho quando a rede volta (insiste por 30 min) | Aparelho real | Xiaomi (Android 14), ~1,5 min em modo avião: o alerta chegou 9 s depois da rede voltar, com posição, e a tela passou a "Enviado para 1 pessoa". No emulador, 12 s |
| SOS do companheiro de viagem | Quem não é da família, mas está no trajeto, recebe e atende | Emulador | Push, cartão e "Estou indo" |
| Card do SOS recebido | Endereço, tempo e ações na home de quem recebe | Emulador | Visto pelo cuidador |

## Antifurto (Modo Guarda)

| Recurso | O que faz | Marca | Evidência |
| --- | --- | --- | --- |
| Detecção de arranque | Puxão forte vira suspeita; só dispara se o movimento forte continuar nos 3 s seguintes | Emulador | Regra nova de 26/12 (a antiga disparava ao largar no sofá, visto pelo fundador). Emulador: sofá, mesa, bolso e corrida descartados; roubo dispara em 3 s, manda o SOS e trava a tela. Também depois de 30 min de tela apagada em economia profunda (Doze), só com dados móveis: SOS em 1 s, tela travada em 3 s, sirene em 5 s, e o companheiro recebeu com a posição. Falta calibrar com movimentos reais |
| SOS automático | O próprio serviço avisa a família, sem abrir o app | Aparelho real | SOS em 66 ms; no emulador em menos de 1 s |
| Trava da tela | Via administrador do dispositivo | Aparelho real | 1,9 s após o disparo no telefone; 2,2 s no emulador (cerca de 5 s após o puxão, com a confirmação nova) |
| Sirene após 5 s | Volume de alarme no máximo, ignora "Não perturbe" | Aparelho real | 15/15 com som no telefone |
| Desligar só com o dono | PIN ou digital do telefone; PIN errado não cala | Emulador | Testado, volume do dono restaurado |
| Desarmar e sair pedem PIN | Ninguém desarma o Modo Guarda sem autenticar | Emulador | Testado |
| Testar sirene | 3 s em volume baixo | Aparelho real | Redmi; repetido em 21/12 com o APK final: tocou no volume 2 de 7 por 3 s e devolveu o volume do dono (7) |
| Posição durante o furto | Envia a cada 20 s à família | Emulador | Recebida pelo companheiro |
| SOS sem rede | Tenta por 30 min e envia quando a rede volta | Emulador | Modo avião, SOS segurado: "Enviando o alerta… sai sozinho quando a rede voltar"; rede de volta, chegou ao companheiro em 19 s e a tela mudou para "Enviado para 1 pessoa" |
| Cancelar nos 5 s ("Alarme falso") | O dono desbloqueia e cancela antes da sirene | Não testado | A tela trava 2 s após o arranque; sobram cerca de 2,5 s, curtos demais para o emulador. Sem PIN no telefone, o botão desliga direto (testado) |

## Sinal Alto (tocar o telefone)

| Recurso | O que faz | Marca | Evidência |
| --- | --- | --- | --- |
| Tocar o telefone | Toca 30 s em volume de alarme, mesmo no silencioso | Aparelho real | Redmi tocou 1,6 s após o pedido; com o APK final, 0,9 s, parou sozinho aos 30 s e devolveu o volume do dono |
| Consentimento | Só toca se a pessoa permitiu | Emulador | Recusado sem consentimento (403) |
| Tela apagada | Toca e mostra aviso de tela cheia | Emulador | Menos de 1 s |
| "Estou bem" | Pela notificação ou pela tela cheia; quem chamou vê na tela de status do aparelho | Aparelho real | Redmi com o APK final: botão da notificação parou o som e o servidor registrou em 0,2 s |
| Limite de uso | 60 s entre toques e no máximo 5 em 10 min | Emulador | Testado |

## Criança: configuração do aparelho

| Recurso | O que faz | Marca | Evidência |
| --- | --- | --- | --- |
| Assistente de configuração | Uma permissão por tela, com "2 de 7" e detecção ao voltar dos Ajustes | Emulador | Percorrido até a revisão final |
| Acessibilidade | Liga a proteção que enxerga o app aberto | Aparelho real | Redmi |
| Acesso de uso | Lê o tempo de cada app | Aparelho real | Redmi |
| Administrador do dispositivo | Impede desinstalar escondido | Emulador | Ativado pelo assistente |
| Pausa do Android (hibernação) | Pede desligar "Pausar atividade do app"; some quando o sistema já isenta o app | Emulador | Passo abre a tela certa; corrigido hoje |
| Proteção do MIUI | Início automático e economia de bateria da Xiaomi | Aparelho real | Atalhos abrem a Segurança do MIUI |
| Divulgação antes das permissões | Explica o que será usado antes de cada pedido | Emulador | Vista no assistente |
| Lista de apps | O celular envia os apps instalados; o pai vê nome e categoria | Aparelho real | Redmi: 46 apps, os mesmos da tela inicial |

## Criança: regras e bloqueios

| Recurso | O que faz | Marca | Evidência |
| --- | --- | --- | --- |
| Bloqueio por padrão | App não liberado abre o painel de bloqueio | Aparelho real | Redmi; reconferido em 21/12 no APK atual (calculadora bloqueada, painel apareceu, acessibilidade intacta) |
| Liberar e bloquear app | O pai decide app por app | Aparelho real | Redmi, efeito em cerca de 1 s |
| Liberar por 1 hora | Libera por tempo; ao cancelar, o app fecha | Aparelho real | Fechou em 4 s |
| Limite diário total | Ao acabar, painel "Tempo de hoje acabou" | Emulador | Testado com pedido de 30 min |
| Limite por app | Fecha o app no meio do uso quando acaba | Aparelho real | YouTube fechou em cerca de 16 s |
| Limite de entretenimento | Soma jogos, vídeo e redes sociais | Aparelho real | YouTube fechou ao acabar e ao baixar o limite |
| Categorias de app | Jogos, vídeo, social, comunicação, navegador | Aparelho real | WhatsApp e Instagram em Social; Mensagens e Gmail em Comunicação |
| Horário de dormir | Bloqueia tudo no horário | Aparelho real | Começou 8 s após o horário, com YouTube aberto |
| Horários nomeados | "Escola", por categoria ou bloqueio total | Aparelho real | Só vídeo bloqueado; Chrome livre |
| Pausar agora | Tudo para na hora, menos o WardYou | Aparelho real | App aberto fechou em 1,5 s; retomar em 1 s |
| Sites bloqueados | O pai digita o domínio; o Chrome bloqueia | Aparelho real | `example.com` nos dois sentidos |
| Filtro de conteúdo adulto | Um botão; 952 mil domínios e buscas digitadas | Aparelho real | Domínios e "videos porno" bloqueados; busca comum livre |
| Guarda dos Ajustes | Bloqueia desligar a acessibilidade, forçar parada e limpar dados | Aparelho real | Forçar parada recusado; serviço intacto |
| Teclado e diálogos do sistema | Teclado, compartilhar e escolher foto nunca são bloqueados nem contados | Aparelho real | Teclado digita; compartilhar não bloqueia (parcial: o pacote separado do Android 14 não foi exercitado) |
| Funciona sem internet | Regras guardadas no aparelho | Aparelho real | Bloqueio com Wi-Fi e dados desligados |
| Painel no idioma do app | Painel, avisos e sirene seguem o idioma escolhido | Aparelho real | Português e espanhol |

## Criança: pedidos, tempo extra e tarefas

| Recurso | O que faz | Marca | Evidência |
| --- | --- | --- | --- |
| Pedir liberação de app | Botão no painel; chega ao pai mesmo com o app fechado | Aparelho real | Chegou ao responsável em cerca de 1 s |
| Pedir mais tempo | 15, 30 ou 60 min; com botão Cancelar | Aparelho real | Pedido, aprovação e crédito ao vivo |
| Aprovar ou recusar | Pela notificação ou pela tela do pai | Aparelho real | Aprovação na tela do responsável |
| Tempo extra aumenta o entretenimento | O extra também vale para o limite de jogos e vídeo | Aparelho real | +30 min reabriu o YouTube |
| Tarefas | O pai cria; a criança conclui com nota; o pai aprova e o tempo entra | Aparelho real | Criar, concluir e aprovar (+10 e +15 min); repetido em 21/12 no Redmi com o APK final: tempo subiu 4h17 -> 4h22 segundos após aprovar |
| Tarefas recorrentes | Todo dia ou em dias da semana | Emulador | Criada pela tela, vista no Redmi |
| Pontos e sequência | Pontos = minutos ganhos; sequência de dias | Aparelho real | +30 pontos, sequência de 2 dias |
| Nota do pai | A criança vê o comentário da tarefa aprovada | Aparelho real | "Muito bem!" |
| Modelos de tarefa | 8 sugestões prontas | Emulador | Visto |

## Painel do responsável

| Recurso | O que faz | Marca | Evidência |
| --- | --- | --- | --- |
| Uso de hoje por app | Tempo de cada app no dia | Aparelho real | 17 min de YouTube chegaram ao pai |
| Gráfico da semana | Total por dia e apps mais usados | Emulador | Tela "Uso" |
| Contagem certa | Tela inicial, Ajustes e o próprio WardYou não contam; o mesmo celular não conta em dobro | Aparelho real | Corrigido em 2026-12-20 e hoje |
| Aviso de app novo | Push quando a criança instala um app | Emulador | Chegou no ciclo seguinte de 12 min |
| App desinstalado sai da lista | Se não tem regra do pai | Aparelho real | Redmi com a tela travada: Bússola removida, o telefone mandou sozinho "45 apps, -1" e ela saiu da lista do responsável; reinstalada, voltou ("46 apps, +1") |
| Proteção desligada | Push quando a proteção da criança cai | Aparelho real | Recebido |
| Tela da criança | Limite, pausa, apps, horários, uso, sites, tarefas | Emulador | Todas abertas com dados reais do Redmi |

## Modo idoso

| Recurso | O que faz | Marca | Evidência |
| --- | --- | --- | --- |
| Cadastro e entrada | "Este aparelho é de um idoso", código, liberação automática após aprovação | Aparelho real | Android 14: entrou direto no modo idoso após a aprovação (código digitado só no emulador) |
| Consentimento do idoso | Localização e saúde começam desligadas; o idoso decide | Aparelho real | Android 14: só após ligar, a cuidadora passou a ver a posição; a presença roda sem GPS (Wi-Fi/rede) |
| Home simples | Remédios, "Preciso de ajuda", SOS | Aparelho real | Android 14 |
| Remédios do cuidador | O cuidador cadastra horários; aparecem ao vivo | Aparelho real | Android 14: Losartana apareceu na home |
| "Tomei" | Marca a dose; dose depois do horário não aparece atrasada | Aparelho real | Android 14: "Tomado ✓", a cuidadora viu a dose |
| Lembrete de remédio | Push no minuto certo, uma vez só, com o app fechado | Aparelho real | Android 14: "Hora do remédio" às 20:15 (app aberto); app fechado só no emulador |
| Dose atrasada | Faixa vermelha | Emulador | Vista |
| "Estou bem hoje" | Check-in diário; lembrete uma vez por idoso | Aparelho real | Android 14: a cuidadora viu o check-in |
| SOS do idoso | Mesmo SOS, com posição quando o GPS volta | Aparelho real | Android 14: chegou à cuidadora com posição; encerrado pelo idoso |

## Modo viajante

| Recurso | O que faz | Marca | Evidência |
| --- | --- | --- | --- |
| Cadastro "Sou viajante" | Home própria com trajetos | Aparelho real | Android 14 |
| Criar trajeto | Agora ou agendado; o agendado só compartilha na hora | Aparelho real | Android 14: trajeto "agora" pela tela; agendado só no emulador |
| Rastreamento rápido | Compartilha por um tempo definido | Emulador | Testado |
| Convite por link ou código | Quem não é da família entra no trajeto | Aparelho real | Android 14 recebeu o push "entrou no trajeto" |
| Consentimento do companheiro | Escolhe o que compartilhar; recusa de bateria respeitada | Emulador | Conferido no servidor |
| Mapa do trajeto | Posição e bateria dos participantes | Aparelho real | Emulador; no Android 14, a posição real entrou no mapa do trajeto logo após o início |
| SOS no trajeto | Chega aos companheiros, que podem dizer "Estou indo" | Aparelho real | Android 14: chegou à companheira com posição; "Estou indo" só no emulador |
| Sair do trajeto | Para de compartilhar na hora | Emulador | Testado |
| Encerrar trajeto | O organizador encerra para todos | Aparelho real | Android 14 com o APK final: encerrado pelo servidor, o celular desligou o envio e tirou a notificação fixa 1 s depois, sem toque na tela |
| Retomar após reiniciar | Push silencioso religa o envio de posição | Emulador | Estava quebrado (o serviço de GPS não subia); corrigido. Reinício sem abrir o app: as posições voltam a cada 30 s. Conferido também SEM sobreposição e SEM isenção de bateria: o Android libera o GPS no aviso de "telefone ligado" (na MIUI depende da inicialização automática, que o diagnóstico já cobra) |
| Economia de bateria no trajeto | Andando: GPS a cada 15 s e envio a cada 30 s. Parado há 3 min: GPS desligado, posição por Wi-Fi/rede a cada 2 min e envio a cada 5 a 6 min. Com 15% de bateria ou menos: modo economia | Aparelho real | Android 14 do responsável: GPS desligado ao parar (`dumpsys location`), entregas mantidas com Doze forçado; com deslocamento simulado de 300 m, voltou a "andando" em 47 s, religou o GPS e o mapa mostrou a posição nova; o Android estimou 12,3 mAh de GPS em 16 min ligado e zero no modo parado |
| Aviso de bateria baixa | Com 15% ou menos, os companheiros recebem "Bateria baixa no trajeto", uma vez por trajeto | Aparelho real | Android 14 recebeu "Paula está com 12% de bateria (às 20:20)" |
| Aviso de celular sem bateria | O celular parou de enviar com 10% ou menos: os companheiros recebem a última posição e o horário | Aparelho real | Android 14 recebeu "parou de enviar com 8% de bateria. Última posição às 20:21" cerca de 10 min depois |

## Dois adultos e consentimento

| Recurso | O que faz | Marca | Evidência |
| --- | --- | --- | --- |
| Adulto decide a própria localização | Cada adulto liga e desliga o que compartilha | Aparelho real | Celular do responsável (Android 14): ligado, a posição real dele (bateria 83%) chegou ao segundo adulto; desligado, sumiu na hora e o celular parou de coletar (tarefa de segundo plano encerrada, notificação fixa removida) |
| Pedido e aceite mútuo | Um adulto pede, o outro aceita | Aparelho real | Emulador com duas contas; no celular do responsável, o segundo adulto apareceu no mapa da família assim que ligou o compartilhamento |
| Ninguém decide por outro adulto | Responsável não concede por outro adulto | Teste automático | 403 `ADULT_OWN_CONSENT_REQUIRED`, conferido também com a conta real do responsável |
| Texto honesto | "Fulano não está compartilhando a localização com você" | Emulador | Visto |
| Aprovação como responsável | Segundo adulto aprovado pela tela | Emulador | Testado |

## Privacidade e LGPD

| Recurso | O que faz | Marca | Evidência |
| --- | --- | --- | --- |
| Tela de consentimentos | Liga e desliga cada tipo | Emulador | Aberta e usada |
| Exportar meus dados | Arquivo com tudo o que o servidor guarda | Emulador | Arquivo gerado |
| Revogar tudo | Um botão revoga todas as permissões | Emulador | Estava quebrado de dois jeitos; corrigido. Pela tela: 1 revogada, a chave de localização apaga na hora e o aceite dos Termos fica. A criança não derruba mais o que o responsável concedeu (bateria de lançamento 74/74) |
| Apagar conta | Apaga de verdade, inclusive no servidor | Emulador | Criança apagada pelo responsável |
| Retenção | Localização 30 dias, uso 90 dias, auditoria 12 meses | Teste automático | 7/7 em 2026-12-22, banco local (expurga o banco inteiro, por isso não roda no QA) |
| Auditoria | Ações sensíveis gravadas | Teste automático | Lembretes e SOS conferidos na tabela |
| Aviso de transparência | A criança vê o que é e não é visto | Emulador | Visto |
| Divulgação em destaque | Antes de acessibilidade, uso e localização em segundo plano | Emulador | Vista; aceite gravado no servidor |

## Notificações, ajustes e idiomas

| Recurso | O que faz | Marca | Evidência |
| --- | --- | --- | --- |
| Push | SOS, pedidos, tarefas, zonas, remédios, app novo | Aparelho real | Recebidos nos telefones |
| Tocar no aviso abre a tela certa | Cada push leva onde se resolve | Emulador | Testado |
| Tempo real | Listas e mapa atualizam sem recarregar | Aparelho real | Pedidos e aprovações ao vivo |
| Perfil e foto | Nome e avatar | Emulador | Tela aberta |
| Ajustes | Notificações, privacidade, ajuda, reportar problema, compartilhar, versão | Emulador | Telas abertas |
| Quatro idiomas | Português, inglês, espanhol e francês | Emulador | Telas em português e inglês; os 4 em 2026-12-11 |
| Criança não sai da conta sozinha | "Para sair da conta, peça ao seu responsável" | Emulador | Visto hoje |
| Recursos premium escondidos | Nada cobrado no lançamento | Emulador | Nenhum aviso de pagamento |

## Sem internet

| Recurso | O que faz | Marca | Evidência |
| --- | --- | --- | --- |
| Abrir sem internet | Mostra o último perfil conhecido e a faixa "Não foi possível carregar" | Emulador | Adulto, idoso, viajante e criança |
| Telas vazias honestas | Sem dados, dizem que não carregou em vez de "nenhum item" | Emulador | Listas conferidas |
| Bloqueios sem internet | Regras da criança valem offline | Aparelho real | Redmi com Wi-Fi e dados desligados |
| Volta sozinho | Ao voltar a rede, tudo recarrega | Emulador | Testado |
| Código de liberação (criança) | A criança digita o código de 8 números ditado pelo responsável e o celular se libera por 15, 30, 60 ou 120 min, sem internet. Uso único; 5 erros travam por 15 min; filtro de sites continua | Aparelho real | Redmi em modo avião: errado recusado ("Restam 4 tentativas"), certo liberou o YouTube, repetido recusado, e às 01:05 o bloqueio voltou sozinho |
| Código de liberação (responsável) | "Liberar sem internet" na tela da criança gera o código, também sem internet | Emulador | Em modo avião o código saiu na hora e bateu com o calculado pelo servidor |
| Aviso do código usado | Quando a rede volta, o responsável recebe "fulano usou um código" e fica no registro de auditoria | Aparelho real | Push chegou ao Android 14 do responsável 9 s depois de religar a rede do Redmi |

## Uso fora do Brasil

| Recurso | O que faz | Marca | Evidência |
| --- | --- | --- | --- |
| Fuso de cada pessoa | Limite diário, tempo extra, tarefas, remédios, check-in e horários dos avisos no fuso de quem a regra trata | Emulador | Idoso no emulador em Lisboa: remédio das 04:41 (01:41 em São Paulo) avisou às 04:41:49, em inglês; "Tomei" apareceu para a cuidadora. Testes Lisboa x São Paulo, horário de verão europeu e Índia; o Redmi gravou `America/Sao_Paulo` |
| Datas no formato do país | Idioma do app + região do aparelho (en-GB, pt-PT, es-MX) | Emulador | Em en-GB a viagem mostra "Ends 22/12, 06:32" (dia/mês, 24 h) |
| Mapa no país do aparelho | Sem nenhuma posição, o mapa abre numa cidade do país em vez de São Paulo | Emulador | Em en-GB, viagem sem ninguém com posição: o mapa abriu em Londres. Na home o mapa só aparece com alguém posicionado |
| Avisos no idioma do aparelho | Os 51 tipos de push do servidor saem em português, inglês, espanhol ou francês conforme o idioma do app de quem recebe | Aparelho real | 26/12: Redmi em português recebeu "Pedido recusado"; Android 14 em inglês recebeu "Request for more time" com o app fechado, em cerca de 1 s. Emulador em inglês e no fuso de Lisboa: o servidor gravou `en\|Europe/Lisbon` e o push chegou como "Release code used". Catálogo testado nos 4 idiomas |
| Notificação fixa da viagem | O texto de reserva segue o idioma do app | Teste automático | Typecheck e testes; o texto normal já era traduzido |
| Hora, distância e semana da região | 24 h ou AM/PM, metros ou pés, semana começando no domingo ou na segunda, conforme o telefone | Emulador | Em inglês dos EUA: 9:00 PM, seletor com AM/PM, semana no domingo, zona de "490 ft" e "2 mi" |
| Fuso e idioma sem aceitar notificações | Quem recusa avisos também tem limites, tarefas e remédios no próprio fuso | Emulador | Sem permissão de notificação, o servidor recebeu idioma e fuso, com um só aparelho. No QA, remédio das 04:19 em Tóquio avisou às 04:19 de lá |
| Erros no idioma do app | Login, cadastro e tarefas mostram o erro traduzido, nunca o texto interno do servidor | Emulador | Senha errada: "Incorrect email or password."; sem rede: "Can't reach the server…" |
| E-mail, página de senha e convite em 4 idiomas | Seguem o idioma do app ou do navegador | Teste automático | `requestLanguage.test.ts` |
| Guarda dos Ajustes em qualquer idioma | Lê do próprio telefone como ele escreve "Forçar parada", "Desinstalar" etc. | Emulador | Android 14 em alemão: info do app, desinstalar e acessibilidade do WardYou barrados com painel; info do Chrome, lista de apps, lista de acessibilidade e Wi-Fi livres. Info do app, desinstalar, Chrome, lista de apps e Wi-Fi repetidos no Redmi em português |

## Diagnóstico de proteção

| Recurso | O que faz | Marca | Evidência |
| --- | --- | --- | --- |
| Cartão na home | "Proteção completa" só quando tudo o que importa está ativo | Aparelho real | Redmi verde com tudo ligado |
| Itens críticos e de degradação | 25 verificações: acessibilidade, uso, sobreposição, bateria, alarmes, localização, push e outras | Emulador | Itens aparecem e somem ao resolver |
| Aviso no telefone do pai | "A proteção no celular de Beto está desligada" | Emulador | Visto hoje |
| Autostart da Xiaomi | Lido do sistema; crítico para criança e Modo Guarda | Aparelho real | Redmi |
| Tela cheia (Android 14) | Avisa quando o SOS e o Sinal Alto não podem abrir por cima | Aparelho real | Android 14 do responsável |
| Pausa do Android | Só cobra quando o sistema não isenta | Emulador | Corrigido hoje |

## Servidor e operação

| Recurso | O que faz | Marca | Evidência |
| --- | --- | --- | --- |
| API de QA | 102 rotas, uma réplica, Brazil South | Teste automático | Seis baterias passando |
| Compatibilidade de senha | Mesmo formato do sistema antigo | Teste automático | Testes unitários |
| Limite de tentativas | Login, cadastro, convite e esqueci a senha | Teste automático | Bateria de lançamento |
| Lembretes agendados | Remédios, check-in e trajetos, uma vez cada | Teste automático | Bateria de modos com agendador |
| Corridas e duplicidade | Pedidos simultâneos não criam crédito em dobro | Teste automático | Bateria de crianças |
| Limpeza das contas de teste | Script apaga contas de teste e tudo ligado a elas | Teste automático | 367 contas removidas hoje |

## Defeitos achados e corrigidos de 2026-12-21 a 2026-12-26

| Defeito | Efeito para o usuário | Commit |
| --- | --- | --- |
| Tempo de uso contado em dobro | Uma abertura sem internet criava outro "aparelho" e a criança era bloqueada antes da hora | `091d68a` |
| Pausa do Android impossível de resolver | Com acessibilidade ligada, o item da home pedia algo que a tela do Android não deixa fazer | `a6a6328` |
| GPS sempre ligado no trajeto | O GPS ficava ligado a cada 10 s durante todo o trajeto, mesmo parado; com o app fechado o Android recusava trocar o ritmo | `4f9727a`, `02d6981` |
| Botão "Desbloquear" à esquerda | Na trava do app o botão ficava fora do centro | `9b9029c` |
| App não abria sem internet | Tela branca; agora mostra o último perfil | `3315564` |
| Pausar não agia no app aberto | Só no ciclo seguinte; agora na hora | `2ab2e45` |
| Compartilhar bloqueado no Android 14 | O diálogo do sistema caía no bloqueio e contava como uso | `2ab2e45` |
| Painel de bloqueio no idioma do telefone | Agora segue o idioma do app | `e0d6d3b` |
| Convite para quem já é membro | Dizia "código inválido" | `cd7c6da` |
| Link de convite do idoso e da criança | Levava à aba Família de adulto | `ef1d25c` |
| Limpeza do QA falhava | Deixava todas as contas de teste no banco | `fa4ff6e` |
| SOS sem rede nunca saía | Disparado sem rede, ficava em "Enviando o alerta…" para sempre e não chegava nem com a rede de volta | `700d966` |
| Alarme preso em "Enviando o alerta…" | A tela do antifurto não mostrava que o SOS já tinha saído; conferido no emulador: "The alert was sent to your family" | `9facdc4` |
| PIN pedido até três vezes no alarme | A trava do app pedia digital por cima do alarme, comendo a janela de 5 s; agora a autenticação que cala a sirene vale para o app. No emulador: destravar o aparelho + um PIN para calar, e o app abriu direto | `9facdc4` |
| Zona não mudava ao arrastar | Arrastar o alfinete só movia o mapa; agora muda o centro da zona. No emulador a zona andou cerca de 400 m e foi salva | `5ff706b` |
| Cartão de pedido velho no outro responsável | Com dois responsáveis, quem não decidiu ficava com "Aprovar/Recusar" na home para sempre (visto no celular real); agora some em segundos | `e17bf4c` |
| Tarefa recorrente paga duas vezes | Entre 21h e meia-noite a criança recebia a recompensa da mesma tarefa duas vezes no dia | `9df41e3` |
| Cadastro bloqueável por um script | Um teto global de 600 cadastros por hora: 600 cadastros falsos de um endereço barravam todos os reais | `7689e72` |
| Mapa lia o histórico inteiro | A cada 20 s, a última posição de cada membro trazia todas as posições guardadas dele | `715b242` |
| Painel de bloqueio por cima do WardYou | A criança que abria o WardYou com o painel na tela (para pedir tempo ou digitar o código) ficava com o painel por até 30 s; agora some na hora (Redmi) | `ec800c4` |
| Código offline esperava a rede | Sem internet, a tela do responsável ficava carregando; agora usa a chave guardada na hora | `6c271c6` |
| Tudo no fuso de São Paulo | Fora do Brasil o limite diário zerava na hora errada (3h em Lisboa) e o remédio do idoso tocava horas fora | `220c10e` |
| Emergência só do Brasil | O SOS mandava ligar 190 em qualquer país | `6c271c6` |
| Criança desligava o que o responsável concedeu | "Revogar tudo" pulava a regra que impede a criança de desligar a própria localização: o responsável parava de vê-la | `5b51939` |
| "Revogar tudo" apagava o aceite dos Termos | O adulto caía na tela de aceite; e o app não atualizava, a localização seguia aparecendo como concedida | `5b51939` |
| PIN ao tocar num aviso com o app aberto | Tocar numa notificação do WardYou (um SOS, por exemplo) pedia a senha de novo sem a pessoa ter saído do app | `9ad72bc` |
| PIN no meio do SOS | A janela de permissão de localização, aberta pelo próprio SOS, trancava o app: quem estava em perigo via "Desbloquear" em vez do alerta e do botão de ligar | `569f4c2` |
| Viagem não retomava depois de reiniciar | O push acordava o app mas o serviço de GPS não subia; o companheiro via a posição de antes do reinício | `f790cc5` |
| Lista de apps da criança parou de chegar | O telefone só reenviava a lista quando ela mudava; depois que o banco do QA foi recriado, o responsável via 5 apps em vez de 46. Agora reenvia ao menos uma vez por dia (Redmi: 46 apps com os nomes certos) | `a383316` |
| Painel do responsável mentia com o app da criança fechado | Mostrava a criança "desconectada desde ontem" e a acessibilidade LIGADA, enquanto o mapa a via online e a proteção estava parada (Redmi, 23/12: o MIUI matou o serviço e recusou religar). Agora a ficha segue o relato que chega com a localização; conferido no QA | `b61cf8b` |
| Aviso fixo mentia no celular da criança | Dizia "Proteção WardYou ativa — apps, sites" com o bloqueio parado havia três dias (Redmi). Agora diz "Proteção parada" e pede para religar; a troca foi conferida no emulador pelo log | `02ae2b6` |
| Alarme de roubo ao largar no sofá | Um impacto com quiques passava por arranque e tocava a sirene; agora só dispara se o movimento forte continuar | `5fa0c18` |
| Info do app sem proteção no Android 14 puro | A criança podia forçar a parada ou desinstalar o WardYou pela tela de informações do app; o Redmi não tinha esse furo | `ad5db33` |
| Desinstalar passava em outros idiomas | Com o telefone em alemão, o instalador do Google não era reconhecido | `ad5db33` |
| Painel de bloqueio preso | Dois bloqueios quase juntos deixavam um painel cobrindo o telefone, e "Fechar" não tirava | `ad5db33` |
| SOS só para uma das famílias | Quem estava em duas famílias (filho de pais separados) avisava só a primeira em ordem alfabética, sem ninguém saber. Agora chega às duas, e as duas podem responder e encerrar | `7936f6a` |
| Zonas, convite e permissões de uma família só | Quem tem duas famílias não conseguia ver as zonas, convidar nem mudar permissões na segunda. Agora escolhe a família no topo da tela; conferido no emulador | `950378d` |
| Pessoa repetida | Quem divide duas famílias com alguém via a pessoa (e a si mesmo) duas vezes na home, no mapa e na lista de crianças | `8fb344e` |
| Horários de criança nova giravam para sempre | Aberta por link, a tela de uma criança sem regras nunca carregava | `96baf2c` |

## Não testado e limites conhecidos

Não testado:

- Detecção de arranque nova com movimentos reais (sofá, mesa, bolso, andar, arranque com corrida ou moto).
- Cancelar o alarme do Modo Guarda nos 5 s com PIN (a janela real é de cerca de 2,5 s depois da trava).
- Um disparo do antifurto depois de 30 min de tela apagada num telefone real (no emulador passou em 26/12). O serviço já ficou de pé no Android 14 do responsável em 26/12: 2 h 50 min armado, 1 h 39 min com a tela apagada, sem cair, até a bateria do telefone acabar. Falta provar que o sensor seguiu lendo nesse tempo.
- Volta sozinha do Modo Guarda depois de reiniciar, no Android 14 do responsável. Já conferido nele em 26/12: voltou em 3 s quando a limpeza de apps da Xiaomi matou o WardYou, e em menos de 30 s depois de uma atualização, sem abrir o app.
- Login com Google (escondido) e o e-mail de troca de senha (o QA não tem serviço de e-mail).
- iPhone: nada foi testado; o plano é Android primeiro. O antifurto dele passou a usar a mesma regra do Android (antes um único impacto tocava a sirene), conferida só por teste automático.
- O pacote separado de compartilhar do Android 14 no celular da criança.
- Uma viagem real na rua com dados móveis e o gasto de bateria dela (no emulador, 30 min só com rede celular e tela apagada: a posição chegou ao companheiro com 9 a 33 s de atraso).

Limites conhecidos:

- Em telefones sem acelerômetro que acorda o processador (o Android 14 do responsável é um deles), o Modo Guarda mantém o processador acordado. Gasto estimado pelo Android em 26/12: 53 mAh em 2 h 50 min, cerca de 1,3% da bateria, dos quais 15 mAh foram tela do app aberto. É estimativa do sistema, não medição de corrente.
- O antifurto não detecta um roubo de quem já está correndo, e sair correndo de repente ainda pode disparar (há 5 s para cancelar).
- Dois celulares de criança com o mesmo nome contam como um.
- O organizador não remove um participante do trajeto.
- O pai vê nomes de pacote em alguns apps sem rótulo.
- Links de convite usam `wardyou://` até existirem o DNS e o `assetlinks.json` de `app.wardyou.com`.
- O filtro adulto começa desligado para uma criança nova.
- Aba anônima e navegadores dentro de outros apps não passam pelo bloqueio de sites; o Chrome mostra só o domínio na barra.
- A criança não apaga a própria conta; só o responsável.
- Um celular de criança já deslogado quando ela é removida só é liberado no próximo login.
- A lista de remédios do idoso não fica guardada para uso sem internet, de propósito: sem saber o que já foi tomado, o app poderia mandar repetir uma dose.

## O que falta fora do código

| Item | Quem resolve | Situação |
| --- | --- | --- |
| Ambiente de produção (Brazil South, uma réplica fixa) | Fundador aprova o custo; script `deploy-prod.ps1` pronto | Não existe |
| Empresa: razão social, CNPJ, endereço | Fundador | Pendente (D2) |
| Encarregado de dados (DPO) e e-mail de privacidade | Fundador | Pendente (D3) |
| Revisão jurídica de Termos e Política | Advogado | Rascunhos em `docs/legal/` |
| Conta de desenvolvedor na Play e ficha da loja | Fundador | Textos prontos em `docs/launch/02b-play-console-rascunhos.md` |
| Teste fechado com 12 testadores por 14 dias | Fundador, se a conta for pessoal | Pendente (D1) |
| AAB assinado com a chave de upload | Engenharia, após a conta | Script `build-aab.ps1` pronto |
| DNS de `app.wardyou.com` e `assetlinks.json` | Fundador | Arquivos em `docs/deeplinks/` |
| Serviço de e-mail (ACS) para troca de senha | Fundador cria; engenharia configura | Sem isso o e-mail não sai |
| Consentimento do Google publicado | Fundador | Botão escondido até lá |
| Caixa `contato@wardyou.com` | Fundador | Confirmar que existe |
| Publicar o site `apps/website` | Fundador | Pronto, não publicado |
