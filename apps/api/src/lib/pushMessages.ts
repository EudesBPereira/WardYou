/**
 * Catalogo de textos de push, nos 4 idiomas do app (pt, en, es, fr), e a regra
 * de qual idioma cada APARELHO recebe.
 *
 * O texto sai no idioma de QUEM RECEBE, nao de quem causou o evento: o
 * responsavel em Lisboa recebe em pt mesmo que a crianca use o app em ingles.
 *
 * Modulo PURO (sem Prisma, sem env): catalogo, interpolacao, resolucao de
 * idioma e agrupamento sao testaveis sem banco.
 *
 * Regras:
 *  - O texto em portugues e o ORIGINAL dos pushes (usuarios e conferencias podem
 *    depender dele): nao reescrever sem motivo.
 *  - Parametros entram como `{{nome}}`. As 4 traducoes de uma chave PRECISAM usar
 *    o mesmo conjunto de parametros (teste garante).
 *  - Horarios chegam prontos (HH:mm, no fuso da pessoa certa) como parametro.
 *  - `data` do push (type, ids) nunca passa por aqui: o app roteia o toque por ele.
 */
import { parseDeviceLocale } from "./deviceLocale.js";
import type { PushMessage } from "./fcm.js";

export const PUSH_LANGS = ["pt", "en", "es", "fr"] as const;
export type PushLang = (typeof PUSH_LANGS)[number];

/** Idioma de quem nao disse nada: ingles, como o resto do app (produto global). */
export const DEFAULT_PUSH_LANG: PushLang = "en";
/** Idioma de quem disse um idioma que nao temos (ex.: "de", "ja"). */
export const FALLBACK_PUSH_LANG: PushLang = "en";

type Text = Record<PushLang, string>;
interface Entry {
  title: Text;
  body: Text;
}

/**
 * Palavras soltas para nome ausente ("Um familiar" quando nao ha nome cadastrado).
 * Valem em qualquer lugar do texto onde entraria um nome.
 */
const WORDS = {
  yourRelative: { pt: "Seu familiar", en: "Your family member", es: "Tu familiar", fr: "Votre proche" },
  aRelative: { pt: "Um familiar", en: "A family member", es: "Un familiar", fr: "Un proche" },
  someoneInFamily: { pt: "Alguém da família", en: "Someone in the family", es: "Alguien de la familia", fr: "Quelqu'un de la famille" },
  someone: { pt: "Alguém", en: "Someone", es: "Alguien", fr: "Quelqu'un" },
  aChild: { pt: "uma criança", en: "a child", es: "un niño", fr: "un enfant" },
  yourChild: { pt: "Seu filho(a)", en: "Your child", es: "Tu hijo(a)", fr: "Votre enfant" },
  aMember: { pt: "Um membro", en: "A member", es: "Un miembro", fr: "Un membre" },
} as const satisfies Record<string, Text>;

export type PushWord = keyof typeof WORDS;
export type PushParam = string | number | { word: PushWord };
export type PushParams = Record<string, PushParam>;

/** Palavra localizada, para nome ausente: `word("aRelative")`. */
export const word = (w: PushWord): { word: PushWord } => ({ word: w });

export const PUSH_CATALOG = {
  // ── SOS ────────────────────────────────────────────────────────────────
  "sos.expired": {
    title: {
      pt: "SOS encerrado por falta de resposta",
      en: "SOS closed: no one responded",
      es: "SOS cerrado por falta de respuesta",
      fr: "SOS clôturé faute de réponse",
    },
    body: {
      pt: "Ninguém confirmou que viu seu SOS a tempo, então ele foi encerrado automaticamente. Se ainda precisar de ajuda, acione o SOS de novo.",
      en: "No one confirmed seeing your SOS in time, so it was closed automatically. If you still need help, trigger the SOS again.",
      es: "Nadie confirmó que vio tu SOS a tiempo, así que se cerró automáticamente. Si todavía necesitas ayuda, activa el SOS de nuevo.",
      fr: "Personne n'a confirmé avoir vu votre SOS à temps, il a donc été clôturé automatiquement. Si vous avez encore besoin d'aide, déclenchez à nouveau le SOS.",
    },
  },
  "sos.reminder": {
    title: {
      pt: "Seu SOS ainda está ativo",
      en: "Your SOS is still active",
      es: "Tu SOS sigue activo",
      fr: "Votre SOS est toujours actif",
    },
    body: {
      pt: "Ainda não recebemos confirmação de que alguém viu seu SOS. Está tudo bem? Se já resolveu, encerre o alerta no app.",
      en: "We haven't received confirmation that anyone saw your SOS yet. Are you OK? If it's resolved, close the alert in the app.",
      es: "Todavía no recibimos confirmación de que alguien haya visto tu SOS. ¿Estás bien? Si ya se resolvió, cierra la alerta en la app.",
      fr: "Nous n'avons pas encore reçu de confirmation que quelqu'un a vu votre SOS. Tout va bien ? Si c'est réglé, clôturez l'alerte dans l'app.",
    },
  },
  "sos.triggered": {
    title: { pt: "🆘 SOS acionado", en: "🆘 SOS triggered", es: "🆘 SOS activado", fr: "🆘 SOS déclenché" },
    body: {
      pt: "{{name}} precisa de ajuda.",
      en: "{{name}} needs help.",
      es: "{{name}} necesita ayuda.",
      fr: "{{name}} a besoin d'aide.",
    },
  },
  "sos.triggeredTrip": {
    title: { pt: "🆘 SOS no trajeto", en: "🆘 SOS on the trip", es: "🆘 SOS en el trayecto", fr: "🆘 SOS pendant le trajet" },
    body: {
      pt: "{{name}} precisa de ajuda ({{trip}}).",
      en: "{{name}} needs help ({{trip}}).",
      es: "{{name}} necesita ayuda ({{trip}}).",
      fr: "{{name}} a besoin d'aide ({{trip}}).",
    },
  },
  "sos.acknowledged": {
    title: {
      pt: "Alguém viu seu SOS",
      en: "Someone saw your SOS",
      es: "Alguien vio tu SOS",
      fr: "Quelqu'un a vu votre SOS",
    },
    body: {
      pt: "{{name}} confirmou que viu seu alerta e está a caminho.",
      en: "{{name}} confirmed seeing your alert and is on the way.",
      es: "{{name}} confirmó que vio tu alerta y va en camino.",
      fr: "{{name}} a confirmé avoir vu votre alerte et est en route.",
    },
  },
  "sos.closed": {
    title: {
      pt: "Seu SOS foi encerrado",
      en: "Your SOS was closed",
      es: "Tu SOS fue cerrado",
      fr: "Votre SOS a été clôturé",
    },
    body: {
      pt: "{{name}} encerrou o seu alerta. Se ainda precisar de ajuda, acione o SOS de novo.",
      en: "{{name}} closed your alert. If you still need help, trigger the SOS again.",
      es: "{{name}} cerró tu alerta. Si todavía necesitas ayuda, activa el SOS de nuevo.",
      fr: "{{name}} a clôturé votre alerte. Si vous avez encore besoin d'aide, déclenchez à nouveau le SOS.",
    },
  },

  // ── Trajetos ───────────────────────────────────────────────────────────
  "trip.lowBattery": {
    title: {
      pt: "Bateria baixa no trajeto",
      en: "Low battery on the trip",
      es: "Batería baja en el trayecto",
      fr: "Batterie faible pendant le trajet",
    },
    body: {
      pt: "{{name}} está com {{level}}% de bateria (às {{time}}). O WardYou passou a economizar para durar mais.",
      en: "{{name}} has {{level}}% battery (at {{time}}). WardYou is now saving power to last longer.",
      es: "{{name}} tiene {{level}}% de batería (a las {{time}}). WardYou empezó a ahorrar energía para durar más.",
      fr: "{{name}} a {{level}} % de batterie (à {{time}}). WardYou économise désormais l'énergie pour tenir plus longtemps.",
    },
  },
  "trip.deadBattery": {
    title: {
      pt: "Possível falta de bateria",
      en: "Possible dead battery",
      es: "Posible batería agotada",
      fr: "Batterie peut-être vide",
    },
    body: {
      pt: "O celular de {{name}} parou de enviar com {{level}}% de bateria. Última posição às {{time}}: toque para ver no mapa.",
      en: "{{name}}'s phone stopped sending at {{level}}% battery. Last position at {{time}}: tap to see it on the map.",
      es: "El celular de {{name}} dejó de enviar con {{level}}% de batería. Última posición a las {{time}}: toca para verla en el mapa.",
      fr: "Le téléphone de {{name}} a cessé d'envoyer à {{level}} % de batterie. Dernière position à {{time}} : touchez pour la voir sur la carte.",
    },
  },
  "trip.startedSharing": {
    title: { pt: "{{trip}}", en: "{{trip}}", es: "{{trip}}", fr: "{{trip}}" },
    body: {
      pt: "O trajeto começou. Sua localização está sendo compartilhada até o fim dele.",
      en: "The trip has started. Your location is being shared until it ends.",
      es: "El trayecto comenzó. Tu ubicación se comparte hasta que termine.",
      fr: "Le trajet a commencé. Votre position est partagée jusqu'à la fin.",
    },
  },
  "trip.started": {
    title: { pt: "{{trip}}", en: "{{trip}}", es: "{{trip}}", fr: "{{trip}}" },
    body: { pt: "O trajeto começou.", en: "The trip has started.", es: "El trayecto comenzó.", fr: "Le trajet a commencé." },
  },
  "trip.closed": {
    title: { pt: "{{trip}}", en: "{{trip}}", es: "{{trip}}", fr: "{{trip}}" },
    body: { pt: "Trajeto encerrado.", en: "Trip ended.", es: "Trayecto finalizado.", fr: "Trajet terminé." },
  },
  "trip.joined": {
    title: { pt: "{{trip}}", en: "{{trip}}", es: "{{trip}}", fr: "{{trip}}" },
    body: {
      pt: "{{name}} entrou no trajeto.",
      en: "{{name}} joined the trip.",
      es: "{{name}} se unió al trayecto.",
      fr: "{{name}} a rejoint le trajet.",
    },
  },

  // ── Idoso ──────────────────────────────────────────────────────────────
  "elder.medication": {
    title: {
      pt: "💊 Hora do remédio",
      en: "💊 Medication time",
      es: "💊 Hora del medicamento",
      fr: "💊 C'est l'heure du médicament",
    },
    body: { pt: "{{med}}", en: "{{med}}", es: "{{med}}", fr: "{{med}}" },
  },
  "elder.medicationDose": {
    title: {
      pt: "💊 Hora do remédio",
      en: "💊 Medication time",
      es: "💊 Hora del medicamento",
      fr: "💊 C'est l'heure du médicament",
    },
    body: {
      pt: "{{med}} — {{dosage}}",
      en: "{{med}} — {{dosage}}",
      es: "{{med}} — {{dosage}}",
      fr: "{{med}} — {{dosage}}",
    },
  },
  "elder.checkInReminder": {
    title: {
      pt: "💚 Como você está hoje?",
      en: "💚 How are you today?",
      es: "💚 ¿Cómo estás hoy?",
      fr: "💚 Comment allez-vous aujourd'hui ?",
    },
    body: {
      pt: "Toque para avisar sua família de que está tudo bem.",
      en: "Tap to let your family know you're OK.",
      es: "Toca para avisar a tu familia que estás bien.",
      fr: "Touchez pour prévenir votre famille que tout va bien.",
    },
  },
  "elder.inactivity": {
    title: {
      pt: "⚠️ Sem sinal hoje",
      en: "⚠️ No sign of life today",
      es: "⚠️ Sin señales hoy",
      fr: "⚠️ Pas de nouvelles aujourd'hui",
    },
    body: {
      pt: "{{name}} ainda não confirmou que está bem hoje. Que tal ligar?",
      en: "{{name}} hasn't confirmed being OK today. How about a call?",
      es: "{{name}} todavía no confirmó que está bien hoy. ¿Y si lo llamas?",
      fr: "{{name}} n'a pas encore confirmé que tout va bien aujourd'hui. Et si vous l'appeliez ?",
    },
  },
  "elder.checkedIn": {
    title: {
      pt: "💚 Check-in recebido",
      en: "💚 Check-in received",
      es: "💚 Check-in recibido",
      fr: "💚 Check-in reçu",
    },
    body: {
      pt: "{{name}} confirmou que está bem hoje.",
      en: "{{name}} confirmed being OK today.",
      es: "{{name}} confirmó que está bien hoy.",
      fr: "{{name}} a confirmé que tout va bien aujourd'hui.",
    },
  },

  // ── Conta / familia ────────────────────────────────────────────────────
  "account.deletedChildSelf": {
    title: { pt: "Conta excluída", en: "Account deleted", es: "Cuenta eliminada", fr: "Compte supprimé" },
    body: {
      pt: "{{name}} teve a conta excluída no próprio aparelho. A proteção deste aparelho foi encerrada.",
      en: "{{name}}'s account was deleted on their own device. Protection on that device has ended.",
      es: "La cuenta de {{name}} fue eliminada en su propio dispositivo. La protección de ese dispositivo terminó.",
      fr: "Le compte de {{name}} a été supprimé sur son propre appareil. La protection de cet appareil a pris fin.",
    },
  },
  "account.deletedChild": {
    title: { pt: "Conta excluída", en: "Account deleted", es: "Cuenta eliminada", fr: "Compte supprimé" },
    body: {
      pt: "{{name}} teve a conta excluída. A proteção deste aparelho foi encerrada.",
      en: "{{name}}'s account was deleted. Protection on that device has ended.",
      es: "La cuenta de {{name}} fue eliminada. La protección de ese dispositivo terminó.",
      fr: "Le compte de {{name}} a été supprimé. La protection de cet appareil a pris fin.",
    },
  },
  "family.promotedDeleted": {
    title: {
      pt: "Você agora administra a família",
      en: "You now manage the family",
      es: "Ahora administras la familia",
      fr: "Vous gérez maintenant la famille",
    },
    body: {
      pt: "O administrador anterior excluiu a conta, então você passou a administrar esta família.",
      en: "The previous administrator deleted their account, so you now manage this family.",
      es: "El administrador anterior eliminó su cuenta, así que ahora administras esta familia.",
      fr: "L'administrateur précédent a supprimé son compte, vous gérez donc maintenant cette famille.",
    },
  },
  "family.promotedLeft": {
    title: {
      pt: "Você agora administra a família",
      en: "You now manage the family",
      es: "Ahora administras la familia",
      fr: "Vous gérez maintenant la famille",
    },
    body: {
      pt: "O administrador anterior saiu, então você passou a administrar esta família.",
      en: "The previous administrator left, so you now manage this family.",
      es: "El administrador anterior salió, así que ahora administras esta familia.",
      fr: "L'administrateur précédent est parti, vous gérez donc maintenant cette famille.",
    },
  },
  "family.dissolved": {
    title: { pt: "Família encerrada", en: "Family closed", es: "Familia cerrada", fr: "Famille fermée" },
    body: {
      pt: "O responsável excluiu a conta e a família foi encerrada.",
      en: "The guardian deleted their account and the family was closed.",
      es: "El responsable eliminó su cuenta y la familia fue cerrada.",
      fr: "Le responsable a supprimé son compte et la famille a été fermée.",
    },
  },
  "location.resumed": {
    title: {
      pt: "Localização reativada",
      en: "Location turned back on",
      es: "Ubicación reactivada",
      fr: "Position réactivée",
    },
    body: {
      pt: "{{name}} voltou a compartilhar a localização.",
      en: "{{name}} is sharing their location again.",
      es: "{{name}} volvió a compartir su ubicación.",
      fr: "{{name}} partage de nouveau sa position.",
    },
  },
  "location.disabled": {
    title: {
      pt: "Localização desativada",
      en: "Location turned off",
      es: "Ubicación desactivada",
      fr: "Position désactivée",
    },
    body: {
      pt: "A localização de {{name}} foi desativada.",
      en: "{{name}}'s location was turned off.",
      es: "La ubicación de {{name}} fue desactivada.",
      fr: "La position de {{name}} a été désactivée.",
    },
  },
  "family.removed": {
    title: {
      pt: "Você saiu da família",
      en: "You left the family",
      es: "Saliste de la familia",
      fr: "Vous avez quitté la famille",
    },
    body: {
      pt: "Um administrador tirou você de “{{family}}”. Essa família não vê mais seus dados.",
      en: "An administrator removed you from “{{family}}”. That family can no longer see your data.",
      es: "Un administrador te sacó de “{{family}}”. Esa familia ya no ve tus datos.",
      fr: "Un administrateur vous a retiré de « {{family}} ». Cette famille ne voit plus vos données.",
    },
  },
  "family.memberLeft": {
    title: {
      pt: "Alguém saiu da família",
      en: "Someone left the family",
      es: "Alguien salió de la familia",
      fr: "Quelqu'un a quitté la famille",
    },
    body: {
      pt: "{{name}} saiu de “{{family}}”.",
      en: "{{name}} left “{{family}}”.",
      es: "{{name}} salió de “{{family}}”.",
      fr: "{{name}} a quitté « {{family}} ».",
    },
  },
  "family.memberRemoved": {
    title: {
      pt: "Alguém foi removido da família",
      en: "Someone was removed from the family",
      es: "Alguien fue eliminado de la familia",
      fr: "Quelqu'un a été retiré de la famille",
    },
    body: {
      pt: "{{name}} não faz mais parte de “{{family}}”.",
      en: "{{name}} is no longer part of “{{family}}”.",
      es: "{{name}} ya no forma parte de “{{family}}”.",
      fr: "{{name}} ne fait plus partie de « {{family}} ».",
    },
  },
  "family.joinRequest": {
    title: {
      pt: "Novo pedido de entrada",
      en: "New request to join",
      es: "Nueva solicitud de ingreso",
      fr: "Nouvelle demande d'adhésion",
    },
    body: {
      pt: "{{name}} pediu para entrar na sua família.",
      en: "{{name}} asked to join your family.",
      es: "{{name}} pidió unirse a tu familia.",
      fr: "{{name}} a demandé à rejoindre votre famille.",
    },
  },
  "family.approved": {
    title: {
      pt: "Entrada aprovada",
      en: "Request approved",
      es: "Ingreso aprobado",
      fr: "Adhésion approuvée",
    },
    body: {
      pt: "Você já faz parte da família no WardYou.",
      en: "You are now part of the family on WardYou.",
      es: "Ya formas parte de la familia en WardYou.",
      fr: "Vous faites maintenant partie de la famille sur WardYou.",
    },
  },

  // ── Controle parental ──────────────────────────────────────────────────
  "parental.disabledBy": {
    title: { pt: "Proteção desligada", en: "Protection turned off", es: "Protección desactivada", fr: "Protection désactivée" },
    body: {
      pt: "{{actor}} desligou a proteção de {{child}}.",
      en: "{{actor}} turned off protection for {{child}}.",
      es: "{{actor}} desactivó la protección de {{child}}.",
      fr: "{{actor}} a désactivé la protection de {{child}}.",
    },
  },
  "parental.uninstallOff": {
    title: {
      pt: "⚠️ Proteção contra desinstalação removida",
      en: "⚠️ Uninstall protection removed",
      es: "⚠️ Protección contra desinstalación eliminada",
      fr: "⚠️ Protection contre la désinstallation retirée",
    },
    body: {
      pt: "{{name}} desativou a proteção do WardYou. O app pode ser desinstalado — verifique o aparelho.",
      en: "{{name}} turned off WardYou's protection. The app can now be uninstalled — check the device.",
      es: "{{name}} desactivó la protección de WardYou. La app puede desinstalarse — revisa el dispositivo.",
      fr: "{{name}} a désactivé la protection de WardYou. L'app peut être désinstallée — vérifiez l'appareil.",
    },
  },
  "parental.protectionOff": {
    title: {
      pt: "⚠️ Proteção desativada",
      en: "⚠️ Protection turned off",
      es: "⚠️ Protección desactivada",
      fr: "⚠️ Protection désactivée",
    },
    body: {
      pt: "A proteção do aparelho de {{name}} foi desativada. Toque para verificar.",
      en: "Protection on {{name}}'s device was turned off. Tap to check.",
      es: "La protección del dispositivo de {{name}} fue desactivada. Toca para revisar.",
      fr: "La protection de l'appareil de {{name}} a été désactivée. Touchez pour vérifier.",
    },
  },
  "parental.protectionStopped": {
    title: {
      pt: "⚠️ Proteção desativada",
      en: "⚠️ Protection turned off",
      es: "⚠️ Protección desactivada",
      fr: "⚠️ Protection désactivée",
    },
    body: {
      pt: "O serviço de proteção parou no aparelho de {{name}}. Toque para verificar.",
      en: "The protection service stopped on {{name}}'s device. Tap to check.",
      es: "El servicio de protección se detuvo en el dispositivo de {{name}}. Toca para revisar.",
      fr: "Le service de protection s'est arrêté sur l'appareil de {{name}}. Touchez pour vérifier.",
    },
  },
  "parental.loggedOut": {
    title: {
      pt: "⚠️ Proteção desligada",
      en: "⚠️ Protection turned off",
      es: "⚠️ Protección desactivada",
      fr: "⚠️ Protection désactivée",
    },
    body: {
      pt: "{{name}} saiu da conta neste aparelho; a proteção foi desligada.",
      en: "{{name}} signed out on this device; protection was turned off.",
      es: "{{name}} cerró sesión en este dispositivo; la protección se desactivó.",
      fr: "{{name}} s'est déconnecté(e) sur cet appareil ; la protection a été désactivée.",
    },
  },
  "parental.silent": {
    title: {
      pt: "Aparelho sem sinal",
      en: "Device not responding",
      es: "Dispositivo sin señal",
      fr: "Appareil sans signal",
    },
    body: {
      pt: "O aparelho de {{name}} não reporta há {{hours}} h. Pode estar desligado, sem internet ou sem a proteção ativa.",
      en: "{{name}}'s device hasn't reported in {{hours}} h. It may be off, offline, or without protection active.",
      es: "El dispositivo de {{name}} no reporta hace {{hours}} h. Puede estar apagado, sin internet o sin la protección activa.",
      fr: "L'appareil de {{name}} ne donne plus signe de vie depuis {{hours}} h. Il est peut-être éteint, sans internet ou sans la protection active.",
    },
  },
  "newApp.one": {
    title: {
      pt: "📲 {{name}} instalou um app",
      en: "📲 {{name}} installed an app",
      es: "📲 {{name}} instaló una app",
      fr: "📲 {{name}} a installé une app",
    },
    body: {
      pt: "{{apps}}. Toque para ver e decidir se libera.",
      en: "{{apps}}. Tap to review and decide whether to allow it.",
      es: "{{apps}}. Toca para ver y decidir si la permites.",
      fr: "{{apps}}. Touchez pour voir et décider de l'autoriser.",
    },
  },
  "newApp.many": {
    title: {
      pt: "📲 {{name}} instalou {{count}} apps",
      en: "📲 {{name}} installed {{count}} apps",
      es: "📲 {{name}} instaló {{count}} apps",
      fr: "📲 {{name}} a installé {{count}} apps",
    },
    body: {
      pt: "{{apps}}. Toque para ver e decidir se libera.",
      en: "{{apps}}. Tap to review and decide whether to allow them.",
      es: "{{apps}}. Toca para ver y decidir si las permites.",
      fr: "{{apps}}. Touchez pour voir et décider de les autoriser.",
    },
  },
  "newApp.manyMore": {
    title: {
      pt: "📲 {{name}} instalou {{count}} apps",
      en: "📲 {{name}} installed {{count}} apps",
      es: "📲 {{name}} instaló {{count}} apps",
      fr: "📲 {{name}} a installé {{count}} apps",
    },
    body: {
      pt: "{{apps}} e mais {{rest}}. Toque para ver e decidir se libera.",
      en: "{{apps}} and {{rest}} more. Tap to review and decide whether to allow them.",
      es: "{{apps}} y {{rest}} más. Toca para ver y decidir si las permites.",
      fr: "{{apps}} et {{rest}} de plus. Touchez pour voir et décider de les autoriser.",
    },
  },
  "extra.requested": {
    title: {
      pt: "Pedido de mais tempo",
      en: "Request for more time",
      es: "Solicitud de más tiempo",
      fr: "Demande de temps supplémentaire",
    },
    body: {
      pt: "{{name}} pediu +{{minutes}} min de tela.",
      en: "{{name}} asked for +{{minutes}} min of screen time.",
      es: "{{name}} pidió +{{minutes}} min de pantalla.",
      fr: "{{name}} a demandé +{{minutes}} min d'écran.",
    },
  },
  "extra.approved": {
    title: {
      pt: "Tempo extra aprovado",
      en: "Extra time approved",
      es: "Tiempo extra aprobado",
      fr: "Temps supplémentaire accordé",
    },
    body: {
      pt: "Você ganhou +{{minutes}} min de tela.",
      en: "You got +{{minutes}} min of screen time.",
      es: "Ganaste +{{minutes}} min de pantalla.",
      fr: "Tu as gagné +{{minutes}} min d'écran.",
    },
  },
  "extra.rejected": {
    title: { pt: "Pedido recusado", en: "Request declined", es: "Solicitud rechazada", fr: "Demande refusée" },
    body: {
      pt: "Seu pedido de mais tempo foi recusado.",
      en: "Your request for more time was declined.",
      es: "Tu solicitud de más tiempo fue rechazada.",
      fr: "Ta demande de temps supplémentaire a été refusée.",
    },
  },
  "app.requested": {
    title: {
      pt: "Pedido de liberação de app",
      en: "App access request",
      es: "Solicitud para liberar una app",
      fr: "Demande de déblocage d'une app",
    },
    body: {
      pt: "{{name}} pediu para usar {{app}}.",
      en: "{{name}} asked to use {{app}}.",
      es: "{{name}} pidió usar {{app}}.",
      fr: "{{name}} a demandé à utiliser {{app}}.",
    },
  },
  "app.allowed": {
    title: { pt: "App liberado", en: "App allowed", es: "App liberada", fr: "App débloquée" },
    body: {
      pt: "Seus responsáveis liberaram {{app}}.",
      en: "Your guardians allowed {{app}}.",
      es: "Tus responsables liberaron {{app}}.",
      fr: "Tes responsables ont débloqué {{app}}.",
    },
  },
  "app.denied": {
    title: {
      pt: "Pedido não aprovado",
      en: "Request not approved",
      es: "Solicitud no aprobada",
      fr: "Demande non approuvée",
    },
    body: {
      pt: "Seus responsáveis não liberaram {{app}} agora.",
      en: "Your guardians did not allow {{app}} right now.",
      es: "Tus responsables no liberaron {{app}} por ahora.",
      fr: "Tes responsables n'ont pas débloqué {{app}} pour le moment.",
    },
  },
  "task.created": {
    title: { pt: "Nova tarefa 🎯", en: "New task 🎯", es: "Nueva tarea 🎯", fr: "Nouvelle tâche 🎯" },
    body: {
      pt: "\"{{task}}\" — conclua e ganhe +{{minutes}} min.",
      en: "\"{{task}}\" — finish it and earn +{{minutes}} min.",
      es: "\"{{task}}\" — complétala y gana +{{minutes}} min.",
      fr: "« {{task}} » — termine-la et gagne +{{minutes}} min.",
    },
  },
  "task.completed": {
    title: { pt: "Tarefa concluída", en: "Task completed", es: "Tarea completada", fr: "Tâche terminée" },
    body: {
      pt: "{{name}} concluiu \"{{task}}\" e aguarda aprovação.",
      en: "{{name}} completed \"{{task}}\" and is waiting for approval.",
      es: "{{name}} completó \"{{task}}\" y espera aprobación.",
      fr: "{{name}} a terminé « {{task}} » et attend votre approbation.",
    },
  },
  "task.approved": {
    title: { pt: "Tarefa aprovada", en: "Task approved", es: "Tarea aprobada", fr: "Tâche approuvée" },
    body: {
      pt: "\"{{task}}\" aprovada — você ganhou +{{minutes}} min.",
      en: "\"{{task}}\" approved — you earned +{{minutes}} min.",
      es: "\"{{task}}\" aprobada — ganaste +{{minutes}} min.",
      fr: "« {{task}} » approuvée — tu as gagné +{{minutes}} min.",
    },
  },
  "task.rejected": {
    title: { pt: "Tarefa não aprovada", en: "Task not approved", es: "Tarea no aprobada", fr: "Tâche non approuvée" },
    body: {
      pt: "\"{{task}}\" foi recusada. Veja o retorno do responsável.",
      en: "\"{{task}}\" was declined. See your guardian's feedback.",
      es: "\"{{task}}\" fue rechazada. Mira la respuesta de tu responsable.",
      fr: "« {{task}} » a été refusée. Consulte le retour de ton responsable.",
    },
  },
  "offline.used": {
    title: {
      pt: "Código de liberação usado",
      en: "Release code used",
      es: "Código de liberación usado",
      fr: "Code de déblocage utilisé",
    },
    body: {
      pt: "{{name}} usou um código: {{minutes}} min liberados às {{time}} (horário do aparelho).",
      en: "{{name}} used a code: {{minutes}} min unlocked at {{time}} (device time).",
      es: "{{name}} usó un código: {{minutes}} min liberados a las {{time}} (hora del dispositivo).",
      fr: "{{name}} a utilisé un code : {{minutes}} min débloquées à {{time}} (heure de l'appareil).",
    },
  },

  // ── Zonas ──────────────────────────────────────────────────────────────
  "zone.entered": {
    title: {
      pt: "📍 {{name}} chegou em {{zone}}",
      en: "📍 {{name}} arrived at {{zone}}",
      es: "📍 {{name}} llegó a {{zone}}",
      fr: "📍 {{name}} est arrivé(e) à {{zone}}",
    },
    body: {
      pt: "Toque para ver no mapa.",
      en: "Tap to see it on the map.",
      es: "Toca para verlo en el mapa.",
      fr: "Touchez pour voir sur la carte.",
    },
  },
  "zone.left": {
    title: {
      pt: "📍 {{name}} saiu de {{zone}}",
      en: "📍 {{name}} left {{zone}}",
      es: "📍 {{name}} salió de {{zone}}",
      fr: "📍 {{name}} a quitté {{zone}}",
    },
    body: {
      pt: "Toque para ver no mapa.",
      en: "Tap to see it on the map.",
      es: "Toca para verlo en el mapa.",
      fr: "Touchez pour voir sur la carte.",
    },
  },
} as const satisfies Record<string, Entry>;

export type PushKey = keyof typeof PUSH_CATALOG;

/** Idioma de UM valor de `devices.PushLanguage`; `null` quando o aparelho nao disse nada. */
export function languageOfDeviceValue(raw: string | null | undefined): PushLang | null {
  const language = parseDeviceLocale(raw).language;
  if (!language) return null;
  const two = language.slice(0, 2).toLowerCase();
  return (PUSH_LANGS as readonly string[]).includes(two) ? (two as PushLang) : FALLBACK_PUSH_LANG;
}

/** Regra completa: idioma conhecido, senao `en` para idioma desconhecido, `pt` para nada. */
export function resolvePushLanguage(raw: string | null | undefined): PushLang {
  return languageOfDeviceValue(raw) ?? DEFAULT_PUSH_LANG;
}

function paramText(p: PushParam, lang: PushLang): string {
  if (typeof p === "object") return WORDS[p.word][lang];
  return String(p);
}

export function interpolate(template: string, params: PushParams | undefined, lang: PushLang): string {
  return template.replace(/\{\{(\w+)\}\}/g, (whole, name: string) => {
    const p = params?.[name];
    return p === undefined ? whole : paramText(p, lang);
  });
}

/** Texto final de um push no idioma pedido. */
export function renderPush(key: PushKey, params: PushParams | undefined, lang: PushLang): { title: string; body: string } {
  const e: Entry = PUSH_CATALOG[key];
  return { title: interpolate(e.title[lang], params, lang), body: interpolate(e.body[lang], params, lang) };
}

/** Nomes `{{x}}` de um template, ordenados (para o teste de paridade entre idiomas). */
export function placeholdersOf(template: string): string[] {
  return [...new Set([...template.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]))].sort();
}

export interface LangDevice {
  UserId: string;
  PushLanguage: string | null;
  LastSeenAt: Date | null;
}

/**
 * Idioma de cada aparelho. Quem nao informou idioma herda o do aparelho mais
 * recentemente visto DO MESMO USUARIO que informou (uma pessoa nao troca de
 * idioma entre o celular e o tablet por acaso); sem nenhum, `pt`.
 */
export function groupDevicesByLanguage<T extends LangDevice>(devices: T[]): Map<PushLang, T[]> {
  const best = new Map<string, { lang: PushLang; seen: number }>();
  for (const d of devices) {
    const lang = languageOfDeviceValue(d.PushLanguage);
    if (!lang) continue;
    const seen = d.LastSeenAt?.getTime() ?? 0;
    const cur = best.get(d.UserId);
    if (!cur || seen > cur.seen) best.set(d.UserId, { lang, seen });
  }
  const groups = new Map<PushLang, T[]>();
  for (const d of devices) {
    const lang = languageOfDeviceValue(d.PushLanguage) ?? best.get(d.UserId)?.lang ?? DEFAULT_PUSH_LANG;
    const g = groups.get(lang);
    if (g) g.push(d);
    else groups.set(lang, [d]);
  }
  return groups;
}

/**
 * Push descrito por CHAVE do catalogo (em vez de titulo/corpo literais): o
 * remetente (services/pushService.ts) o transforma no idioma de cada aparelho.
 * O resto dos campos e igual ao PushMessage e segue intacto, `data` inclusive.
 */
export interface PushSpec extends Omit<PushMessage, "title" | "body" | "dataOnly"> {
  key: PushKey;
  params?: PushParams;
}

export type PushInput = PushSpec | PushMessage;

export function isPushSpec(m: PushInput): m is PushSpec {
  return "key" in m;
}

/** O PushMessage final de um spec, no idioma pedido. */
export function messageFor(spec: PushSpec, lang: PushLang): PushMessage {
  const { key, params, ...rest } = spec;
  return { ...rest, ...renderPush(key, params, lang) };
}

/**
 * Splits one push into the messages to send. A literal PushMessage goes to every
 * device as is; a keyed PushSpec is written once per language, in the language
 * of each recipient DEVICE, so one family with phones in different languages
 * gets each phone its own text. `data` is never touched.
 */
export function messagesPerLanguage<T extends LangDevice>(devices: T[], input: PushInput): Array<{ devices: T[]; message: PushMessage }> {
  if (!isPushSpec(input)) return [{ devices, message: input }];
  return [...groupDevicesByLanguage(devices)].map(([lang, group]) => ({ devices: group, message: messageFor(input, lang) }));
}
