// Crisp SVG iconography and Gemini-inspired Bot avatar shapes.

const MASCOTS = ['gemini', 'twin', 'nova', 'bloom', 'hex', 'orb', 'shield', 'spark', 'prism', 'crown', 'egg'];
const MASCOT_LABELS = {
  gemini: 'Gemini Bot',
  twin: 'Twin Spark',
  nova: 'Nova Bot',
  bloom: 'Bloom Bot',
  hex: 'Hex Bot',
  orb: 'Orb Bot',
  shield: 'Shield Bot',
  spark: 'Spark Bot',
  prism: 'Prism Bot',
  crown: 'Lead Crown',
  egg: 'Egg Bot'
};
function safeCssColor(raw, fallback = '#3B82F6') {
  const s = String(raw || '').trim();
  return /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(s) ? s : fallback;
}

const COLORS = [
  '#3B82F6',
  '#8B5CF6',
  '#10B981',
  '#14B8A6',
  '#EC4899',
  '#F97316',
  '#EAB308',
  '#EF4444',
  '#6366F1',
  '#06B6D4',
  '#84CC16',
  '#F43F5E'
];
const COLOR_NAMES = {
  '#3B82F6': 'Blue',
  '#8B5CF6': 'Violet',
  '#10B981': 'Emerald',
  '#14B8A6': 'Teal',
  '#EC4899': 'Pink',
  '#F97316': 'Orange',
  '#EAB308': 'Amber',
  '#EF4444': 'Red',
  '#6366F1': 'Indigo',
  '#06B6D4': 'Cyan',
  '#84CC16': 'Lime',
  '#F43F5E': 'Rose'
};
const COLOR_GRADIENTS = {
  '#3b82f6': { a: '#7DD3FC', b: '#3B82F6', c: '#2563EB', dot: '#BAE6FD' },
  '#2563eb': { a: '#7DD3FC', b: '#3B82F6', c: '#1D4ED8', dot: '#BAE6FD' },
  '#8b5cf6': { a: '#C4B5FD', b: '#8B5CF6', c: '#6D28D9', dot: '#DDD6FE' },
  '#10b981': { a: '#6EE7B7', b: '#10B981', c: '#059669', dot: '#A7F3D0' },
  '#14b8a6': { a: '#5EEAD4', b: '#14B8A6', c: '#0D9488', dot: '#99F6E4' },
  '#ec4899': { a: '#F9A8D4', b: '#EC4899', c: '#DB2777', dot: '#FBCFE8' },
  '#f97316': { a: '#FDBA74', b: '#F97316', c: '#EA580C', dot: '#FED7AA' },
  '#ea580c': { a: '#FDBA74', b: '#F97316', c: '#C2410C', dot: '#FED7AA' },
  '#eab308': { a: '#FDE047', b: '#EAB308', c: '#CA8A04', dot: '#FEF08A' },
  '#ef4444': { a: '#FCA5A5', b: '#EF4444', c: '#DC2626', dot: '#FECACA' },
  '#6366f1': { a: '#A5B4FC', b: '#6366F1', c: '#4338CA', dot: '#E0E7FF' },
  '#06b6d4': { a: '#67E8F9', b: '#06B6D4', c: '#0E7490', dot: '#CFFAFE' },
  '#84cc16': { a: '#BEF264', b: '#84CC16', c: '#4D7C0F', dot: '#ECFCCB' },
  '#f43f5e': { a: '#FDA4AF', b: '#F43F5E', c: '#BE123C', dot: '#FFE4E6' }
};

let svgSeq = 0;

function iconSvg(name, size = 14) {
  const s = Number(size) || 14;
  const base = `width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"`;
  switch (name) {
    case 'pin':
      return `<svg ${base}><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>`;
    case 'pinFilled':
      return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5" fill="none" stroke-width="2.1"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>`;
    case 'chevronDown':
      return `<svg ${base}><path d="m6 9 6 6 6-6"/></svg>`;
    case 'chevronRight':
      return `<svg ${base}><path d="m9 6 6 6-6 6"/></svg>`;
    case 'plus':
      return `<svg ${base}><path d="M12 5v14M5 12h14"/></svg>`;
    case 'edit':
      return `<svg ${base}><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`;
    case 'trash':
      return `<svg ${base}><path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg>`;
    case 'more':
      return `<svg ${base}><circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none"/></svg>`;
    case 'folder':
      return `<svg ${base}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>`;
    case 'copy':
      return `<svg ${base}><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
    case 'reply':
      return `<svg ${base}><polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg>`;
    case 'undo':
      return `<svg ${base}><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>`;
    case 'download':
      return `<svg ${base}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`;
    case 'upload':
      return `<svg ${base}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`;
    case 'clock':
      return `<svg ${base}><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>`;
    case 'sparkles':
      return `<svg ${base}><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/></svg>`;
    case 'crown':
      return `<svg ${base}><path d="m2 4 3 12h14l3-12-6 7-4-7-4 7-6-7zm3 16h14"/></svg>`;
    case 'layers':
      return `<svg ${base}><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>`;
    case 'close':
      return `<svg ${base}><path d="M18 6 6 18M6 6l12 12"/></svg>`;
    case 'check':
      return `<svg ${base}><path d="M20 6 9 17l-5-5"/></svg>`;
    case 'shield':
      return `<svg ${base}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/></svg>`;
    case 'alert':
      return `<svg ${base}><circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>`;
    case 'eye':
      return `<svg ${base}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`;
    case 'eyeOff':
      return `<svg ${base}><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="m1 1 22 22"/></svg>`;
    case 'sun':
      return `<svg ${base}><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2m-7.07-15.07 1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/></svg>`;
    case 'moon':
      return `<svg ${base}><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>`;
    case 'arrowUp':
      return `<svg ${base}><path d="m18 15-6-6-6 6"/></svg>`;
    case 'arrowDown':
      return `<svg ${base}><path d="m6 9 6 6 6-6"/></svg>`;
    case 'stop':
      return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>`;
    case 'smile':
      return `<svg ${base}><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5s1.3 1.8 3.5 1.8 3.5-1.8 3.5-1.8"/><circle cx="9" cy="9.5" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="9.5" r="1" fill="currentColor" stroke="none"/></svg>`;
    case 'refresh':
      return `<svg ${base}><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74 2.74L21 16"/><path d="M16 16h5v5"/></svg>`;
    case 'monitor':
      return `<svg ${base}><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>`;
    case 'globe':
      return `<svg ${base}><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14.5 14.5 0 0 0 0 18 14.5 14.5 0 0 0 0-18"/></svg>`;
    case 'terminal':
      return `<svg ${base}><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>`;
    case 'file':
      return `<svg ${base}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>`;
    case 'share':
      return `<svg ${base}><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>`;
    case 'external':
      return `<svg ${base}><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`;
    case 'expand':
      return `<svg ${base}><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`;
    case 'collapse':
      return `<svg ${base}><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`;
    case 'sendOut':
      return `<svg ${base}><line x1="7" y1="17" x2="17" y2="7"/><polyline points="7 7 17 7 17 17"/></svg>`;
    case 'inboxIn':
      return `<svg ${base}><line x1="17" y1="7" x2="7" y2="17"/><polyline points="17 17 7 17 7 7"/></svg>`;
    case 'plug':
      return `<svg ${base}><path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/></svg>`;
    case 'dot':
      return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/></svg>`;
    default:
      return '';
  }
}

function geminiPalette(color) {
  const key = String(color || '#3B82F6')
    .trim()
    .toLowerCase();
  return (
    COLOR_GRADIENTS[key] || { a: color || '#60A5FA', b: color || '#3B82F6', c: color || '#2563EB', dot: '#E0F2FE' }
  );
}

function geminiStarPath(cx, cy, r, plump = false) {
  const f = (v) => Number(v.toFixed(2));
  const rt = r * (plump ? 0.085 : 0.044);
  const d = r - rt;
  const a = ((plump ? 18 : 11.5) * Math.PI) / 180;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const L = r * (plump ? 0.44 : 0.53);

  const TL = [cx - rt * ca, cy - d - rt * sa];
  const TR = [cx + rt * ca, cy - d - rt * sa];
  const RU = [cx + d + rt * sa, cy - rt * ca];
  const RL = [cx + d + rt * sa, cy + rt * ca];
  const BR = [cx + rt * ca, cy + d + rt * sa];
  const BL = [cx - rt * ca, cy + d + rt * sa];
  const LL = [cx - d - rt * sa, cy + rt * ca];
  const LU = [cx - d - rt * sa, cy - rt * ca];

  return [
    `M ${f(TL[0])} ${f(TL[1])}`,
    `A ${f(rt)} ${f(rt)} 0 0 1 ${f(TR[0])} ${f(TR[1])}`,
    `C ${f(TR[0] + L * sa)} ${f(TR[1] + L * ca)} ${f(RU[0] - L * ca)} ${f(RU[1] - L * sa)} ${f(RU[0])} ${f(RU[1])}`,
    `A ${f(rt)} ${f(rt)} 0 0 1 ${f(RL[0])} ${f(RL[1])}`,
    `C ${f(RL[0] - L * ca)} ${f(RL[1] + L * sa)} ${f(BR[0] + L * sa)} ${f(BR[1] - L * ca)} ${f(BR[0])} ${f(BR[1])}`,
    `A ${f(rt)} ${f(rt)} 0 0 1 ${f(BL[0])} ${f(BL[1])}`,
    `C ${f(BL[0] - L * sa)} ${f(BL[1] - L * ca)} ${f(LL[0] + L * ca)} ${f(LL[1] + L * sa)} ${f(LL[0])} ${f(LL[1])}`,
    `A ${f(rt)} ${f(rt)} 0 0 1 ${f(LU[0])} ${f(LU[1])}`,
    `C ${f(LU[0] + L * ca)} ${f(LU[1] - L * sa)} ${f(TL[0] - L * sa)} ${f(TL[1] + L * ca)} ${f(TL[0])} ${f(TL[1])} Z`
  ].join(' ');
}

function geminiHexPath(cx, cy, r) {
  const f = (v) => Number(v.toFixed(2));
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const a0 = (-90 + i * 60) * (Math.PI / 180);
    const aMid = (-60 + i * 60) * (Math.PI / 180);
    const aNext = (-30 + i * 60) * (Math.PI / 180);
    const p0x = cx + r * Math.cos(a0);
    const p0y = cy + r * Math.sin(a0);
    const vx = cx + r * 0.62 * Math.cos(aMid);
    const vy = cy + r * 0.62 * Math.sin(aMid);
    const p1x = cx + r * Math.cos(aNext);
    const p1y = cy + r * Math.sin(aNext);
    if (i === 0) pts.push(`M ${f(p0x)} ${f(p0y)}`);
    pts.push(`Q ${f(vx)} ${f(vy)} ${f(p1x)} ${f(p1y)}`);
  }
  pts.push('Z');
  return pts.join(' ');
}

function geminiVisorFace(cx, cy, scale = 1) {
  const f = (v) => Number(v.toFixed(2));
  const vw = 10.6 * scale;
  const vh = 5.9 * scale;
  const vx = cx - vw / 2;
  const vy = cy - vh / 2;
  const vrx = vh / 2;
  const ew = 1.55 * scale;
  const eh = 2.85 * scale;
  const erx = ew / 2;
  const gap = 2.1 * scale;
  const ey = cy - eh / 2;
  return `
    <rect x="${f(vx)}" y="${f(vy)}" width="${f(vw)}" height="${f(vh)}" rx="${f(vrx)}" fill="#090D18" stroke="#FFFFFF" stroke-opacity="0.32" stroke-width="${f(0.32 * scale)}"/>
    <rect x="${f(cx - gap - ew / 2)}" y="${f(ey)}" width="${f(ew)}" height="${f(eh)}" rx="${f(erx)}" fill="#FFFFFF"/>
    <rect x="${f(cx + gap - ew / 2)}" y="${f(ey)}" width="${f(ew)}" height="${f(eh)}" rx="${f(erx)}" fill="#FFFFFF"/>
  `;
}

function mascotSvg(shape = 'gemini', color = '#3B82F6', size = 34) {
  const p = geminiPalette(color);
  const s = Number(size) || 34;
  const uid = `gbs${++svgSeq}`;
  const a = esc(p.a);
  const b = esc(p.b);
  const c = esc(p.c);
  const dot = esc(p.dot);
  const defs = `<defs>
    <linearGradient id="${uid}-st" x1="7" y1="6" x2="29" y2="30" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${a}"/>
      <stop offset="48%" stop-color="${b}"/>
      <stop offset="100%" stop-color="${c}"/>
    </linearGradient>
    <linearGradient id="${uid}-sp" x1="21" y1="4" x2="32" y2="14" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${dot}"/>
      <stop offset="100%" stop-color="${b}"/>
    </linearGradient>
  </defs>`;

  if (shape === 'twin') {
    const mainStar = geminiStarPath(15.2, 19.8, 13.4);
    const miniStar = geminiStarPath(27.8, 8.4, 5.1);
    return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" fill="none" aria-hidden="true">${defs}
      <path d="${mainStar}" fill="url(#${uid}-st)"/>
      <path d="${miniStar}" fill="url(#${uid}-sp)"/>
      ${geminiVisorFace(15.2, 19.8, 0.88)}
    </svg>`;
  }

  if (shape === 'nova') {
    const primary = geminiStarPath(18, 18, 15.2);
    const diag = geminiStarPath(18, 18, 11.4);
    return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" fill="none" aria-hidden="true">${defs}
      <g transform="rotate(45 18 18)">
        <path d="${diag}" fill="url(#${uid}-st)" fill-opacity="0.58"/>
      </g>
      <path d="${primary}" fill="url(#${uid}-st)"/>
      ${geminiVisorFace(18, 18, 0.96)}
    </svg>`;
  }

  if (shape === 'bloom') {
    const star = geminiStarPath(18, 18, 14.8, true);
    return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" fill="none" aria-hidden="true">${defs}
      <path d="${star}" fill="url(#${uid}-st)"/>
      ${geminiVisorFace(18, 18, 1.04)}
    </svg>`;
  }

  if (shape === 'hex') {
    const hex = geminiHexPath(18, 18, 14.6);
    return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" fill="none" aria-hidden="true">${defs}
      <path d="${hex}" fill="url(#${uid}-st)"/>
      ${geminiVisorFace(18, 18, 1.02)}
    </svg>`;
  }

  if (shape === 'orb') {
    return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" fill="none" aria-hidden="true">${defs}
      <circle cx="18" cy="18" r="14.2" fill="url(#${uid}-st)"/>
      <ellipse cx="14.2" cy="11.2" rx="5.2" ry="2.8" transform="rotate(-22 14.2 11.2)" fill="${dot}" fill-opacity="0.45"/>
      ${geminiVisorFace(18, 18.4, 1.02)}
    </svg>`;
  }

  if (shape === 'shield') {
    return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" fill="none" aria-hidden="true">${defs}
      <path d="M18 3.6 29.8 7.8v9.4c0 7.9-5.1 13.3-11.8 15.6C11.3 30.5 6.2 25.1 6.2 17.2V7.8L18 3.6Z" fill="url(#${uid}-st)"/>
      ${geminiVisorFace(18, 17.4, 0.98)}
    </svg>`;
  }

  if (shape === 'spark') {
    const outer = geminiStarPath(18, 18, 15.4);
    const inner = geminiStarPath(18, 18, 12.2, true);
    return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" fill="none" aria-hidden="true">${defs}
      <g transform="rotate(45 18 18)">
        <path d="${inner}" fill="url(#${uid}-sp)" fill-opacity="0.72"/>
      </g>
      <path d="${outer}" fill="url(#${uid}-st)"/>
      ${geminiVisorFace(18, 18, 0.94)}
    </svg>`;
  }

  if (shape === 'prism') {
    return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" fill="none" aria-hidden="true">${defs}
      <rect x="6.5" y="6.5" width="23" height="23" rx="6.2" transform="rotate(45 18 18)" fill="url(#${uid}-st)"/>
      ${geminiVisorFace(18, 18, 0.98)}
    </svg>`;
  }

  if (shape === 'crown') {
    return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" fill="none" aria-hidden="true">${defs}
      <path d="M5.4 11.2 11.8 17 18 7.2 24.2 17l6.4-5.8-2.6 17.2a3.2 3.2 0 0 1-3.1 2.7H11.1a3.2 3.2 0 0 1-3.1-2.7L5.4 11.2Z" fill="url(#${uid}-st)"/>
      <circle cx="18" cy="6.2" r="2" fill="url(#${uid}-sp)"/>
      ${geminiVisorFace(18, 22, 0.92)}
    </svg>`;
  }

  if (shape === 'egg') {
    return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" fill="none" aria-hidden="true">${defs}
      <path d="M18 3.6C24.4 3.6 29.8 12.6 29.8 21.4C29.8 28.2 24.7 32.4 18 32.4C11.3 32.4 6.2 28.2 6.2 21.4C6.2 12.6 11.6 3.6 18 3.6Z" fill="url(#${uid}-st)"/>
      <ellipse cx="14.2" cy="11.6" rx="3.2" ry="5" transform="rotate(-18 14.2 11.6)" fill="${dot}" fill-opacity="0.42"/>
      ${geminiVisorFace(18, 20.2, 1.02)}
    </svg>`;
  }

  const star = geminiStarPath(18, 18, 15.4);
  return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" fill="none" aria-hidden="true">${defs}
    <path d="${star}" fill="url(#${uid}-st)"/>
    ${geminiVisorFace(18, 18, 1)}
  </svg>`;
}

function renderAvatar(item, type = 'bot', size = 34) {
  if (type === 'group') {
    const s = Number(size) || 34;
    const miniSize = Math.max(9, Math.floor((s - 10) / 2));
    const pad = s <= 28 ? 2 : 4;
    const radius = Math.max(7, Math.round(s * 0.3));
    const members = (item.memberIds || [])
      .slice(0, 4)
      .map((id) => getBot(id))
      .filter(Boolean);
    return `<span class="gb-group-av" style="width:${s}px;height:${s}px;padding:${pad}px;border-radius:${radius}px">${members.map((m) => mascotSvg(m.mascot, m.color, miniSize)).join('')}</span>`;
  }
  const working = item?.status === 'working' ? 'working' : '';
  const attn = pendingApprovalsForBot(item?.id).length > 0 ? '<span class="gb-attn-dot"></span>' : '';
  return `<span class="gb-mascot-wrap ${working}" style="--av-color:${safeCssColor(item?.color)}">${mascotSvg(item?.mascot, safeCssColor(item?.color), size)}${attn}</span>`;
}
