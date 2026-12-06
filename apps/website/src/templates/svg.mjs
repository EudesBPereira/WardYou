// Icones e mockups de telefone em SVG puro (sem prints falsos de tela).
// Todo texto que aparece dentro dos mockups vem do locale (t.mock.*).
import { escapeHtml as e } from "../lib/markdown.mjs";

const ICONS = {
  map: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z"/><circle cx="12" cy="10" r="2.5"/>',
  sos: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5.5"/><circle cx="12" cy="16.3" r=".6" fill="currentColor"/>',
  route: '<circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="6" r="2.2"/><path d="M8.2 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.8"/>',
  zone: '<circle cx="12" cy="12" r="8.5" stroke-dasharray="3 3"/><path d="M12 15.5s-3-2.6-3-5a3 3 0 0 1 6 0c0 2.4-3 5-3 5Z"/>',
  shield: '<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6L12 3Z"/><path d="m8.8 12.2 2.2 2.2 4.3-4.6"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.1A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.3C19.5 15.4 12 20 12 20Z"/><path d="M7.5 12h2.3l1.2-2 2 4 1.2-2h2.3"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/><circle cx="12" cy="15.5" r="1.2"/>',
  guardian: '<circle cx="9" cy="7.5" r="3"/><path d="M3.5 19.5c.6-3.3 2.8-5.5 5.5-5.5 1.2 0 2.3.4 3.2 1.2"/><path d="M17.5 12.5 14 14v2.4c0 2 1.5 3.6 3.5 4.1 2-.5 3.5-2.1 3.5-4.1V14l-3.5-1.5Z"/>',
  child: '<circle cx="12" cy="7" r="3.2"/><path d="M6.5 20c.4-3.6 2.7-6 5.5-6s5.1 2.4 5.5 6"/><path d="M9.5 4.6c1.2.6 3.8.6 5 0"/>',
  elder: '<circle cx="10" cy="6.5" r="3"/><path d="M5 20c.5-4 2.4-7 5-7s4.5 3 5 7"/><path d="M17.5 12.5c1.2 0 2 .8 2 2V21"/>',
  traveler: '<rect x="5.5" y="8" width="13" height="11.5" rx="2.5"/><path d="M9.5 8V6a2.5 2.5 0 0 1 5 0v2"/><path d="M9 19.5v1M15 19.5v1"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="m4.5 7 7.5 6 7.5-6"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.4 3.5 5.2 3.5 8.5s-1.1 6.1-3.5 8.5c-2.4-2.4-3.5-5.2-3.5-8.5s1.1-6.1 3.5-8.5Z"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r=".6" fill="currentColor"/>',
  play: '<path d="M5.5 3.8v16.4c0 .6.7 1 1.2.7l14-8.2a.8.8 0 0 0 0-1.4l-14-8.2c-.5-.3-1.2.1-1.2.7Z"/>',
};

/** Icone de linha 24x24, decorativo (aria-hidden). */
export function icon(name, cls = "icon") {
  const body = ICONS[name] ?? ICONS.info;
  return `<svg class="${cls}" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

// ---------------------------------------------------------------------------
// Mockups. viewBox 300x600, moldura de telefone propria.
// ---------------------------------------------------------------------------

function frame(inner, label, { dark = false } = {}) {
  const screen = dark ? "#0B1F33" : "#F4F7F8";
  return `<svg class="phone" viewBox="0 0 300 600" role="img" aria-label="${e(label)}" xmlns="http://www.w3.org/2000/svg">
  <rect x="4" y="4" width="292" height="592" rx="44" fill="#0B1F33" stroke="#3B6A8F" stroke-width="2"/>
  <rect x="14" y="14" width="272" height="572" rx="34" fill="${screen}"/>
  <rect x="118" y="24" width="64" height="16" rx="8" fill="#050F1A"/>
  <g class="phone-screen">${inner}</g>
</svg>`;
}

function statusBar(dark = false) {
  const c = dark ? "#A3DBEA" : "#5A6B7B";
  return `<text x="36" y="38" class="m-xs" fill="${c}">9:41</text>
  <rect x="236" y="30" width="22" height="10" rx="3" fill="none" stroke="${c}" stroke-width="1.4"/><rect x="238" y="32" width="14" height="6" rx="1.5" fill="${c}"/>`;
}

let clipSeq = 0; // ids unicos: o mesmo mockup pode aparecer 2x na pagina
function mapBase(y0 = 96, h = 290) {
  const cid = `mapclip${++clipSeq}`;
  return `<clipPath id="${cid}"><rect x="14" y="${y0}" width="272" height="${h}"/></clipPath>
  <g clip-path="url(#${cid})">
    <rect x="14" y="${y0}" width="272" height="${h}" fill="#EAF0F1"/>
    <rect x="170" y="${y0 + 18}" width="96" height="70" rx="14" fill="#C2EFDB"/>
    <path d="M14 ${y0 + 230} C 90 ${y0 + 200}, 150 ${y0 + 260}, 286 ${y0 + 215}" stroke="#CFEBF3" stroke-width="22" fill="none"/>
    <path d="M14 ${y0 + 120} H286 M100 ${y0} V${y0 + h} M14 ${y0 + 60} L286 ${y0 + 170} M210 ${y0} V${y0 + h}" stroke="#FFFFFF" stroke-width="9" fill="none"/>
    <path d="M14 ${y0 + 180} H286 M160 ${y0} V${y0 + h}" stroke="#FFFFFF" stroke-width="5" fill="none"/>
  </g>`;
}

function pin(x, y, initial, color) {
  return `<g class="pin">
    <circle cx="${x}" cy="${y}" r="20" fill="#FFFFFF"/>
    <circle cx="${x}" cy="${y}" r="16" fill="${color}"/>
    <text x="${x}" y="${y + 5}" text-anchor="middle" class="m-sm m-bold" fill="#FFFFFF">${e(initial)}</text>
  </g>`;
}

export function mockFamilyMap(m) {
  const inner = `${statusBar()}
  <text x="32" y="74" class="m-lg m-display" fill="#0B1F33">${e(m.familyMap)}</text>
  <circle cx="38" cy="92" r="4" fill="#1FB57A"/>
  <text x="48" y="96" class="m-xs m-bold" fill="#13724D">${e(m.allSafe)}</text>
  ${mapBase(106, 280)}
  <circle cx="218" cy="150" r="46" fill="#1875BE" fill-opacity=".10" stroke="#1875BE" stroke-width="1.5" stroke-dasharray="5 4"/>
  <text x="218" y="214" text-anchor="middle" class="m-xs m-bold" fill="#0F4873">${e(m.school)}</text>
  <text x="70" y="322" text-anchor="middle" class="m-xs m-bold" fill="#0F4873">${e(m.home)}</text>
  ${pin(218, 150, m.member2.slice(0, 1), "#1875BE")}
  ${pin(70, 290, m.member1.slice(0, 1), "#13724D")}
  ${pin(140, 222, m.member3.slice(0, 1), "#B36E05")}
  <circle class="pulse" cx="218" cy="150" r="24" fill="none" stroke="#1875BE" stroke-width="2"/>
  <g>
    <rect x="26" y="372" width="248" height="58" rx="16" fill="#FFFFFF" stroke="#DCE4E7"/>
    <circle cx="50" cy="401" r="12" fill="#E7F8F0"/>
    <path d="m44.5 401 4 4 7-8" stroke="#199463" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="70" y="397" class="m-sm m-bold" fill="#0B1F33">${e(m.arrived)}</text>
    <text x="70" y="415" class="m-xs" fill="#5A6B7B">${e(m.arrivedTime)}</text>
  </g>
  ${memberRow(450, m.member1, "#13724D", "82%", m.battery)}
  ${memberRow(500, m.member3, "#B36E05", "64%", m.battery)}`;
  return frame(inner, m.illustration);
}

function memberRow(y, name, color, pct, batteryLabel) {
  return `<g>
    <rect x="26" y="${y}" width="248" height="42" rx="12" fill="#FFFFFF"/>
    <circle cx="48" cy="${y + 21}" r="12" fill="${color}"/>
    <text x="48" y="${y + 25}" text-anchor="middle" class="m-xs m-bold" fill="#FFFFFF">${e(name.slice(0, 1))}</text>
    <text x="70" y="${y + 25}" class="m-sm m-bold" fill="#0B1F33">${e(name)}</text>
    <text x="262" y="${y + 25}" text-anchor="end" class="m-xs" fill="#5A6B7B">${e(batteryLabel)} ${e(pct)}</text>
  </g>`;
}

export function mockRoute(m) {
  const inner = `${statusBar()}
  <text x="32" y="78" class="m-lg m-display" fill="#0B1F33">${e(m.familyMap)}</text>
  ${mapBase(96, 400)}
  <path d="M60 450 C 70 380, 150 390, 150 320 S 230 230, 230 150" stroke="#1875BE" stroke-width="5" fill="none" stroke-linecap="round"/>
  <path d="M230 150 C 236 130, 240 120, 244 110" stroke="#1875BE" stroke-width="5" fill="none" stroke-dasharray="2 9" stroke-linecap="round"/>
  <circle cx="60" cy="450" r="7" fill="#FFFFFF" stroke="#1875BE" stroke-width="3"/>
  ${pin(150, 320, m.member2.slice(0, 1), "#1875BE")}
  <circle class="pulse" cx="150" cy="320" r="24" fill="none" stroke="#1875BE" stroke-width="2"/>
  <g transform="translate(232 98)"><path d="M12 30s-10-8.6-10-16.9a10 10 0 0 1 20 0C22 21.4 12 30 12 30Z" fill="#E9930A"/><circle cx="12" cy="13" r="4" fill="#FFFFFF"/></g>
  <rect x="26" y="508" width="248" height="58" rx="16" fill="#FFFFFF" stroke="#DCE4E7"/>
  <circle cx="50" cy="537" r="12" fill="#EAF6FA"/>
  <path d="M45 537h10M51 532l5 5-5 5" stroke="#1875BE" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
  <text x="70" y="533" class="m-sm m-bold" fill="#0B1F33">${e(m.member2)}</text>
  <text x="70" y="551" class="m-xs" fill="#5A6B7B">${e(m.arrivedTime)}</text>`;
  return frame(inner, m.illustration);
}

export function mockSos(m) {
  const inner = `${statusBar()}
  ${mapBase(60, 330)}
  ${pin(150, 220, "A", "#C2363B")}
  <circle class="pulse pulse-danger" cx="150" cy="220" r="26" fill="none" stroke="#E5484D" stroke-width="3"/>
  <rect x="22" y="370" width="256" height="196" rx="22" fill="#FFFFFF"/>
  <rect x="22" y="370" width="256" height="8" rx="4" fill="#C2363B"/>
  <circle cx="54" cy="412" r="18" fill="#FDECEC"/>
  <path d="M54 403v10" stroke="#C2363B" stroke-width="3" stroke-linecap="round"/><circle cx="54" cy="419" r="1.8" fill="#C2363B"/>
  <text x="82" y="408" class="m-md m-bold" fill="#98292D">${e(m.sosTitle)}</text>
  <text x="82" y="428" class="m-xs" fill="#5A6B7B">${e(m.sosBody)}</text>
  <rect x="38" y="462" width="224" height="46" rx="14" fill="#C2363B"/>
  <text x="150" y="491" text-anchor="middle" class="m-sm m-bold" fill="#FFFFFF">${e(m.sosSeen)}</text>
  <rect x="38" y="518" width="224" height="34" rx="12" fill="#F4F7F8"/>
  <text x="150" y="540" text-anchor="middle" class="m-xs m-bold" fill="#0F4873">${e(m.familyMap)}</text>`;
  return frame(inner, m.illustration);
}

export function mockChild(m) {
  const inner = `${statusBar()}
  <circle cx="150" cy="108" r="34" fill="#EAF6FA"/>
  <g transform="translate(126 84) scale(2)" stroke="#1875BE" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round">${ICONS.shield}</g>
  <text x="150" y="170" text-anchor="middle" class="m-md m-display" fill="#0B1F33">${e(m.member2)}</text>
  <rect x="26" y="194" width="248" height="96" rx="18" fill="#FFFFFF"/>
  <text x="44" y="224" class="m-xs" fill="#5A6B7B">${e(m.screenTime)}</text>
  <text x="44" y="250" class="m-lg m-display" fill="#0B1F33">${e(m.screenTimeValue)}</text>
  <rect x="44" y="264" width="212" height="10" rx="5" fill="#EAF0F1"/>
  <rect x="44" y="264" width="141" height="10" rx="5" fill="#1875BE"/>
  <rect x="26" y="302" width="248" height="64" rx="18" fill="#FFFFFF"/>
  <circle cx="54" cy="334" r="14" fill="#E7F8F0"/>
  <path d="m48 334 4 4 7-8" stroke="#199463" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
  <text x="78" y="339" class="m-sm m-bold" fill="#0B1F33">${e(m.tasks)}</text>
  <rect x="206" y="322" width="54" height="24" rx="12" fill="#E7F8F0"/>
  <text x="233" y="339" text-anchor="middle" class="m-xs m-bold" fill="#13724D">${e(m.taskReward)}</text>
  <rect x="26" y="378" width="248" height="64" rx="18" fill="#FFFFFF"/>
  <circle cx="54" cy="410" r="14" fill="#EAF6FA"/>
  <path d="M58 403a8 8 0 1 0 3 11 6.5 6.5 0 0 1-3-11Z" fill="#1875BE"/>
  <text x="78" y="406" class="m-sm m-bold" fill="#0B1F33">${e(m.bedtime)}</text>
  <text x="78" y="424" class="m-xs" fill="#5A6B7B">${e(m.bedtimeValue)}</text>
  <rect x="26" y="470" width="248" height="70" rx="22" fill="#C2363B"/>
  <text x="150" y="512" text-anchor="middle" class="m-lg m-bold" fill="#FFFFFF">SOS</text>`;
  return frame(inner, m.illustration);
}

export function mockElder(m) {
  const inner = `${statusBar()}
  <rect x="26" y="70" width="248" height="190" rx="28" fill="#C2363B"/>
  <circle cx="150" cy="140" r="34" fill="#FFFFFF" fill-opacity=".18"/>
  <text x="150" y="153" text-anchor="middle" class="m-xl m-bold" fill="#FFFFFF">SOS</text>
  <text x="150" y="226" text-anchor="middle" class="m-md m-bold" fill="#FFFFFF">${e(m.elderSos)}</text>
  <rect x="26" y="276" width="248" height="110" rx="28" fill="#E7F8F0" stroke="#8FE0BE"/>
  <circle cx="150" cy="318" r="20" fill="#1FB57A"/>
  <path d="m140 318 7 7 13-14" stroke="#FFFFFF" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
  <text x="150" y="366" text-anchor="middle" class="m-md m-bold" fill="#0D5138">${e(m.elderCheckIn)}</text>
  <rect x="26" y="402" width="248" height="84" rx="22" fill="#FFFFFF"/>
  <circle cx="58" cy="444" r="16" fill="#FCEFCC"/>
  <rect x="50" y="438" width="16" height="12" rx="6" fill="#B36E05"/>
  <text x="84" y="449" class="m-md m-bold" fill="#0B1F33">${e(m.elderMeds)}</text>
  <rect x="26" y="500" width="248" height="56" rx="18" fill="#1875BE"/>
  <text x="150" y="534" text-anchor="middle" class="m-md m-bold" fill="#FFFFFF">${e(m.elderMedsDone)}</text>`;
  return frame(inner, m.illustration);
}

export function mockGuard(m) {
  const inner = `${statusBar(true)}
  <circle cx="150" cy="230" r="96" fill="#13314D"/>
  <circle class="pulse pulse-light" cx="150" cy="230" r="70" fill="none" stroke="#77CCDE" stroke-width="2"/>
  <g transform="translate(114 194) scale(3)" stroke="#FFFFFF" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round">${ICONS.lock}</g>
  <path d="M232 196c10 10 10 58 0 68M248 182c18 18 18 78 0 96" stroke="#77CCDE" stroke-width="4" fill="none" stroke-linecap="round"/>
  <path d="M68 196c-10 10-10 58 0 68M52 182c-18 18-18 78 0 96" stroke="#77CCDE" stroke-width="4" fill="none" stroke-linecap="round"/>
  <text x="150" y="380" text-anchor="middle" class="m-md m-bold" fill="#FFFFFF">${e(m.guardSiren)}</text>
  <rect x="70" y="410" width="160" height="30" rx="15" fill="#13314D"/>
  <circle cx="90" cy="425" r="5" fill="#E9930A"/>
  <text x="102" y="430" class="m-xs m-bold" fill="#A3DBEA">${e(m.guardArmed)}</text>
  <circle cx="150" cy="520" r="30" fill="none" stroke="#A3DBEA" stroke-width="2"/>
  <path d="M140 512c3-6 17-6 20 0M136 522c6-10 22-10 28 0M142 532c3-4 13-4 16 0" stroke="#A3DBEA" stroke-width="2" fill="none" stroke-linecap="round"/>`;
  return frame(inner, m.illustration, { dark: true });
}

export const MOCK_FOR_PILLAR = {
  "mapa-da-familia": mockFamilyMap,
  "sos-silencioso": mockSos,
  trajetos: mockRoute,
  zonas: mockFamilyMap,
  "controle-parental": mockChild,
  "modo-idoso": mockElder,
  "modo-guarda": mockGuard,
};
