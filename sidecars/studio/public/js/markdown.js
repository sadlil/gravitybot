// Escaping, safe Markdown & Antigravity UI component rendering (<plugin-card>, <agent-embed>,
// sidecar:// pills, file:// links, conversation:// links, Alerts, Task Lists, Carousels, Mermaid), and timestamps.

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function mdT(key, fallback, vars) {
  if (typeof t === 'function') return t(key, vars);
  if (!vars) return fallback;
  return String(fallback).replace(/\{([a-zA-Z0-9_]+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

function relTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const locale = typeof getLocale === 'function' ? getLocale() : undefined;
  const sec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (sec < 45) return mdT('time.now', 'now');
  if (sec < 3600) return mdT('time.minutesShort', '{count}m', { count: Math.floor(sec / 60) });
  if (sec < 86400) return d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return mdT('time.yesterday', 'Yesterday');
  return d.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
}

function dayLabel(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return mdT('time.today', 'Today');
  const locale = typeof getLocale === 'function' ? getLocale() : undefined;
  const now = new Date();
  const time = d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return mdT('time.todayAt', 'Today {time}', { time });
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return mdT('time.yesterdayAt', 'Yesterday {time}', { time });
  return d.toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric' });
}

function durationText(startIso, endIso) {
  const s = Math.max(0, Math.round((Date.parse(endIso || Date.now()) - Date.parse(startIso || Date.now())) / 1000));
  if (s < 1) return mdT('time.lessThanSec', '<1s');
  if (s < 60) return mdT('time.secShort', '{s}s', { s });
  return mdT('time.minSecShort', '{m}m {s}s', { m: Math.floor(s / 60), s: s % 60 });
}

const KNOWN_PLUGIN_DISPLAY = {
  gdocs: 'Google Docs',
  gsheets: 'Google Sheets',
  gslides: 'Google Slides',
  gcalendar: 'Google Calendar',
  gmail: 'Gmail',
  gdrive: 'Google Drive',
  'gemini-api': 'Gemini API',
  'android-cli-plugin': 'Android CLI',
  'chrome-devtools-plugin': 'Chrome DevTools',
  'modern-web-guidance-plugin': 'Modern Web Guidance',
  'atlassian-twg-cli': 'Atlassian Teamwork Graph',
  'zoho-bigin': 'Zoho Bigin',
  'arize-skills': 'Arize AX',
  'n8n-skills': 'n8n',
  auth0: 'Auth0',
  canva: 'Canva',
  clickup: 'ClickUp',
  cloudflare: 'Cloudflare',
  databricks: 'Databricks',
  docusign: 'Docusign',
  figma: 'Figma',
  firebase: 'Firebase',
  gravitybot: 'GravityBot',
  invideo: 'invideo',
  looker: 'Looker',
  netlify: 'Netlify',
  browse: 'Browse'
};

function humanizePluginSlug(slug) {
  const clean = String(slug || '').trim();
  if (!clean) return 'Plugin';
  if (KNOWN_PLUGIN_DISPLAY[clean.toLowerCase()]) return KNOWN_PLUGIN_DISPLAY[clean.toLowerCase()];
  return clean
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function parsePluginCatalogId(catalogId) {
  const raw = String(catalogId || '').trim();
  const parts = raw.split('/').filter(Boolean);
  let marketplace = '';
  let kind = 'plugin';
  let name = raw;
  if (parts.length === 3) {
    [marketplace, kind, name] = parts;
  } else if (parts.length === 2) {
    [marketplace, name] = parts;
  }
  const displayName = humanizePluginSlug(name);
  const publisher = marketplace.includes('official')
    ? 'Official'
    : marketplace.includes('partners')
      ? 'Partner'
      : marketplace
        ? humanizePluginSlug(marketplace)
        : 'Marketplace';
  return { catalogId: raw, marketplace, kind: kind === 'skill' ? 'skill' : 'plugin', name, displayName, publisher };
}

function stripSelfStudioLinkClient(raw) {
  return String(raw || '')
    .replace(
      /^[ \t]*(?:(?:[-*•]\s*)?(?:open|view|manage|see)?[^.\n]{0,42}?[:\-–—]\s*)?\[[^\]]*\]\(sidecar:\/\/gravitybot\/studio\/?[^)]*\)[ \t.!]*$/gim,
      ''
    )
    .replace(/[ \t]*\[[^\]]*\]\(sidecar:\/\/gravitybot\/studio\/?[^)]*\)/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function stripMd(t) {
  return stripSelfStudioLinkClient(t)
    .replace(
      /<plugin-card[^>]*catalog-id=["']([^"']+)["'][^>]*>(?:<\/plugin-card>)?/gi,
      (_m, cid) => `[Plugin: ${parsePluginCatalogId(cid).displayName}]`
    )
    .replace(/<agent-embed[^>]*>(?:<\/agent-embed>)?/gi, '[Interactive widget]')
    .replace(/```[\s\S]*?```/g, '[code]')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_~#>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function renderPluginCardHtml(catalogId) {
  const info = parsePluginCatalogId(catalogId);
  const installedList = typeof snapshot !== 'undefined' && snapshot?.installedPlugins ? snapshot.installedPlugins : [];
  const match = installedList.find((p) => p && String(p.name || '').toLowerCase() === info.name.toLowerCase());
  const isInstalled = Boolean(match);
  const isEnabled = Boolean(match?.enabled);
  const desc = match?.description
    ? esc(match.description)
    : `${esc(info.publisher)} ${info.kind === 'skill' ? 'Skill' : 'Plugin'} · ${esc(info.catalogId)}`;

  let actionHtml = '';
  if (isInstalled && isEnabled) {
    actionHtml = `
      <span class="gb-plugin-status installed">${iconSvg('check', 12)}<span>Installed</span></span>
      <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-plugin-auth="1" title="Manage or sign in">Sign in</button>
    `;
  } else if (isInstalled && !isEnabled) {
    actionHtml = `<button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-plugin-enable="${esc(match.name)}">Enable</button>`;
  } else {
    actionHtml = `<button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-plugin-install="${esc(info.catalogId)}">Add</button>`;
  }

  return `
    <div class="gb-plugin-card" data-catalog-id="${esc(info.catalogId)}">
      <div class="gb-plugin-card-icon" aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
        </svg>
      </div>
      <div class="gb-plugin-card-body">
        <div class="gb-plugin-card-top">
          <span class="gb-plugin-card-name">${esc(info.displayName)}</span>
          <span class="gb-plugin-card-badge">${esc(info.publisher)}</span>
        </div>
        <div class="gb-plugin-card-desc">${desc}</div>
      </div>
      <div class="gb-plugin-card-actions">${actionHtml}</div>
    </div>
  `;
}

let embedSeq = 0;

function activeStudioThemeName() {
  if (document.documentElement.dataset.theme === 'light') return 'light';
  if (document.documentElement.dataset.theme === 'dark') return 'dark';
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function buildArtifactEmbedUrl(rawSrc, embedId = '') {
  const params = new URLSearchParams({ path: rawSrc, theme: activeStudioThemeName() });
  if (embedId) params.set('embedId', embedId);
  const base = `/api/artifact-embed?${params.toString()}`;
  if (typeof withEmbedTokenUrl === 'function') return withEmbedTokenUrl(base);
  return typeof withTokenUrl === 'function' ? withTokenUrl(base) : base;
}

function renderAgentEmbedHtml(rawSrc) {
  const cleanSrc = String(rawSrc || '').trim();
  const embedId = `emb_${++embedSeq}`;
  const iframeSrc = buildArtifactEmbedUrl(cleanSrc, embedId);
  const fileLabel = cleanSrc.split('/').pop() || 'Interactive widget';
  return `
    <div class="gb-agent-embed-wrap">
      <iframe
        class="gb-agent-embed"
        data-embed-id="${esc(embedId)}"
        src="${esc(iframeSrc)}"
        sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"
        loading="lazy"
        title="${esc(fileLabel)}"
      ></iframe>
      <div class="gb-agent-embed-bar">
        <span class="gb-agent-embed-label">${esc(fileLabel)}</span>
        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-open-file="${esc(cleanSrc)}">Open demo</button>
      </div>
    </div>
  `;
}

function renderAlertHtml(kindRaw, bodyHtml) {
  const kind = String(kindRaw || 'note').toLowerCase();
  const meta = {
    note: { label: 'Note', icon: 'alert' },
    tip: { label: 'Tip', icon: 'sparkles' },
    important: { label: 'Important', icon: 'alert' },
    warning: { label: 'Warning', icon: 'alert' },
    caution: { label: 'Caution', icon: 'shield' }
  }[kind] || { label: 'Note', icon: 'alert' };
  return `
    <div class="gb-alert gb-alert-${esc(kind)}" role="note">
      <div class="gb-alert-title">${iconSvg(meta.icon, 14)}<span>${esc(meta.label)}</span></div>
      <div class="gb-alert-body">${bodyHtml}</div>
    </div>
  `;
}

function renderMd(raw) {
  const cleaned = stripSelfStudioLinkClient(raw);
  if (!cleaned) return '';

  const blocks = [];
  const pushBlock = (html) => {
    const idx = blocks.length;
    blocks.push(html);
    return `\n\u0000B${idx}\u0000\n`;
  };

  // 1. Extract Carousels (````carousel ... <!-- slide --> ... ````) before escaping
  let pre = cleaned.replace(/`{4,}carousel[ \t]*\n([\s\S]*?)`{4,}/gi, (_m, inner) => {
    const slides = inner
      .split(/<!--\s*slide\s*-->/i)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!slides.length) return '';
    const slidesHtml = slides
      .map(
        (slideMd, idx) =>
          `<div class="gb-carousel-slide" data-slide-idx="${idx}" ${idx === 0 ? '' : 'hidden'}>${renderMd(slideMd)}</div>`
      )
      .join('');
    return pushBlock(`
      <div class="gb-carousel" data-carousel-cur="0" data-carousel-total="${slides.length}">
        <div class="gb-carousel-stage">${slidesHtml}</div>
        ${
          slides.length > 1
            ? `<div class="gb-carousel-nav">
                <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-carousel-step="-1" aria-label="Previous slide">Prev</button>
                <span class="gb-carousel-count">1 / ${slides.length}</span>
                <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-carousel-step="1" aria-label="Next slide">Next</button>
              </div>`
            : ''
        }
      </div>
    `);
  });

  // 2. Extract Fenced Code Blocks (including Mermaid diagrams) before custom tags
  pre = pre.replace(/```([a-zA-Z0-9_-]*)[ \t]*\n([\s\S]*?)```/g, (_m, lang, code) => {
    const rawCode = code.replace(/\n$/, '');
    const cleanCode = esc(rawCode);
    const highlightedCode = typeof highlightCodeHtml === 'function' ? highlightCodeHtml(rawCode, lang) : cleanCode;
    const idx = blocks.length;
    if (String(lang || '').toLowerCase() === 'mermaid') {
      blocks.push(`
        <div class="gb-mermaid-card">
          <div class="gb-mermaid-head">
            <span class="gb-mermaid-title">${iconSvg('layers', 13)}<span>Diagram · Mermaid</span></span>
            <button type="button" class="gb-code-copy gb-code-copy-inline" data-copy-code="${idx}">Copy</button>
          </div>
          <pre tabindex="0" data-lang="mermaid"><code>${cleanCode}</code></pre>
        </div>
      `);
    } else {
      blocks.push(
        `<pre tabindex="0" data-lang="${esc(lang)}"><button type="button" class="gb-code-copy" data-copy-code="${idx}">Copy</button><code>${highlightedCode}</code></pre>`
      );
    }
    return `\n\u0000B${idx}\u0000\n`;
  });

  // 3. Extract Antigravity Native Tags (<plugin-card>, <agent-embed>)
  pre = pre.replace(
    /<plugin-card\b[^>]*\bcatalog-id\s*=\s*["']([^"']+)["'][^>]*>(?:\s*<\/plugin-card>)?/gi,
    (_m, catalogId) => pushBlock(renderPluginCardHtml(catalogId))
  );
  pre = pre.replace(/<agent-embed\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>(?:\s*<\/agent-embed>)?/gi, (_m, src) =>
    pushBlock(renderAgentEmbedHtml(src))
  );

  // 4. Escape remaining Markdown safely
  const text = esc(pre);

  const inline = (line) => {
    const tokens = [];
    const hold = (html) => {
      const i = tokens.length;
      tokens.push(html);
      return `\u0001T${i}\u0001`;
    };

    // Inline code first so nothing inside backticks is transformed
    let s = line.replace(/`([^`]+)`/g, (_m, c) => hold(`<code>${c}</code>`));

    // Images: render local artifact/drive images inline; render external http(s) images as clickable links to prevent tracking-pixel beacons
    s = s.replace(/!\[([^\]]*)\]\(((?:https?:\/\/|file:\/\/\/|\/)[^\s)]+)\)/g, (_m, alt, rawUrl) => {
      const url = rawUrl.replace(/&amp;/g, '&');
      if (/^https?:\/\//i.test(url)) {
        return hold(`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${alt || esc(url)}</a>`);
      }
      const imgSrc = buildArtifactEmbedUrl(url);
      return hold(
        `<figure class="gb-md-figure"><img class="gb-md-img" src="${esc(imgSrc)}" alt="${alt}" loading="lazy" />${alt ? `<figcaption class="gb-md-figcaption">${alt}</figcaption>` : ''}</figure>`
      );
    });

    // Sidecar UI Plugin Navigation Pills: [Label](sidecar://<id>/<path>)
    s = s.replace(/\[([^\]]+)\]\((sidecar:\/\/[^\s)]+)\)/g, (_m, label, uri) => {
      if (/^sidecar:\/\/gravitybot\/studio\/?/i.test(uri)) return '';
      return hold(
        `<button type="button" class="gb-ag-pill" data-open-sidecar="${esc(uri)}" title="Open ${label}"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M15 3v18"/></svg><span>${label}</span></button>`
      );
    });

    // Antigravity Conversation Links: [Label](conversation://<id>)
    s = s.replace(/\[([^\]]+)\]\(conversation:\/\/([a-zA-Z0-9_-]+)\)/g, (_m, label, convId) =>
      hold(
        `<button type="button" class="gb-conv-link" data-open-conv="${esc(convId)}" title="Open conversation">${iconSvg('reply', 12)}<span>${label}</span></button>`
      )
    );

    // Antigravity File Links: [file.md](file:///abs/path#L10-L20) or [mockup.html](/abs/path/mockup.html)
    s = s.replace(/\[([^\]]+)\]\((file:\/\/\/[^\s)]+)\)/g, (_m, label, uri) => {
      const cleanUri = uri.replace(/&amp;/g, '&');
      return hold(
        `<button type="button" class="gb-file-link" data-open-file="${esc(cleanUri)}" title="${esc(cleanUri)}"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg><span>${label}</span></button>`
      );
    });
    s = s.replace(/\[([^\]]+)\]\((\/(?!\/)[^\s)]+\.[a-zA-Z0-9]{1,8}(?:#[^\s)]*)?)\)/g, (_m, label, rawPath) => {
      const cleanPath = rawPath.replace(/&amp;/g, '&');
      return hold(
        `<button type="button" class="gb-file-link" data-open-file="${esc(cleanPath)}" title="${esc(cleanPath)}"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg><span>${label}</span></button>`
      );
    });

    // Standard HTTP(S) Markdown links
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label, url) =>
      hold(`<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`)
    );

    // Bare HTTP(S) URLs
    s = s.replace(
      /(^|[\s(>])(https?:\/\/[^\s<)"]+)/g,
      (_m, preCh, url) => `${preCh}${hold(`<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`)}`
    );

    // Thread #references
    s = s.replace(/(^|[\s(])#([a-zA-Z0-9][a-zA-Z0-9_-]{1,36})\b/g, (full, preCh, tag) => {
      if (/^([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(tag)) return full;
      return `${preCh}<button type="button" class="gb-thread-ref" data-jump-name="${tag}">#${tag}</button>`;
    });

    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    s = s.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');
    // eslint-disable-next-line no-control-regex -- internal inline placeholder delimiter
    return s.replace(/\u0001T(\d+)\u0001/g, (_m, i) => tokens[Number(i)]);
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
    // eslint-disable-next-line no-control-regex -- internal block placeholder delimiter
    const b = /^\u0000B(\d+)\u0000$/.exec(line.trim());
    if (b) {
      out.push(blocks[Number(b[1])]);
      i++;
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    if (/^\s*(?:---|\*\*\*|___)\s*$/.test(line)) {
      out.push('<hr/>');
      i++;
      continue;
    }
    const h = /^(#{1,4})\s+(.+)$/.exec(line);
    if (h) {
      out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
      i++;
      continue;
    }

    // Blockquotes & GitHub/Antigravity Alerts (> [!NOTE], > [!TIP], > [!IMPORTANT], > [!WARNING], > [!CAUTION])
    if (/^\s*&gt;\s?/.test(line)) {
      const rawQLines = [];
      while (i < lines.length && /^\s*&gt;\s?/.test(lines[i])) {
        rawQLines.push(lines[i].replace(/^\s*&gt;\s?/, ''));
        i++;
      }
      const alertMatch = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i.exec((rawQLines[0] || '').trim());
      if (alertMatch) {
        const restLines = [alertMatch[2], ...rawQLines.slice(1)].filter((l) => l !== undefined);
        const bodyHtml = restLines
          .map((l) => l.trim())
          .filter(Boolean)
          .map((l) => inline(l))
          .join('<br/>');
        out.push(renderAlertHtml(alertMatch[1], bodyHtml));
      } else {
        out.push(`<blockquote>${rawQLines.map((l) => inline(l)).join('<br/>')}</blockquote>`);
      }
      continue;
    }

    // Markdown Tables
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])) {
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

    // Unordered Lists & Task Lists (- [x] / - [ ])
    if (/^\s*[-*]\s+/.test(line)) {
      const items = [];
      let isTaskList = false;
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        const content = lines[i].replace(/^\s*[-*]\s+/, '');
        const task = /^\[([ xX])\]\s+(.+)$/.exec(content);
        if (task) {
          isTaskList = true;
          const checked = task[1].toLowerCase() === 'x';
          items.push(
            `<li class="gb-task-item ${checked ? 'done' : ''}"><span class="gb-task-box" aria-hidden="true">${checked ? iconSvg('check', 11) : ''}</span><span>${inline(task[2])}</span></li>`
          );
        } else {
          items.push(`<li>${inline(content)}</li>`);
        }
        i++;
      }
      out.push(`<ul${isTaskList ? ' class="gb-task-list"' : ''}>${items.join('')}</ul>`);
      continue;
    }

    // Ordered Lists
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(`<li>${inline(lines[i].replace(/^\s*\d+\.\s+/, ''))}</li>`);
        i++;
      }
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // Paragraphs
    const para = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      // eslint-disable-next-line no-control-regex -- internal block placeholder delimiter
      !/^(#{1,4}\s+|\s*[-*]\s+|\s*\d+\.\s+|\s*&gt;\s?|\s*(?:---|\*\*\*|___)\s*$|\u0000B\d+\u0000$)/.test(lines[i])
    ) {
      para.push(inline(lines[i]));
      i++;
    }
    const renderedPara = para.filter((p) => p.trim()).join('<br/>');
    if (renderedPara) out.push(`<p>${renderedPara}</p>`);
  }
  // eslint-disable-next-line no-control-regex -- internal block placeholder delimiter
  return out.join('').replace(/\u0000B(\d+)\u0000/g, (_m, i) => blocks[Number(i)]);
}
