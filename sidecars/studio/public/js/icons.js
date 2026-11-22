// Crisp SVG iconography and Gemini-inspired Bot avatar shapes.

const MASCOTS = ['gemini', 'twin', 'nova', 'bloom', 'hex'];
const MASCOT_LABELS = {
  gemini: 'Gemini Bot',
  twin: 'Twin Spark',
  nova: 'Nova Star',
  bloom: 'Bloom Star',
  hex: 'Hex Spark'
};
const COLORS = ['#3B82F6', '#8B5CF6', '#10B981', '#14B8A6', '#EC4899', '#F97316', '#EAB308', '#EF4444'];
const COLOR_NAMES = {
  '#3B82F6': 'Blue',
  '#8B5CF6': 'Violet',
  '#10B981': 'Emerald',
  '#14B8A6': 'Teal',
  '#EC4899': 'Pink',
  '#F97316': 'Orange',
  '#EAB308': 'Amber',
  '#EF4444': 'Red'
};
const COLOR_GRADIENTS = {
  '#3b82f6': { a: '#2563EB', b: '#7C5CFF', c: '#22D3EE', dot: '#67E8F9' },
  '#8b5cf6': { a: '#6D28D9', b: '#A855F7', c: '#60A5FA', dot: '#C4B5FD' },
  '#10b981': { a: '#059669', b: '#10B981', c: '#22D3EE', dot: '#6EE7B7' },
  '#14b8a6': { a: '#0D9488', b: '#2DD4BF', c: '#38BDF8', dot: '#99F6E4' },
  '#ec4899': { a: '#DB2777', b: '#EC4899', c: '#A855F7', dot: '#F9A8D4' },
  '#f97316': { a: '#EA580C', b: '#F97316', c: '#FACC15', dot: '#FDE047' },
  '#ea580c': { a: '#EA580C', b: '#F97316', c: '#FACC15', dot: '#FDE047' },
  '#eab308': { a: '#B45309', b: '#EAB308', c: '#FDE047', dot: '#FEF08A' },
  '#ef4444': { a: '#DC2626', b: '#F43F5E', c: '#FB923C', dot: '#FDA4AF' }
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
    case 'close':
      return `<svg ${base}><path d="M18 6 6 18M6 6l12 12"/></svg>`;
    case 'check':
      return `<svg ${base}><path d="M20 6 9 17l-5-5"/></svg>`;
    case 'shield':
      return `<svg ${base}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/></svg>`;
    case 'alert':
      return `<svg ${base}><circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>`;
    case 'eyeOff':
      return `<svg ${base}><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="m1 1 22 22"/></svg>`;
    case 'arrowUp':
      return `<svg ${base}><path d="m18 15-6-6-6 6"/></svg>`;
    case 'arrowDown':
      return `<svg ${base}><path d="m6 9 6 6 6-6"/></svg>`;
    case 'stop':
      return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>`;
    case 'smile':
      return `<svg ${base}><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5s1.3 1.8 3.5 1.8 3.5-1.8 3.5-1.8"/><circle cx="9" cy="9.5" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="9.5" r="1" fill="currentColor" stroke="none"/></svg>`;
    case 'refresh':
      return `<svg ${base}><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>`;
    case 'dot':
      return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/></svg>`;
    default:
      return '';
  }
}

function geminiPalette(color) {
  const key = String(color || '#3B82F6').trim().toLowerCase();
  return COLOR_GRADIENTS[key] || { a: color || '#3B82F6', b: color || '#7C5CFF', c: '#38BDF8', dot: '#E0F7FF' };
}

function geminiStarPath(cx, cy, r, plump = false) {
  const f = (v) => Number(v.toFixed(2));
  const a = r * (plump ? 0.085 : 0.045);
  const b = r * (plump ? 0.125 : 0.068);
  const c = r * (plump ? 0.155 : 0.086);
  const e = r * (plump ? 0.78 : 0.823);
  const w = r * (plump ? 0.285 : 0.165);
  const k = r * (plump ? 0.46 : 0.355);
  return [
    `M ${f(cx)} ${f(cy - r)}`,
    `C ${f(cx + a)} ${f(cy - r)} ${f(cx + b)} ${f(cy - r + r * 0.055)} ${f(cx + c)} ${f(cy - e)}`,
    `C ${f(cx + w)} ${f(cy - k)} ${f(cx + k)} ${f(cy - w)} ${f(cx + e)} ${f(cy - c)}`,
    `C ${f(cx + r - r * 0.055)} ${f(cy - b)} ${f(cx + r)} ${f(cy - a)} ${f(cx + r)} ${f(cy)}`,
    `C ${f(cx + r)} ${f(cy + a)} ${f(cx + r - r * 0.055)} ${f(cy + b)} ${f(cx + e)} ${f(cy + c)}`,
    `C ${f(cx + k)} ${f(cy + w)} ${f(cx + w)} ${f(cy + k)} ${f(cx + c)} ${f(cy + e)}`,
    `C ${f(cx + b)} ${f(cy + r - r * 0.055)} ${f(cx + a)} ${f(cy + r)} ${f(cx)} ${f(cy + r)}`,
    `C ${f(cx - a)} ${f(cy + r)} ${f(cx - b)} ${f(cy + r - r * 0.055)} ${f(cx - c)} ${f(cy + e)}`,
    `C ${f(cx - w)} ${f(cy + k)} ${f(cx - k)} ${f(cy + w)} ${f(cx - e)} ${f(cy + c)}`,
    `C ${f(cx - r + r * 0.055)} ${f(cy + b)} ${f(cx - r)} ${f(cy + a)} ${f(cx - r)} ${f(cy)}`,
    `C ${f(cx - r)} ${f(cy - a)} ${f(cx - r + r * 0.055)} ${f(cy - b)} ${f(cx - e)} ${f(cy - c)}`,
    `C ${f(cx - k)} ${f(cy - w)} ${f(cx - w)} ${f(cy - k)} ${f(cx - c)} ${f(cy - e)}`,
    `C ${f(cx - b)} ${f(cy - r + r * 0.055)} ${f(cx - a)} ${f(cy - r)} ${f(cx)} ${f(cy - r)} Z`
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
    const vx = cx + r * 0.56 * Math.cos(aMid);
    const vy = cy + r * 0.56 * Math.sin(aMid);
    const p1x = cx + r * Math.cos(aNext);
    const p1y = cy + r * Math.sin(aNext);
    if (i === 0) pts.push(`M ${f(p0x)} ${f(p0y)}`);
    pts.push(`Q ${f(vx)} ${f(vy)} ${f(p1x)} ${f(p1y)}`);
  }
  pts.push('Z');
  return pts.join(' ');
}

function geminiPillEyes(cx, cy, scale = 1) {
  const f = (v) => Number(v.toFixed(2));
  const w = 2.15 * scale;
  const h = 4.9 * scale;
  const rx = w / 2;
  const gap = 2.55 * scale;
  const y = cy - h / 2;
  return `
    <rect x="${f(cx - gap - w / 2)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${f(rx)}" fill="#FFFFFF"/>
    <rect x="${f(cx + gap - w / 2)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${f(rx)}" fill="#FFFFFF"/>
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
    <linearGradient id="${uid}-st" x1="4" y1="12" x2="32" y2="24" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${a}"/>
      <stop offset="46%" stop-color="${b}"/>
      <stop offset="100%" stop-color="${c}"/>
    </linearGradient>
    <radialGradient id="${uid}-sh" cx="22" cy="12" r="14" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${uid}-sp" x1="20" y1="4" x2="32" y2="15" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${dot}"/>
      <stop offset="100%" stop-color="${c}"/>
    </linearGradient>
  </defs>`;

  if (shape === 'twin') {
    const mainStar = geminiStarPath(15, 20, 12.6);
    const miniStar = geminiStarPath(27.2, 8.6, 5.4);
    return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" fill="none" aria-hidden="true">${defs}
      <path d="${mainStar}" fill="url(#${uid}-st)"/>
      <path d="${mainStar}" fill="url(#${uid}-sh)"/>
      <path d="${miniStar}" fill="url(#${uid}-sp)"/>
      ${geminiPillEyes(15, 20, 0.88)}
    </svg>`;
  }

  if (shape === 'nova') {
    const primary = geminiStarPath(18, 18, 14.6);
    const diag = geminiStarPath(18, 18, 11.6);
    return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" fill="none" aria-hidden="true">${defs}
      <g transform="rotate(45 18 18)">
        <path d="${diag}" fill="url(#${uid}-st)" fill-opacity="0.64"/>
      </g>
      <path d="${primary}" fill="url(#${uid}-st)"/>
      <path d="${primary}" fill="url(#${uid}-sh)"/>
      ${geminiPillEyes(18, 18, 0.96)}
    </svg>`;
  }

  if (shape === 'bloom') {
    const star = geminiStarPath(18, 18, 14.4, true);
    return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" fill="none" aria-hidden="true">${defs}
      <path d="${star}" fill="url(#${uid}-st)"/>
      <path d="${star}" fill="url(#${uid}-sh)"/>
      ${geminiPillEyes(18, 18, 1.02)}
    </svg>`;
  }

  if (shape === 'hex') {
    const hex = geminiHexPath(18, 18, 14.5);
    return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" fill="none" aria-hidden="true">${defs}
      <path d="${hex}" fill="url(#${uid}-st)"/>
      <path d="${hex}" fill="url(#${uid}-sh)"/>
      ${geminiPillEyes(18, 18, 0.96)}
    </svg>`;
  }

  const star = geminiStarPath(18, 18, 14.8);
  return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" fill="none" aria-hidden="true">${defs}
    <path d="${star}" fill="url(#${uid}-st)"/>
    <path d="${star}" fill="url(#${uid}-sh)"/>
    ${geminiPillEyes(18, 18, 1)}
  </svg>`;
}

function renderAvatar(item, type = 'bot', size = 34) {
  if (type === 'group') {
    const members = (item.memberIds || []).slice(0, 4).map((id) => getBot(id)).filter(Boolean);
    return `<span class="gb-group-av">${members.map((m) => mascotSvg(m.mascot, m.color, 13)).join('')}</span>`;
  }
  const working = item?.status === 'working' ? 'working' : '';
  const attn = pendingApprovalsForBot(item?.id).length > 0 ? '<span class="gb-attn-dot"></span>' : '';
  return `<span class="gb-mascot-wrap ${working}" style="--av-color:${esc(item?.color || '#3B82F6')}">${mascotSvg(item?.mascot, item?.color, size)}${attn}</span>`;
}
