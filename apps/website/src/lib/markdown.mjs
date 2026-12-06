// Conversor markdown -> HTML minimo, sem dependencias.
// Cobre o que os documentos legais usam: titulos (#..######), paragrafos,
// listas (- * + e 1.) com aninhamento por indentacao, tabelas GFM, citacoes (>),
// regra horizontal, blocos de codigo (```), negrito, italico, codigo inline,
// links e quebra de linha forcada (dois espacos ou \ no fim).
// Todo texto e escapado; HTML cru no markdown NAO passa (vira texto).

export function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function slugify(text) {
  return String(text)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

/**
 * @param {string} src markdown
 * @param {{ rewriteLink?: (href: string) => string, headingOffset?: number }} [opts]
 * @returns {{ html: string, headings: { level: number, text: string, id: string }[] }}
 */
export function markdownToHtml(src, opts = {}) {
  const rewriteLink = opts.rewriteLink ?? ((h) => h);
  const headingOffset = opts.headingOffset ?? 0;
  const lines = String(src).replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  const headings = [];
  const usedIds = new Set();
  let i = 0;

  const inline = (text) => renderInline(text, rewriteLink);

  const isBlank = (l) => /^\s*$/.test(l);
  const isHeading = (l) => /^#{1,6}\s+/.test(l);
  const isFence = (l) => /^\s*```/.test(l);
  const isHr = (l) => /^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(l);
  const isQuote = (l) => /^\s{0,3}>/.test(l);
  const listMatch = (l) => /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(l);
  const isTableSep = (l) => /\|/.test(l) && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(l);
  const isTableRow = (l) => /\|/.test(l);

  while (i < lines.length) {
    const line = lines[i];

    if (isBlank(line)) { i++; continue; }

    if (isFence(line)) {
      const buf = [];
      i++;
      while (i < lines.length && !isFence(lines[i])) buf.push(lines[i++]);
      i++; // fecha a cerca
      out.push(`<pre><code>${escapeHtml(buf.join("\n"))}</code></pre>`);
      continue;
    }

    if (isHeading(line)) {
      const m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
      const level = Math.min(6, m[1].length + headingOffset);
      const text = m[2];
      let id = slugify(text) || "secao";
      let n = 2;
      while (usedIds.has(id)) id = `${slugify(text)}-${n++}`;
      usedIds.add(id);
      headings.push({ level, text: stripInline(text), id });
      out.push(`<h${level} id="${id}">${inline(text)}</h${level}>`);
      i++;
      continue;
    }

    if (isHr(line)) { out.push("<hr>"); i++; continue; }

    if (isQuote(line)) {
      const buf = [];
      while (i < lines.length && !isBlank(lines[i])) {
        if (isQuote(lines[i])) buf.push(lines[i].replace(/^\s{0,3}>\s?/, ""));
        else if (isHeading(lines[i]) || isFence(lines[i]) || isHr(lines[i])) break;
        else buf.push(lines[i]); // continuacao "preguicosa" da citacao
        i++;
      }
      const inner = markdownToHtml(buf.join("\n"), { rewriteLink, headingOffset });
      out.push(`<blockquote>${inner.html}</blockquote>`);
      continue;
    }

    if (isTableRow(line) && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = splitRow(line);
      const aligns = splitRow(lines[i + 1]).map((c) =>
        /^:-+:$/.test(c) ? "center" : /-+:$/.test(c) ? "right" : /^:-+/.test(c) ? "left" : "",
      );
      i += 2;
      const rows = [];
      while (i < lines.length && !isBlank(lines[i]) && isTableRow(lines[i])) rows.push(splitRow(lines[i++]));
      const al = (k) => (aligns[k] ? ` class="al-${aligns[k]}"` : "");
      out.push(
        `<div class="table-wrap"><table><thead><tr>${head.map((c, k) => `<th scope="col"${al(k)}>${inline(c)}</th>`).join("")}</tr></thead>` +
          `<tbody>${rows.map((r) => `<tr>${head.map((_, k) => `<td${al(k)}>${inline(r[k] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`,
      );
      continue;
    }

    if (listMatch(line)) {
      const { html, next } = parseList(lines, i, inline);
      out.push(html);
      i = next;
      continue;
    }

    // paragrafo: junta linhas ate branco ou inicio de outro bloco
    const buf = [line];
    i++;
    while (
      i < lines.length &&
      !isBlank(lines[i]) &&
      !isHeading(lines[i]) &&
      !isFence(lines[i]) &&
      !isQuote(lines[i]) &&
      !isHr(lines[i]) &&
      !listMatch(lines[i]) &&
      !(isTableRow(lines[i]) && i + 1 < lines.length && isTableSep(lines[i + 1]))
    ) {
      buf.push(lines[i++]);
    }
    out.push(`<p>${joinParagraph(buf, inline)}</p>`);
  }

  return { html: out.join("\n"), headings };
}

function joinParagraph(buf, inline) {
  // Junta ANTES de formatar: negrito/italico podem atravessar a quebra de linha.
  const joined = buf
    .map((l, k) => {
      const hard = k < buf.length - 1 && (/ {2,}$/.test(l) || /\\$/.test(l));
      const text = l.replace(/\\$/, "").trim();
      return hard ? `${text}\u0002` : text;
    })
    .join("\n");
  return inline(joined).replace(/\u0002/g, "<br>");
}

function splitRow(line) {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  const cells = [];
  let cur = "";
  for (let k = 0; k < s.length; k++) {
    if (s[k] === "\\" && s[k + 1] === "|") { cur += "|"; k++; continue; }
    if (s[k] === "|") { cells.push(cur.trim()); cur = ""; continue; }
    cur += s[k];
  }
  cells.push(cur.trim());
  return cells;
}

function parseList(lines, start, inline) {
  const first = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[start]);
  const baseIndent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const startNum = ordered ? parseInt(first[2], 10) : 1;
  const items = [];
  let i = start;
  while (i < lines.length) {
    const m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]);
    if (!m || m[1].length < baseIndent) break;
    if (m[1].length > baseIndent) break; // tratado como filho abaixo
    if (/\d/.test(m[2]) !== ordered) break;
    const item = { text: [m[3]], children: [] };
    i++;
    // continuacao e filhos
    while (i < lines.length) {
      const l = lines[i];
      if (/^\s*$/.test(l)) {
        // linha em branco: continua so se a proxima for item/continuacao indentada
        const nxt = lines[i + 1];
        if (nxt !== undefined && /^\s+/.test(nxt) && (nxt.match(/^\s*/)[0].length > baseIndent)) { i++; continue; }
        break;
      }
      const cm = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(l);
      if (cm && cm[1].length > baseIndent) {
        const sub = parseList(lines, i, inline);
        item.children.push(sub.html);
        i = sub.next;
        continue;
      }
      if (cm) break;
      const indent = l.match(/^\s*/)[0].length;
      if (indent > baseIndent || !/^\s{0,3}(#|>|```|\|)/.test(l)) {
        if (/^#{1,6}\s/.test(l.trim()) || /^>/.test(l.trim())) break;
        item.text.push(l.trim());
        i++;
        continue;
      }
      break;
    }
    items.push(item);
  }
  const tag = ordered ? "ol" : "ul";
  const startAttr = ordered && startNum !== 1 ? ` start="${startNum}"` : "";
  const html =
    `<${tag}${startAttr}>` +
    items.map((it) => `<li>${joinParagraph(it.text, inline)}${it.children.join("")}</li>`).join("") +
    `</${tag}>`;
  return { html, next: i };
}

function stripInline(text) {
  return text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_`]/g, "");
}

export function renderInline(text, rewriteLink = (h) => h) {
  // 1) separa codigo inline para nao formatar dentro dele
  const codes = [];
  let s = text.replace(/`([^`]+)`/g, (_, c) => {
    codes.push(`<code>${escapeHtml(c)}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });
  // 2) links [texto](url "titulo") e autolinks <http://...>
  const links = [];
  s = s.replace(/\[([^\]]+)\]\(\s*<?([^)\s>]+)>?(?:\s+"([^"]*)")?\s*\)/g, (_, label, href, title) => {
    const url = rewriteLink(href);
    // rewriteLink devolve "" para "nao linkar" (ex.: doc interno do repo): so o texto.
    if (url === "" || url == null) {
      links.push(formatEmphasis(escapeHtml(label)));
      return `\u0001${links.length - 1}\u0001`;
    }
    const safe = /^(https?:|mailto:|tel:|\/|#|\.)/i.test(url) ? url : "#";
    const ext = /^https?:/i.test(safe);
    const t = title ? ` title="${escapeHtml(title)}"` : "";
    const rel = ext ? ` rel="noopener noreferrer"` : "";
    links.push(`<a href="${escapeHtml(safe)}"${t}${rel}>${formatEmphasis(escapeHtml(label))}</a>`);
    return `\u0001${links.length - 1}\u0001`;
  });
  s = s.replace(/<((?:https?:\/\/|mailto:)[^>\s]+)>/g, (_, url) => {
    links.push(`<a href="${escapeHtml(url)}" rel="noopener noreferrer">${escapeHtml(url.replace(/^mailto:/, ""))}</a>`);
    return `\u0001${links.length - 1}\u0001`;
  });
  // URLs soltas (https://...) viram link
  s = escapeHtml(s).replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g, (_, pre, url) => {
    links.push(`<a href="${url}" rel="noopener noreferrer">${url}</a>`);
    return `${pre}\u0001${links.length - 1}\u0001`;
  });
  s = formatEmphasis(s);
  s = s.replace(/\u0001(\d+)\u0001/g, (_, k) => links[+k]);
  s = s.replace(/\u0000(\d+)\u0000/g, (_, k) => codes[+k]);
  return s;
}

function formatEmphasis(s) {
  return s
    .replace(/\*\*\*([\s\S]+?)\*\*\*/g, "<strong><em>$1</em></strong>")
    .replace(/\*\*([\s\S]+?)\*\*/g, "<strong>$1</strong>")
    .replace(/__([\s\S]+?)__/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*(?![\s*])([\s\S]+?)(?<!\s)\*(?!\*)/g, "$1<em>$2</em>")
    .replace(/(^|[^_\w])_(?![\s_])([\s\S]+?)(?<!\s)_(?![_\w])/g, "$1<em>$2</em>")
    .replace(/~~([\s\S]+?)~~/g, "<del>$1</del>");
}
