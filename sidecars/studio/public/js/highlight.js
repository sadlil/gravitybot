// Zero-dependency, XSS-safe syntax highlighter & structured file renderers (CSV, JSON) for Studio.

function hlEsc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const LANG_META = {
  html: { family: 'html', label: 'HTML' },
  htm: { family: 'html', label: 'HTML' },
  xml: { family: 'html', label: 'XML' },
  svg: { family: 'html', label: 'SVG' },
  vue: { family: 'html', label: 'Vue' },
  svelte: { family: 'html', label: 'Svelte' },
  astro: { family: 'html', label: 'Astro' },
  css: { family: 'css', label: 'CSS' },
  scss: { family: 'css', label: 'SCSS' },
  less: { family: 'css', label: 'Less' },
  json: { family: 'json', label: 'JSON' },
  jsonl: { family: 'json', label: 'JSONL' },
  ndjson: { family: 'json', label: 'NDJSON' },
  webmanifest: { family: 'json', label: 'JSON' },
  js: { family: 'c', label: 'JavaScript' },
  javascript: { family: 'c', label: 'JavaScript' },
  mjs: { family: 'c', label: 'JavaScript' },
  cjs: { family: 'c', label: 'JavaScript' },
  jsx: { family: 'c', label: 'JSX' },
  ts: { family: 'c', label: 'TypeScript' },
  typescript: { family: 'c', label: 'TypeScript' },
  tsx: { family: 'c', label: 'TSX' },
  go: { family: 'c', label: 'Go' },
  rs: { family: 'c', label: 'Rust' },
  rust: { family: 'c', label: 'Rust' },
  java: { family: 'c', label: 'Java' },
  kt: { family: 'c', label: 'Kotlin' },
  kotlin: { family: 'c', label: 'Kotlin' },
  swift: { family: 'c', label: 'Swift' },
  c: { family: 'c', label: 'C' },
  h: { family: 'c', label: 'C Header' },
  cpp: { family: 'c', label: 'C++' },
  cc: { family: 'c', label: 'C++' },
  hpp: { family: 'c', label: 'C++ Header' },
  cs: { family: 'c', label: 'C#' },
  csharp: { family: 'c', label: 'C#' },
  php: { family: 'c', label: 'PHP' },
  py: { family: 'hash', label: 'Python' },
  python: { family: 'hash', label: 'Python' },
  rb: { family: 'hash', label: 'Ruby' },
  ruby: { family: 'hash', label: 'Ruby' },
  sh: { family: 'hash', label: 'Shell' },
  bash: { family: 'hash', label: 'Bash' },
  zsh: { family: 'hash', label: 'Zsh' },
  shell: { family: 'hash', label: 'Shell' },
  yaml: { family: 'hash', label: 'YAML' },
  yml: { family: 'hash', label: 'YAML' },
  toml: { family: 'hash', label: 'TOML' },
  ini: { family: 'hash', label: 'INI' },
  conf: { family: 'hash', label: 'Config' },
  dockerfile: { family: 'hash', label: 'Dockerfile' },
  makefile: { family: 'hash', label: 'Makefile' },
  sql: { family: 'sql', label: 'SQL' },
  md: { family: 'md', label: 'Markdown' },
  markdown: { family: 'md', label: 'Markdown' },
  mdx: { family: 'md', label: 'MDX' },
  diff: { family: 'diff', label: 'Diff' },
  patch: { family: 'diff', label: 'Patch' },
  csv: { family: 'plain', label: 'CSV' },
  tsv: { family: 'plain', label: 'TSV' },
  txt: { family: 'plain', label: 'Text' },
  log: { family: 'plain', label: 'Log' }
};

function detectCodeLang(extOrLang, fileName = '') {
  const raw = String(extOrLang || '')
    .trim()
    .toLowerCase()
    .replace(/^\./, '');
  if (raw && LANG_META[raw]) return { key: raw, ...LANG_META[raw] };
  const base = String(fileName || '')
    .trim()
    .toLowerCase();
  if (base === 'dockerfile' || base.endsWith('.dockerfile')) return { key: 'dockerfile', ...LANG_META.dockerfile };
  if (base === 'makefile' || base === 'gnumakefile') return { key: 'makefile', ...LANG_META.makefile };
  const dot = base.lastIndexOf('.');
  if (dot >= 0) {
    const ext = base.slice(dot + 1);
    if (LANG_META[ext]) return { key: ext, ...LANG_META[ext] };
  }
  return { key: raw || 'plain', family: 'plain', label: raw ? raw.toUpperCase() : 'Text' };
}

function highlightWithRules(src, regex, classifier) {
  let out = '';
  let last = 0;
  regex.lastIndex = 0;
  let m;
  while ((m = regex.exec(src)) !== null) {
    if (m.index > last) out += hlEsc(src.slice(last, m.index));
    const res = classifier(m);
    if (typeof res === 'string') {
      out += res;
    } else if (res && res.cls) {
      out += `<span class="hl-${res.cls}">${hlEsc(m[0])}</span>`;
    } else {
      out += hlEsc(m[0]);
    }
    last = regex.lastIndex;
    if (m[0].length === 0) regex.lastIndex++;
  }
  if (last < src.length) out += hlEsc(src.slice(last));
  return out;
}

function highlightCss(src) {
  const re =
    /(\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(@[a-zA-Z_-][\w-]*)|(--[a-zA-Z0-9_-]+)|(#[0-9a-fA-F]{3,8}\b)|(!important\b)|(\b\d+(?:\.\d+)?(?:px|rem|em|vh|vw|dvh|dvw|%|s|ms|deg|fr|ch|ex)?\b)|([a-zA-Z-]+)(?=\s*:(?!:))|([a-zA-Z_-]+)(?=\s*\()/g;
  return highlightWithRules(src, re, (m) => {
    if (m[1]) return { cls: 'com' };
    if (m[2]) return { cls: 'str' };
    if (m[3]) return { cls: 'kw' };
    if (m[4]) return { cls: 'var' };
    if (m[5]) return { cls: 'num' };
    if (m[6]) return { cls: 'kw' };
    if (m[7]) return { cls: 'num' };
    if (m[8]) return { cls: 'prop' };
    if (m[9]) return { cls: 'fn' };
    return null;
  });
}

function highlightJson(src) {
  const re = /("(?:\\.|[^"\\])*")(\s*:)?|(\b(?:true|false|null)\b)|(-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)/g;
  return highlightWithRules(src, re, (m) => {
    if (m[1]) {
      if (m[2]) return `<span class="hl-prop">${hlEsc(m[1])}</span>${hlEsc(m[2])}`;
      return { cls: 'str' };
    }
    if (m[3]) return { cls: 'atom' };
    if (m[4]) return { cls: 'num' };
    return null;
  });
}

function highlightCFamily(src) {
  const re =
    /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(`(?:\\[\s\S]|[^`\\])*`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(@[a-zA-Z_]\w*)|(\b(?:const|let|var|function|async|await|return|import|export|from|default|as|class|extends|implements|interface|type|enum|if|else|for|of|in|while|do|switch|case|break|continue|try|catch|finally|throw|new|typeof|instanceof|void|delete|yield|static|public|private|protected|readonly|abstract|fn|pub|struct|impl|trait|use|mod|match|loop|mut|ref|move|package|func|defer|go|chan|select|range|map|namespace|using|override|virtual|final|synchronized|throws|sizeof|typedef|extern)\b)|(\b(?:true|false|null|undefined|NaN|Infinity|this|self|super|nil)\b)|(\b0[xX][0-9a-fA-F_]+n?\b|\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?n?\b)|(\b[A-Z][A-Za-z0-9_]*\b)|(\b[a-z_$][\w$]*)(?=\s*\()/g;
  return highlightWithRules(src, re, (m) => {
    if (m[1]) return { cls: 'com' };
    if (m[2]) return { cls: 'str' };
    if (m[3]) return { cls: 'attr' };
    if (m[4]) return { cls: 'kw' };
    if (m[5]) return { cls: 'atom' };
    if (m[6]) return { cls: 'num' };
    if (m[7]) return { cls: 'type' };
    if (m[8]) return { cls: 'fn' };
    return null;
  });
}

function highlightHashFamily(src) {
  const re =
    /(#[^\n]*)|("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(\$\{[^}]+\}|\$[a-zA-Z_]\w*)|(@[a-zA-Z_]\w*)|(^[\t ]*[a-zA-Z0-9_.-]+)(?=\s*[:=])|(\b(?:def|class|return|import|from|as|if|elif|else|for|while|in|not|and|or|is|try|except|finally|raise|with|yield|lambda|pass|break|continue|async|await|global|nonlocal|end|do|then|fi|esac|done|case|function|export|local|readonly|echo|set|FROM|RUN|CMD|COPY|ADD|ENV|ARG|WORKDIR|EXPOSE|ENTRYPOINT|VOLUME|USER|LABEL)\b)|(\b(?:True|False|None|true|false|null|yes|no|self|cls)\b)|(\b\d+(?:\.\d+)?\b)|(\b[a-z_]\w*)(?=\s*\()/gm;
  return highlightWithRules(src, re, (m) => {
    if (m[1]) return { cls: 'com' };
    if (m[2]) return { cls: 'str' };
    if (m[3]) return { cls: 'var' };
    if (m[4]) return { cls: 'attr' };
    if (m[5]) return { cls: 'prop' };
    if (m[6]) return { cls: 'kw' };
    if (m[7]) return { cls: 'atom' };
    if (m[8]) return { cls: 'num' };
    if (m[9]) return { cls: 'fn' };
    return null;
  });
}

function highlightSql(src) {
  const re =
    /(--[^\n]*|\/\*[\s\S]*?\*\/)|('(?:''|[^'])*')|(\b(?:SELECT|FROM|WHERE|AND|OR|NOT|IN|IS|NULL|AS|ON|JOIN|LEFT|RIGHT|INNER|OUTER|FULL|CROSS|GROUP|BY|ORDER|ASC|DESC|HAVING|LIMIT|OFFSET|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|ALTER|DROP|TABLE|VIEW|INDEX|PRIMARY|KEY|FOREIGN|REFERENCES|UNIQUE|DEFAULT|CONSTRAINT|DISTINCT|UNION|ALL|CASE|WHEN|THEN|ELSE|END|WITH|RECURSIVE|EXISTS|BETWEEN|LIKE|ILIKE|COUNT|SUM|AVG|MIN|MAX)\b)|(\b\d+(?:\.\d+)?\b)/gi;
  return highlightWithRules(src, re, (m) => {
    if (m[1]) return { cls: 'com' };
    if (m[2]) return { cls: 'str' };
    if (m[3]) return { cls: 'kw' };
    if (m[4]) return { cls: 'num' };
    return null;
  });
}

function highlightMarkdownSource(src) {
  return src
    .split('\n')
    .map((line) => {
      if (/^\s*```/.test(line)) return `<span class="hl-kw">${hlEsc(line)}</span>`;
      if (/^\s*#{1,6}\s/.test(line)) return `<span class="hl-tag">${hlEsc(line)}</span>`;
      if (/^\s*>\s?/.test(line)) return `<span class="hl-com">${hlEsc(line)}</span>`;
      return highlightWithRules(line, /(`[^`]+`)|(\*\*[^*]+\*\*)|(\[[^\]]+\]\([^)]+\))/g, (m) => {
        if (m[1]) return { cls: 'str' };
        if (m[2]) return { cls: 'kw' };
        if (m[3]) return { cls: 'fn' };
        return null;
      });
    })
    .join('\n');
}

function highlightDiff(src) {
  return src
    .split('\n')
    .map((line) => {
      if (/^(?:\+\+\+|---|diff --git|index )/.test(line)) return `<span class="hl-kw">${hlEsc(line)}</span>`;
      if (/^@@.*@@/.test(line)) return `<span class="hl-fn">${hlEsc(line)}</span>`;
      if (line.startsWith('+')) return `<span class="hl-add">${hlEsc(line)}</span>`;
      if (line.startsWith('-')) return `<span class="hl-del">${hlEsc(line)}</span>`;
      return hlEsc(line);
    })
    .join('\n');
}

function highlightHtmlTag(rawTag) {
  const m = /^(<\/?)([a-zA-Z0-9:_-]+)([\s\S]*?)(\/?>)$/.exec(rawTag);
  if (!m) return `<span class="hl-tag">${hlEsc(rawTag)}</span>`;
  const [, open, name, attrs, close] = m;
  const attrHtml = highlightWithRules(
    attrs,
    /([a-zA-Z0-9:@_.-]+)(\s*=\s*)("(?:[^"]*)"|'(?:[^']*)'|[^\s"'=<>`]+)|([a-zA-Z0-9:@_.-]+)/g,
    (am) => {
      if (am[1] && am[2] && am[3]) {
        return `<span class="hl-attr">${hlEsc(am[1])}</span>${hlEsc(am[2])}<span class="hl-str">${hlEsc(am[3])}</span>`;
      }
      if (am[4]) return { cls: 'attr' };
      return null;
    }
  );
  return `<span class="hl-punc">${hlEsc(open)}</span><span class="hl-tag">${hlEsc(name)}</span>${attrHtml}<span class="hl-punc">${hlEsc(close)}</span>`;
}

function highlightHtml(src) {
  const re =
    /(<!--[\s\S]*?-->)|(<!DOCTYPE[^>]*>)|(<style\b[^>]*>)([\s\S]*?)(<\/style>)|(<script\b[^>]*>)([\s\S]*?)(<\/script>)|(<\/?[a-zA-Z][a-zA-Z0-9:_-]*(?:\s+(?:[^>"']|"[^"]*"|'[^']*')*)?\s*\/?>)|(&[a-zA-Z#0-9]+;)/gi;
  return highlightWithRules(src, re, (m) => {
    if (m[1]) return { cls: 'com' };
    if (m[2]) return { cls: 'kw' };
    if (m[3] && m[5]) return `${highlightHtmlTag(m[3])}${highlightCss(m[4] || '')}${highlightHtmlTag(m[5])}`;
    if (m[6] && m[8]) return `${highlightHtmlTag(m[6])}${highlightCFamily(m[7] || '')}${highlightHtmlTag(m[8])}`;
    if (m[9]) return highlightHtmlTag(m[9]);
    if (m[10]) return { cls: 'atom' };
    return null;
  });
}

function highlightCodeHtml(code, extOrLang, fileName = '') {
  const src = String(code ?? '');
  if (!src) return '';
  const { family } = detectCodeLang(extOrLang, fileName);
  switch (family) {
    case 'html':
      return highlightHtml(src);
    case 'css':
      return highlightCss(src);
    case 'json':
      return highlightJson(src);
    case 'c':
      return highlightCFamily(src);
    case 'hash':
      return highlightHashFamily(src);
    case 'sql':
      return highlightSql(src);
    case 'md':
      return highlightMarkdownSource(src);
    case 'diff':
      return highlightDiff(src);
    default:
      return hlEsc(src);
  }
}

function splitHighlightedHtmlToLines(highlightedHtml) {
  const rawLines = String(highlightedHtml || '').split('\n');
  const openStack = [];
  return rawLines.map((line) => {
    const prefix = openStack.join('');
    const tagRe = /<(\/?)span\b([^>]*)>/g;
    let tm;
    while ((tm = tagRe.exec(line)) !== null) {
      if (tm[1] === '/') {
        openStack.pop();
      } else {
        openStack.push(`<span${tm[2]}>`);
      }
    }
    const suffix = '</span>'.repeat(openStack.length);
    return `${prefix}${line}${suffix}`;
  });
}

function markSearchInLineHtml(lineHtml, query) {
  const q = String(query || '').trim();
  if (!q) return { html: lineHtml, hits: 0 };
  const escRe = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(escRe, 'gi');
  let hits = 0;
  // Only replace inside text nodes (outside HTML tags)
  const out = lineHtml.replace(/(<[^>]+>)|([^<]+)/g, (seg, tag, txt) => {
    if (tag) return tag;
    return txt.replace(re, (m) => {
      hits++;
      return `<mark class="hl-find">${m}</mark>`;
    });
  });
  return { html: out, hits };
}

function parseLineRangeHash(hash) {
  const m = /^#L(\d+)(?:-L?(\d+))?$/i.exec(String(hash || '').trim());
  if (!m) return { start: 0, end: 0 };
  const start = Number(m[1]) || 0;
  const end = Number(m[2]) || start;
  return { start: Math.min(start, end), end: Math.max(start, end) };
}

function renderHighlightedCodeLines(code, extOrLang, { fileName = '', hash = '', searchQuery = '' } = {}) {
  const highlighted = highlightCodeHtml(code, extOrLang, fileName);
  const lines = splitHighlightedHtmlToLines(highlighted);
  const { start, end } = parseLineRangeHash(hash);
  let matchCount = 0;
  const html = lines
    .map((lineHtml, idx) => {
      const ln = idx + 1;
      const isRangeHl = start > 0 && ln >= start && ln <= end;
      let rendered = lineHtml;
      let hasHit = false;
      if (searchQuery) {
        const res = markSearchInLineHtml(lineHtml, searchQuery);
        rendered = res.html;
        hasHit = res.hits > 0;
        matchCount += res.hits;
      }
      return `<div class="gb-code-line${isRangeHl ? ' is-hl' : ''}${hasHit ? ' has-hit' : ''}" data-line="${ln}"><span class="gb-code-ln" aria-hidden="true">${ln}</span><span class="gb-code-lt">${rendered || ' '}</span></div>`;
    })
    .join('');
  return { html, lineCount: lines.length, matchCount, highlightStart: start };
}

// RFC-4180 compliant CSV / TSV parser for interactive table previews
function parseDelimitedText(text, delimiter = ',', maxRows = 500) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  const src = String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      if (rows.length >= maxRows + 1) break;
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  // Drop single trailing empty row
  if (rows.length > 1 && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') {
    rows.pop();
  }
  return rows;
}

function renderJsonTreeNode(val, keyName = null, depth = 0) {
  const keyHtml =
    keyName !== null ? `<span class="hl-prop">"${hlEsc(keyName)}"</span><span class="hl-punc">: </span>` : '';
  if (val === null) return `<div class="gb-jt-leaf">${keyHtml}<span class="hl-atom">null</span></div>`;
  const t = typeof val;
  if (t === 'boolean') return `<div class="gb-jt-leaf">${keyHtml}<span class="hl-atom">${val}</span></div>`;
  if (t === 'number') return `<div class="gb-jt-leaf">${keyHtml}<span class="hl-num">${val}</span></div>`;
  if (t === 'string') return `<div class="gb-jt-leaf">${keyHtml}<span class="hl-str">"${hlEsc(val)}"</span></div>`;
  const isArr = Array.isArray(val);
  const entries = isArr ? val.map((v, i) => [String(i), v]) : Object.entries(val);
  const openBracket = isArr ? '[' : '{';
  const closeBracket = isArr ? ']' : '}';
  if (entries.length === 0) {
    return `<div class="gb-jt-leaf">${keyHtml}<span class="hl-punc">${openBracket}${closeBracket}</span></div>`;
  }
  const openAttr = depth < 2 ? ' open' : '';
  const summaryLabel = isArr
    ? `${entries.length} item${entries.length === 1 ? '' : 's'}`
    : `${entries.length} key${entries.length === 1 ? '' : 's'}`;
  const childrenHtml = entries
    .slice(0, 300)
    .map(([k, v]) => renderJsonTreeNode(v, isArr ? null : k, depth + 1))
    .join('');
  const moreHtml =
    entries.length > 300 ? `<div class="gb-jt-leaf gb-jt-more">… ${entries.length - 300} more</div>` : '';
  return `<details class="gb-jt-node"${openAttr}><summary class="gb-jt-sum">${keyHtml}<span class="hl-punc">${openBracket}</span><span class="gb-jt-meta">${summaryLabel}</span><span class="hl-punc">${closeBracket}</span></summary><div class="gb-jt-children">${childrenHtml}${moreHtml}</div></details>`;
}
