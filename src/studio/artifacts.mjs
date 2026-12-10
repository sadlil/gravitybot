// Safe brain/computer-scoped artifact inspection and inline HTML/media embed serving for Studio.

import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, extname, resolve, sep } from 'node:path';
import { getCandidateBrainDirs, getComputerRootDir, loadState } from '../store/index.mjs';

const MAX_ARTIFACT_PREVIEW_BYTES = 250_000;

const IMAGE_MIMES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp'
};

const AUDIO_EXTS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac']);
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v']);

const ASSET_MIMES = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
  '.aac': 'audio/aac',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4'
};

const TEXT_EXTS = new Set([
  '.md',
  '.markdown',
  '.mdx',
  '.txt',
  '.json',
  '.jsonl',
  '.ndjson',
  '.webmanifest',
  '.css',
  '.scss',
  '.less',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.jsx',
  '.py',
  '.sh',
  '.bash',
  '.zsh',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.swift',
  '.c',
  '.cpp',
  '.cc',
  '.h',
  '.hpp',
  '.cs',
  '.rb',
  '.php',
  '.sql',
  '.xml',
  '.yaml',
  '.yml',
  '.toml',
  '.ini',
  '.conf',
  '.cfg',
  '.csv',
  '.tsv',
  '.log',
  '.diff',
  '.patch',
  '.svg',
  '.html',
  '.htm',
  '.vue',
  '.svelte',
  '.astro',
  '.graphql',
  '.gql',
  '.proto',
  '.tf',
  '.hcl',
  '.mmd',
  '.mermaid',
  '.gitignore',
  '.dockerignore',
  '.editorconfig'
]);

export function classifyArtifactKind(ext) {
  if (ext === '.html' || ext === '.htm') return 'html';
  if (ext === '.svg') return 'svg';
  if (IMAGE_MIMES[ext]) return 'image';
  if (ext === '.pdf') return 'pdf';
  if (AUDIO_EXTS.has(ext)) return 'audio';
  if (VIDEO_EXTS.has(ext)) return 'video';
  if (ext === '.md' || ext === '.markdown' || ext === '.mdx') return 'markdown';
  if (ext === '.csv' || ext === '.tsv') return 'csv';
  if (ext === '.json' || ext === '.jsonl' || ext === '.ndjson' || ext === '.webmanifest') return 'json';
  if (TEXT_EXTS.has(ext)) return 'text';
  return 'binary';
}

export function resolveAllowedArtifactPath(rawPath) {
  const trimmed = String(rawPath || '').trim();
  if (!trimmed) return { ok: false, status: 400, error: 'path is required' };
  let fsPath = trimmed;
  if (fsPath.startsWith('file://')) {
    try {
      fsPath = decodeURIComponent(new URL(fsPath).pathname);
    } catch {
      return { ok: false, status: 400, error: 'invalid file URI' };
    }
  } else {
    const hashIdx = fsPath.indexOf('#');
    if (hashIdx >= 0) fsPath = fsPath.slice(0, hashIdx);
    const qIdx = fsPath.indexOf('?');
    if (qIdx >= 0) fsPath = fsPath.slice(0, qIdx);
  }
  const resolved = resolve(fsPath);
  if (!existsSync(resolved)) return { ok: false, status: 404, error: 'Artifact not found' };
  let realTarget = resolved;
  let st;
  try {
    realTarget = realpathSync(resolved);
    st = statSync(realTarget);
  } catch {
    return { ok: false, status: 404, error: 'Artifact not found' };
  }
  if (!st.isFile()) return { ok: false, status: 400, error: 'Artifact path is not a file' };

  const extraRoots = [];
  try {
    const bots = loadState().bots || [];
    for (const b of bots) {
      const comp = b?.computer;
      if (!comp) continue;
      if (Array.isArray(comp.mountedDirs)) {
        for (const m of comp.mountedDirs) {
          if (m?.path) extraRoots.push(String(m.path));
        }
      }
      if (comp.hostConsentGrantedAt && Array.isArray(comp.allowedPaths)) {
        for (const ap of comp.allowedPaths) {
          if (ap) extraRoots.push(String(ap));
        }
      }
    }
  } catch {
    // ignore state read issues
  }

  const allowedRoots = [...getCandidateBrainDirs(), getComputerRootDir(), ...extraRoots].map((d) => {
    try {
      return existsSync(d) ? realpathSync(d) : resolve(d);
    } catch {
      return resolve(d);
    }
  });
  const inAllowed = allowedRoots.some((root) => realTarget === root || realTarget.startsWith(`${root}${sep}`));
  const inBrowserProfile = realTarget.split(sep).includes('browser-profile');
  if (!inAllowed || inBrowserProfile) {
    return { ok: false, status: 403, error: 'Artifact outside allowed brain or computer directory' };
  }
  const ext = extname(realTarget).toLowerCase();
  return { ok: true, realTarget, ext, name: basename(realTarget), size: st.size };
}

export function rewriteLocalHtmlRefs(html, baseDir, tokenQuery) {
  const rewriteAttr = (match, prefix, quote, val) => {
    const trimmed = String(val || '').trim();
    if (
      !trimmed ||
      trimmed.startsWith('#') ||
      trimmed.startsWith('//') ||
      trimmed.startsWith('/api/artifact-embed') ||
      /^(https?:|data:|blob:|mailto:|tel:|javascript:)/i.test(trimmed)
    ) {
      return match;
    }
    let targetPath = '';
    let hash = '';
    const hashIdx = trimmed.indexOf('#');
    const noHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
    if (hashIdx >= 0) hash = trimmed.slice(hashIdx);
    const qIdx = noHash.indexOf('?');
    const clean = qIdx >= 0 ? noHash.slice(0, qIdx) : noHash;
    if (!clean) return match;
    if (/^file:\/\//i.test(clean)) {
      try {
        targetPath = decodeURIComponent(new URL(clean).pathname);
      } catch {
        return match;
      }
    } else if (clean.startsWith('/')) {
      targetPath = clean;
    } else {
      targetPath = resolve(baseDir, clean);
    }
    const rewritten = `/api/artifact-embed?path=${encodeURIComponent(targetPath)}${tokenQuery}${hash}`;
    return `${prefix}${quote}${rewritten}${quote}`;
  };
  return html
    .replace(/(<(?:img|script|source|iframe|audio|video)\b[^>]*?\bsrc\s*=\s*)(["'])([^"']+)\2/gi, rewriteAttr)
    .replace(/(<link\b[^>]*?\bhref\s*=\s*)(["'])([^"']+)\2/gi, rewriteAttr);
}

export function buildArtifactEmbedShim({ themeParam, embedId, baseDir, isStandalone, isFullView }) {
  return `<style id="gb-embed-tokens">
:where(:root){color-scheme:${themeParam};--background:${themeParam === 'light' ? '#ffffff' : '#111113'};--content:${themeParam === 'light' ? '#ffffff' : '#111113'};--card:${themeParam === 'light' ? '#f7f7f9' : '#1c1c20'};--sidebar:${themeParam === 'light' ? '#f7f7f8' : '#0d0d0f'};--border:${themeParam === 'light' ? 'rgba(17,24,39,0.1)' : 'rgba(255,255,255,0.09)'};--card-border:${themeParam === 'light' ? 'rgba(17,24,39,0.1)' : 'rgba(255,255,255,0.09)'};--foreground:${themeParam === 'light' ? '#111827' : '#ececf1'};--muted-foreground:${themeParam === 'light' ? '#4b5563' : '#9ca3af'};--placeholder:${themeParam === 'light' ? '#9ca3af' : '#6b7280'};--code-foreground:${themeParam === 'light' ? '#1f2937' : '#e5e7eb'};--primary:#3b82f6;--primary-foreground:#ffffff;--secondary:${themeParam === 'light' ? '#eef0f4' : '#26262c'};--secondary-foreground:${themeParam === 'light' ? '#111827' : '#ececf1'};--accent:#3b82f6;--link:${themeParam === 'light' ? '#2563eb' : '#60a5fa'};--success:#10b981;--warning:#f59e0b;--error:#ef4444;--chart-1:#3b82f6;--chart-2:#8b5cf6;--chart-3:#10b981;--chart-4:#f59e0b;--chart-5:#ec4899;--chart-6:#06b6d4;}
:where(html,body){margin:0;padding:0;background:${isFullView ? 'var(--background)' : 'transparent'};color:var(--foreground);font:14px/1.5 "Google Sans",system-ui,sans-serif;}
</style>
<script>
(function(){
  var eid=${JSON.stringify(embedId)};
  var currentDir=${JSON.stringify(baseDir)};
  var isStandalone=${JSON.stringify(isStandalone)};
  var isFullView=${JSON.stringify(isFullView)};
  function report(){
    if(!eid||isFullView)return;
    try{
      var h=Math.max(document.documentElement.scrollHeight,document.body?document.body.scrollHeight:0);
      window.parent&&window.parent.postMessage({type:'gb-embed-resize',embedId:eid,height:Math.min(Math.max(h,60),520)},'*');
    }catch(e){}
  }
  function resolveLocalHref(rawHref){
    if(!rawHref)return null;
    var h=String(rawHref).trim();
    if(!h||h.charAt(0)==='#'||/^(https?:|mailto:|tel:|javascript:|data:|blob:)/i.test(h))return null;
    var hashIdx=h.indexOf('#');
    var hash=hashIdx>=0?h.slice(hashIdx):'';
    var noHash=hashIdx>=0?h.slice(0,hashIdx):h;
    var qIdx=noHash.indexOf('?');
    var clean=qIdx>=0?noHash.slice(0,qIdx):noHash;
    if(!clean||clean.indexOf('/api/artifact-embed')===0)return null;
    var targetPath='';
    if(/^file:\\/\\//i.test(clean)){
      try{targetPath=decodeURIComponent(new URL(clean).pathname);}catch(e){return null;}
    }else if(clean.charAt(0)==='/'){
      try{targetPath=decodeURIComponent(clean);}catch(e){targetPath=clean;}
    }else{
      try{
        var base='file://'+currentDir.replace(/\\/?$/,'/');
        targetPath=decodeURIComponent(new URL(clean,base).pathname);
      }catch(e){return null;}
    }
    return {path:targetPath,hash:hash};
  }
  function buildEmbedUrl(targetPath,hash,standaloneMode){
    var cur=new URL(window.location.href);
    var p=new URLSearchParams();
    p.set('path',targetPath);
    if(cur.searchParams.get('theme'))p.set('theme',cur.searchParams.get('theme'));
    if(!standaloneMode&&eid)p.set('embedId',eid);
    if(standaloneMode)p.set('standalone','1');
    if(cur.searchParams.get('embedToken'))p.set('embedToken',cur.searchParams.get('embedToken'));
    else if(cur.searchParams.get('token'))p.set('token',cur.searchParams.get('token'));
    return '/api/artifact-embed?'+p.toString()+(hash||'');
  }
  document.addEventListener('click',function(ev){
    var el=ev.target&&ev.target.closest?ev.target.closest('a[href]'):null;
    if(!el)return;
    var rawHref=el.getAttribute('href')||'';
    if(!rawHref||rawHref.charAt(0)==='#')return;
    if(/^https?:\\/\\//i.test(rawHref)){
      if(!el.getAttribute('target'))el.setAttribute('target','_blank');
      el.setAttribute('rel','noopener noreferrer');
      return;
    }
    var local=resolveLocalHref(rawHref);
    if(!local)return;
    ev.preventDefault();
    var wantsNewTab=el.getAttribute('target')==='_blank'||ev.metaKey||ev.ctrlKey;
    if(window.parent&&window.parent!==window&&!isStandalone){
      window.parent.postMessage({type:'gb-embed-open',embedId:eid,path:local.path,hash:local.hash,newTab:wantsNewTab},'*');
    }else{
      var nextUrl=buildEmbedUrl(local.path,local.hash,true);
      if(wantsNewTab)window.open(nextUrl,'_blank','noopener,noreferrer');
      else window.location.href=nextUrl;
    }
  },true);
  if(eid&&!isFullView){
    window.addEventListener('load',report);
    if(typeof ResizeObserver==='function'){new ResizeObserver(report).observe(document.documentElement);}
    setTimeout(report,120);setTimeout(report,400);
  }
})();
</script>`;
}

export function handleArtifactInfoRequest(res, urlObj, sendJson) {
  const checked = resolveAllowedArtifactPath(urlObj.searchParams.get('path'));
  if (!checked.ok) return sendJson(res, checked.status, { error: checked.error });
  const { realTarget, ext, name, size } = checked;
  let kind = classifyArtifactKind(ext);

  let content = null;
  let truncated = false;
  if (
    kind === 'html' ||
    kind === 'svg' ||
    kind === 'markdown' ||
    kind === 'csv' ||
    kind === 'json' ||
    kind === 'text'
  ) {
    const buf = readFileSync(realTarget);
    truncated = buf.length > MAX_ARTIFACT_PREVIEW_BYTES;
    content = (truncated ? buf.subarray(0, MAX_ARTIFACT_PREVIEW_BYTES) : buf).toString('utf-8');
  } else if (kind === 'binary' && size > 0 && size <= MAX_ARTIFACT_PREVIEW_BYTES) {
    const buf = readFileSync(realTarget);
    if (!buf.includes(0)) {
      kind = 'text';
      content = buf.toString('utf-8');
    }
  }
  return sendJson(res, 200, {
    ok: true,
    file: { name, absPath: realTarget, ext, kind, size, content, truncated }
  });
}

export function handleArtifactEmbedRequest(req, res, urlObj, { boundPort, isTls, sendJson }) {
  const checked = resolveAllowedArtifactPath(urlObj.searchParams.get('path'));
  if (!checked.ok) return sendJson(res, checked.status, { error: checked.error });
  const { realTarget, ext, name } = checked;
  const themeParam = urlObj.searchParams.get('theme') === 'light' ? 'light' : 'dark';
  const embedId = String(urlObj.searchParams.get('embedId') || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const isStandalone = urlObj.searchParams.get('standalone') === '1';
  const isDownload = urlObj.searchParams.get('download') === '1';

  if (isDownload) {
    const safeName = String(name || 'file').replace(/["\r\n\\]/g, '_');
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${safeName}"`,
      'Cache-Control': 'no-store'
    });
    res.end(readFileSync(realTarget));
    return;
  }

  // Sandboxed iframes without allow-same-origin have an opaque origin, so allow cross-origin resource loading
  // for /api/artifact-embed subresources (still protected by embedToken / session auth).
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

  if (IMAGE_MIMES[ext]) {
    res.writeHead(200, {
      'Content-Type': IMAGE_MIMES[ext],
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'none'; script-src 'none'; object-src 'none'; style-src 'unsafe-inline'; sandbox;"
    });
    res.end(readFileSync(realTarget));
    return;
  }
  if (ASSET_MIMES[ext]) {
    res.writeHead(200, {
      'Content-Type': ASSET_MIMES[ext],
      'Cache-Control': 'no-store'
    });
    res.end(readFileSync(realTarget));
    return;
  }
  if (ext === '.html' || ext === '.htm') {
    const baseDir = dirname(realTarget);
    const embedTokParam = urlObj.searchParams.get('embedToken')?.trim() || '';
    const tokParam = urlObj.searchParams.get('token')?.trim() || '';
    const tokenQuery = embedTokParam
      ? `&embedToken=${encodeURIComponent(embedTokParam)}`
      : tokParam
        ? `&token=${encodeURIComponent(tokParam)}`
        : '';
    let htmlContent = rewriteLocalHtmlRefs(readFileSync(realTarget, 'utf-8'), baseDir, tokenQuery);
    const reqHost = String(req.headers.host || '').trim() || `127.0.0.1:${boundPort}`;
    const selfOrigin = `${isTls ? 'https' : 'http'}://${reqHost}`;
    const isFullView = isStandalone || embedId === 'modal_preview';
    const tokenShim = buildArtifactEmbedShim({ themeParam, embedId, baseDir, isStandalone, isFullView });
    htmlContent = /<head[^>]*>/i.test(htmlContent)
      ? htmlContent.replace(/<head[^>]*>/i, (m) => `${m}\n${tokenShim}`)
      : `${tokenShim}\n${htmlContent}`;
    // Do not set frame-ancestors 'self': Studio itself runs inside Antigravity's sidecar iframe/webview,
    // so frame-ancestors 'self' causes Chromium to block nested artifact iframes as blank white pages.
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': `default-src 'none'; script-src ${selfOrigin} 'unsafe-inline' https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js https://cdn.tailwindcss.com https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com; style-src ${selfOrigin} 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com; img-src ${selfOrigin} data: blob: https:; font-src ${selfOrigin} data: https://fonts.gstatic.com https://cdn.jsdelivr.net https://cdnjs.cloudflare.com; media-src ${selfOrigin} data: blob:; connect-src ${selfOrigin} data: blob:; frame-src ${selfOrigin};`
    });
    res.end(htmlContent);
    return;
  }
  if (TEXT_EXTS.has(ext)) {
    res.writeHead(200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; sandbox;"
    });
    res.end(readFileSync(realTarget));
    return;
  }
  return sendJson(res, 415, { error: 'Unsupported artifact type for inline embed' });
}
