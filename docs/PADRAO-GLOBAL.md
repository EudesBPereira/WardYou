# Padrão global do WardYou

O WardYou é um produto mundial (decisão do fundador, 2026-12-22 e 2026-12-26). Nenhum código, texto ou
dado pode supor um país. Este documento diz como cada tipo de informação é guardada e mostrada, onde
está a função certa e o que ainda falta decidir.

**Regra que resume tudo:** o que se GUARDA é neutro; o que se MOSTRA segue o aparelho da pessoa.

| Assunto | Como se guarda | Como se mostra | Onde usar |
|---|---|---|---|
| Instante | UTC (ISO 8601) | Fuso do aparelho | `formatDateTime`, `formatDayTime`, `formatClock` em `src/lib/formatTime.ts` |
| Horário de regra (sono, remédio) | `"HH:mm"`, 24 h | 24 h ou AM/PM, conforme o relógio do telefone | `clockLabel` |
| "Hoje" de limites, tarefas e remédios | — | Dia do fuso DA PESSOA de quem é a regra | servidor: `userTimeZone(id)` + `lib/localTime.ts` |
| Ontem / amanhã | — | Pelo calendário, nunca "24 horas a menos" (horário de verão) | `new Date(y, m, d - 1, 12)` |
| Fuso desconhecido | — | UTC | `DEFAULT_TZ` |
| Dias da semana | Máscara, bit 0 = segunda | Começa no dia da região | `weekStartsOn`, `weekOrder` |
| Distância | Metros | m/km, ou pés/milhas | `formatDistance` |
| Idioma do app | pt, en, es, fr | O escolhido no app; sem escolha, o do telefone; outro idioma, inglês | `src/i18n` |
| Texto nativo (Android) | `res/values` é o padrão, em **inglês**; português fica em `values-pt` | Idioma do app | `AppBlockLang.text` |
| Push | Chave + parâmetros, nunca texto pronto | Idioma do aparelho que recebe; desconhecido, inglês | `lib/pushMessages.ts` |
| Página e e-mail do servidor | — | `?lang=`, depois `Accept-Language`, depois inglês | `lib/requestLanguage.ts` |
| Erro da API | `code` estável; `message` é só para log | `errors.<code>` traduzido, senão texto genérico | `apiErrorText` |
| Emergência | — | "Serviço de emergência local", **nunca um número** | `EmergencyNotice` |
| Mapa sem posição | — | Cidade do país do aparelho; país desconhecido, o mundo | `deviceMapRegion` |
| Botões do sistema (guarda das Configurações) | — | Lidos do próprio telefone, em qualquer idioma | `AppBlockSystemLabels.kt` |

Idioma e fuso chegam ao servidor em `PUT /devices/push-token` ou, quando a pessoa recusa notificações,
em `PUT /devices/locale`. São reenviados quando o idioma do app ou o fuso muda.

## Ao criar algo novo

1. Texto para o usuário: chave nos 4 idiomas. Nada escrito direto na tela.
2. Erro novo na API: devolva `code` e crie `errors.<code>` nos 4 idiomas.
3. Hora, data, distância ou semana: use as funções da tabela, não `toLocale*String` direto.
4. Não grave texto traduzido no banco (nome de papel, rótulo). Grave o código e traduza ao mostrar.
5. Exemplos usam `example.com`. Nenhum telefone, lei ou órgão de um país em texto comum a todos.
6. Teste com o telefone em inglês dos EUA (12 h, pés, domingo) e em um idioma que não traduzimos.

## O que ainda não é global

| Ponto | Situação |
|---|---|
| Termos e Política de Privacidade | Só em português e pela lei brasileira. Precisa de advogado |
| Idade e consentimento dos pais | 18 anos fixos (`lib/declaredAge.ts`). A idade em que a criança consente sozinha muda por país |
| Sirene do antifurto | **Backlog, por último** (fundador, 2026-12-26): criar sirenes de acordo com o país, geradas no ElevenLabs. Até lá fica o áudio atual, que segundo a auditoria tem fala em português (não foi ouvido). Arquivos: `res/raw/siren.wav` (nativo) e `assets/sounds/siren.wav` |
| Idiomas | Quatro. Sem versão separada para Portugal ou para a Espanha |
| Endereço por extenso | Montado como "rua, número" |
| Escrita da direita para a esquerda | Não preparada (árabe, hebraico) |
| Aparelhos que escondem os textos do sistema | A guarda das Configurações cai na lista fixa dos 4 idiomas |
