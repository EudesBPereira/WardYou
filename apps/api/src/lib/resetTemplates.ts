// Branded HTML for the password-reset email and the self-served reset page, in
// the 4 languages. Kept dependency-free (plain template strings). The page
// submits via fetch so the API needs no form-body parser.
import type { PushLang } from "./pushMessages.js";

const NAVY = "#0B1F33";
const BRAND = "#1E88C7";
const TEAL = "#77CCDE";

interface Copy {
  subject: string;
  hello: string;
  asked: string;
  openLink: string;
  tapButton: string;
  notYou: string;
  mailTitle: string;
  createNew: string;
  tagline: string;
  pageTitle: string;
  rule: string;
  newPassword: string;
  confirm: string;
  submit: string;
  tooShort: string;
  mismatch: string;
  saving: string;
  offline: string;
  success: [string, string];
  invalid: [string, string];
  error: [string, string];
}

const COPY: Record<PushLang, Copy> = {
  pt: {
    subject: "Redefinição de senha — WardYou",
    hello: "Olá",
    asked: "Recebemos um pedido para redefinir a senha da sua conta WardYou.",
    openLink: "Abra o link abaixo para criar uma nova senha (válido por 30 minutos):",
    tapButton: "Toque no botão abaixo para criar uma nova senha. O link vale por 30 minutos.",
    notYou: "Se você não pediu isso, ignore este e-mail: sua senha continua a mesma.",
    mailTitle: "Redefinir sua senha",
    createNew: "Criar nova senha",
    tagline: "WardYou — segurança e proteção familiar",
    pageTitle: "Redefinir senha — WardYou",
    rule: "Escolha uma senha com pelo menos 8 caracteres.",
    newPassword: "Nova senha",
    confirm: "Confirmar senha",
    submit: "Redefinir senha",
    tooShort: "A senha deve ter pelo menos 8 caracteres.",
    mismatch: "As senhas não coincidem.",
    saving: "Salvando...",
    offline: "Erro de conexão. Tente novamente.",
    success: ["Senha redefinida!", "Sua senha foi alterada. Volte ao app WardYou e entre com a nova senha."],
    invalid: ["Link inválido ou expirado", "Este link não é mais válido. Peça um novo no app, em “Esqueceu a senha?”."],
    error: ["Algo deu errado", "Não foi possível redefinir a senha. Tente novamente."],
  },
  en: {
    subject: "Password reset — WardYou",
    hello: "Hello",
    asked: "We received a request to reset the password of your WardYou account.",
    openLink: "Open the link below to create a new password (valid for 30 minutes):",
    tapButton: "Tap the button below to create a new password. The link is valid for 30 minutes.",
    notYou: "If you didn't ask for this, ignore this email: your password stays the same.",
    mailTitle: "Reset your password",
    createNew: "Create new password",
    tagline: "WardYou — family safety and protection",
    pageTitle: "Reset password — WardYou",
    rule: "Choose a password with at least 8 characters.",
    newPassword: "New password",
    confirm: "Confirm password",
    submit: "Reset password",
    tooShort: "The password must be at least 8 characters.",
    mismatch: "The passwords don't match.",
    saving: "Saving...",
    offline: "Connection error. Please try again.",
    success: ["Password reset!", "Your password was changed. Go back to the WardYou app and sign in with the new one."],
    invalid: ["Invalid or expired link", "This link is no longer valid. Request a new one in the app, under “Forgot your password?”."],
    error: ["Something went wrong", "We couldn't reset the password. Please try again."],
  },
  es: {
    subject: "Restablecer contraseña — WardYou",
    hello: "Hola",
    asked: "Recibimos una solicitud para restablecer la contraseña de tu cuenta WardYou.",
    openLink: "Abre el enlace para crear una nueva contraseña (válido por 30 minutos):",
    tapButton: "Toca el botón para crear una nueva contraseña. El enlace es válido por 30 minutos.",
    notYou: "Si no lo pediste, ignora este correo: tu contraseña sigue siendo la misma.",
    mailTitle: "Restablece tu contraseña",
    createNew: "Crear nueva contraseña",
    tagline: "WardYou — seguridad y protección familiar",
    pageTitle: "Restablecer contraseña — WardYou",
    rule: "Elige una contraseña de al menos 8 caracteres.",
    newPassword: "Nueva contraseña",
    confirm: "Confirmar contraseña",
    submit: "Restablecer contraseña",
    tooShort: "La contraseña debe tener al menos 8 caracteres.",
    mismatch: "Las contraseñas no coinciden.",
    saving: "Guardando...",
    offline: "Error de conexión. Inténtalo de nuevo.",
    success: ["¡Contraseña restablecida!", "Tu contraseña se cambió. Vuelve a la app WardYou y entra con la nueva."],
    invalid: ["Enlace no válido o caducado", "Este enlace ya no es válido. Pide uno nuevo en la app, en “¿Olvidaste tu contraseña?”."],
    error: ["Algo salió mal", "No se pudo restablecer la contraseña. Inténtalo de nuevo."],
  },
  fr: {
    subject: "Réinitialisation du mot de passe — WardYou",
    hello: "Bonjour",
    asked: "Nous avons reçu une demande de réinitialisation du mot de passe de votre compte WardYou.",
    openLink: "Ouvrez le lien ci-dessous pour créer un nouveau mot de passe (valable 30 minutes) :",
    tapButton: "Touchez le bouton ci-dessous pour créer un nouveau mot de passe. Le lien est valable 30 minutes.",
    notYou: "Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail : votre mot de passe reste le même.",
    mailTitle: "Réinitialisez votre mot de passe",
    createNew: "Créer un mot de passe",
    tagline: "WardYou — sécurité et protection de la famille",
    pageTitle: "Réinitialiser le mot de passe — WardYou",
    rule: "Choisissez un mot de passe d'au moins 8 caractères.",
    newPassword: "Nouveau mot de passe",
    confirm: "Confirmer le mot de passe",
    submit: "Réinitialiser",
    tooShort: "Le mot de passe doit contenir au moins 8 caractères.",
    mismatch: "Les mots de passe ne correspondent pas.",
    saving: "Enregistrement...",
    offline: "Erreur de connexion. Réessayez.",
    success: ["Mot de passe réinitialisé !", "Votre mot de passe a été modifié. Revenez dans l'app WardYou et connectez-vous avec le nouveau."],
    invalid: ["Lien invalide ou expiré", "Ce lien n'est plus valable. Demandez-en un nouveau dans l'app, via « Mot de passe oublié ? »."],
    error: ["Une erreur s'est produite", "Impossible de réinitialiser le mot de passe. Réessayez."],
  },
};

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );
}

/** Value embedded in an inline script: JSON, and never able to close the tag. */
const js = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");

export function resetPasswordEmail(name: string, link: string, lang: PushLang): { subject: string; html: string; text: string } {
  const c = COPY[lang];
  const first = name?.trim().split(/\s+/)[0] || "";
  const hello = (who: string) => `${c.hello}${who ? " " + who : ""},`;
  const text = `${hello(first)}\n\n${c.asked}\n${c.openLink}\n\n${link}\n\n${c.notYou}`;
  const html = `<!doctype html><html lang="${lang}"><body style="margin:0;background:#EEF3F6;font-family:Segoe UI,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 0;">
    <tr><td align="center">
      <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fff;border-radius:16px;overflow:hidden;">
        <tr><td style="background:${NAVY};padding:28px 32px;">
          <span style="color:#fff;font-size:22px;font-weight:700;letter-spacing:.5px;">wardyou</span>
        </td></tr>
        <tr><td style="padding:32px;">
          <h1 style="margin:0 0 12px;font-size:20px;color:${NAVY};">${c.mailTitle}</h1>
          <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#40505C;">
            ${hello(escapeHtml(first))}<br>${c.asked} ${c.tapButton}
          </p>
          <a href="${escapeHtml(link)}" style="display:inline-block;background:${BRAND};color:#fff;text-decoration:none;padding:14px 28px;border-radius:12px;font-size:15px;font-weight:600;">${c.createNew}</a>
          <p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#8494A0;">${c.notYou}</p>
        </td></tr>
      </table>
      <p style="margin:16px 0 0;font-size:12px;color:#A6B4BE;">${c.tagline}</p>
    </td></tr>
  </table></body></html>`;
  return { subject: c.subject, html, text };
}

function shell(lang: PushLang, bodyInner: string): string {
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${COPY[lang].pageTitle}</title></head>
  <body style="margin:0;background:#EEF3F6;font-family:Segoe UI,Arial,sans-serif;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px;">
    <div style="width:100%;max-width:400px;background:#fff;border-radius:20px;padding:32px;box-shadow:0 10px 40px rgba(11,31,51,.12);">
      <div style="text-align:center;margin-bottom:8px;color:${NAVY};font-size:26px;font-weight:800;letter-spacing:.5px;">wardyou</div>
      ${bodyInner}
    </div>
  </body></html>`;
}

export function resetPage(token: string, lang: PushLang): string {
  const c = COPY[lang];
  const input = (id: string, label: string) => `<input id="${id}" type="password" placeholder="${label}" aria-label="${label}" autocomplete="new-password"
        style="width:100%;box-sizing:border-box;padding:14px;border:1px solid #D6DEE4;border-radius:12px;font-size:15px;margin-bottom:10px;">`;
  return shell(lang, `
    <h1 style="font-size:19px;color:${NAVY};text-align:center;margin:8px 0 4px;">${c.createNew}</h1>
    <p style="font-size:14px;color:#64727C;text-align:center;margin:0 0 20px;">${c.rule}</p>
    <form id="f" onsubmit="return false;">
      ${input("p1", c.newPassword)}
      ${input("p2", c.confirm)}
      <div id="msg" role="alert" style="min-height:18px;font-size:13px;color:#D14343;margin-bottom:8px;"></div>
      <button id="b" type="submit"
        style="width:100%;padding:14px;background:${BRAND};color:#fff;border:0;border-radius:12px;font-size:15px;font-weight:600;cursor:pointer;">
        ${c.submit}</button>
    </form>
    <script>
      var token=${js(token)},lang=${js(lang)};
      var T=${js({ short: c.tooShort, mismatch: c.mismatch, saving: c.saving, submit: c.submit, offline: c.offline })};
      var f=document.getElementById('f'),b=document.getElementById('b'),msg=document.getElementById('msg');
      f.addEventListener('submit',async function(){
        var p1=document.getElementById('p1').value,p2=document.getElementById('p2').value;
        msg.textContent='';
        if(p1.length<8){msg.textContent=T.short;return;}
        if(p1!==p2){msg.textContent=T.mismatch;return;}
        b.disabled=true;b.textContent=T.saving;
        try{
          var r=await fetch('/api/v1/auth/reset-password',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token:token,password:p1,lang:lang})});
          document.open();document.write(await r.text());document.close();
        }catch(e){b.disabled=false;b.textContent=T.submit;msg.textContent=T.offline;}
      });
    </script>`);
}

export function resetResultPage(kind: "success" | "invalid" | "error", lang: PushLang): string {
  const [title, message] = COPY[lang][kind];
  const color = kind === "success" ? TEAL : "#D14343";
  return shell(lang, `
    <div style="text-align:center;">
      <div style="width:56px;height:56px;border-radius:50%;background:${color}22;margin:12px auto 16px;line-height:56px;font-size:28px;color:${color};">${kind === "success" ? "✓" : "!"}</div>
      <h1 style="font-size:19px;color:${NAVY};margin:0 0 8px;">${title}</h1>
      <p style="font-size:14px;color:#64727C;margin:0;line-height:1.6;">${message}</p>
    </div>`);
}
