// Escaping, safe Markdown rendering, and timestamp helpers.

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function relTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const sec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (sec < 45) return 'now';
  if (sec < 3600) return `${Math.floor(sec / 60)}m`;
  if (sec < 86400) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function dayLabel(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Today';
  const now = new Date();
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `Today ${time}`;
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `Yesterday ${time}`;
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

function durationText(startIso, endIso) {
  const s = Math.max(0, Math.round((Date.parse(endIso || Date.now()) - Date.parse(startIso || Date.now())) / 1000));
  if (s < 1) return '<1s';
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

function stripMd(t) {
  return String(t || '')
    .replace(/```[\s\S]*?```/g, '[code]')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_~#>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function renderMd(raw) {
  const escaped = esc(String(raw || ''));
  const blocks = [];
  const text = escaped.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_m, lang, code) => {
    const idx = blocks.length;
    blocks.push(`<pre tabindex="0" data-lang="${lang}"><button type="button" class="gb-code-copy" data-copy-code="${idx}">Copy</button><code>${code.replace(/\n$/, '')}</code></pre>`);
    return `\u0000B${idx}\u0000`;
  });

  const inline = (line) => {
    const codes = [];
    let s = line.replace(/`([^`]+)`/g, (_m, c) => {
      const i = codes.length;
      codes.push(`<code>${c}</code>`);
      return `\u0001C${i}\u0001`;
    });
    s = s.replace(/\[([^\]]+)\]\(((?:https?|sidecar):\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    s = s.replace(/(^|[\s(>])(https?:\/\/[^\s<)"]+)/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
    s = s.replace(/(^|[\s(])#([a-zA-Z0-9][a-zA-Z0-9_-]{1,36})\b/g, (full, pre, tag) => {
      if (/^([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(tag)) return full;
      return `${pre}<button type="button" class="gb-thread-ref" data-jump-name="${tag}">#${tag}</button>`;
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    s = s.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');
    return s.replace(/\u0001C(\d+)\u0001/g, (_m, i) => codes[Number(i)]);
  };

  const splitTableRow = (row) =>
    row
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((cell) => cell.trim());

  const lines = text.split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const b = /^\u0000B(\d+)\u0000$/.exec(line.trim());
    if (b) { out.push(blocks[Number(b[1])]); i++; continue; }
    if (!line.trim()) { i++; continue; }
    if (/^\s*(?:---|\*\*\*|___)\s*$/.test(line)) { out.push('<hr/>'); i++; continue; }
    const h = /^(#{1,4})\s+(.+)$/.exec(line);
    if (h) { out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i++; continue; }
    if (/^\s*&gt;\s?/.test(line)) {
      const qLines = [];
      while (i < lines.length && /^\s*&gt;\s?/.test(lines[i])) {
        qLines.push(inline(lines[i].replace(/^\s*&gt;\s?/, '')));
        i++;
      }
      out.push(`<blockquote>${qLines.join('<br/>')}</blockquote>`);
      continue;
    }
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      i += 2;
      const bodyRows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        bodyRows.push(splitTableRow(lines[i]));
        i++;
      }
      const headHtml = `<thead><tr>${headers.map((c) => `<th scope="col">${inline(c)}</th>`).join('')}</tr></thead>`;
      const bodyHtml = bodyRows.length
        ? `<tbody>${bodyRows.map((r) => `<tr>${headers.map((_, idx) => `<td>${inline(r[idx] || '')}</td>`).join('')}</tr>`).join('')}</tbody>`
        : '';
      out.push(`<table>${headHtml}${bodyHtml}</table>`);
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(`<li>${inline(lines[i].replace(/^\s*[-*]\s+/, ''))}</li>`);
        i++;
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(`<li>${inline(lines[i].replace(/^\s*\d+\.\s+/, ''))}</li>`);
        i++;
      }
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }
    const para = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4}\s+|\s*[-*]\s+|\s*\d+\.\s+|\s*&gt;\s?|\s*(?:---|\*\*\*|___)\s*$|\u0000B\d+\u0000$)/.test(lines[i])
    ) {
      para.push(inline(lines[i]));
      i++;
    }
    out.push(`<p>${para.join('<br/>')}</p>`);
  }
  return out.join('').replace(/\u0000B(\d+)\u0000/g, (_m, i) => blocks[Number(i)]);
}
