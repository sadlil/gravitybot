// Lightweight dialogs: Create/Edit Bot, Create/Rename Section, Group, Routine, Settings, Palette, Shortcuts, Confirm, Context Menu.

function openDlg(id) {
  const d = $(id);
  if (d && !d.open) d.showModal();
}

function closeDlg(id) {
  const d = $(id);
  if (d?.open) d.close();
}

function confirmAction(title, msg, cb, okLabel = 'Delete') {
  $('dlgConfirmTitle').textContent = title;
  $('dlgConfirmMsg').textContent = msg;
  $('dlgConfirmOk').textContent = okLabel;
  confirmCb = cb;
  openDlg('dlgConfirm');
}

// ---------------------------------------------------------------------------
// Unified Create / Edit Bot Dialog
// ---------------------------------------------------------------------------

function populateBotSectionSelect(selectedId = '') {
  const sel = $('botDlgSection');
  if (!sel) return;
  const sections = getSections();
  sel.innerHTML =
    `<option value="">No section</option>` +
    sections.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
  sel.value = selectedId || '';
}

function renderBotDlgPickers() {
  $('botDlgPreview').innerHTML = mascotSvg(ui.botDlg.mascot, ui.botDlg.color, 58);
  $('botDlgMascotRow').innerHTML = MASCOTS.map(
    (m) =>
      `<button type="button" class="gb-mascot-choice ${m === ui.botDlg.mascot ? 'active' : ''}" data-dlg-mascot="${m}" title="${MASCOT_LABELS[m] || m}" aria-label="${MASCOT_LABELS[m] || m}">${mascotSvg(m, ui.botDlg.color, 26)}</button>`
  ).join('');
  $('botDlgColorRow').innerHTML = COLORS.map(
    (c) =>
      `<button type="button" class="gb-swatch ${c === ui.botDlg.color ? 'active' : ''}" style="background:${c}" data-dlg-color="${c}" aria-label="${c}"></button>`
  ).join('');
}

function openCreateBotDlg({ sectionId = '' } = {}) {
  const n = getBots().length;
  ui.botDlg = {
    id: null,
    mascot: 'gemini',
    color: COLORS[n % COLORS.length],
    sectionId: sectionId || ''
  };
  $('dlgBotTitle').textContent = 'New Bot';
  $('botDlgSubmit').textContent = 'Create';
  $('botDlgName').value = '';
  $('botDlgLabel').value = '';
  $('botDlgPinned').checked = false;
  populateBotSectionSelect(ui.botDlg.sectionId);
  renderBotDlgPickers();
  openDlg('dlgBot');
  $('botDlgName').focus();
}

function openEditBotDlg(botId) {
  const bot = getBot(botId);
  if (!bot) return;
  ui.botDlg = {
    id: bot.id,
    mascot: MASCOTS.includes(bot.mascot) ? bot.mascot : 'gemini',
    color: bot.color || COLORS[0],
    sectionId: bot.sectionId || ''
  };
  $('dlgBotTitle').textContent = `Edit ${bot.name}`;
  $('botDlgSubmit').textContent = 'Save changes';
  $('botDlgName').value = bot.name || '';
  $('botDlgLabel').value = bot.label || '';
  $('botDlgPinned').checked = Boolean(bot.pinned);
  populateBotSectionSelect(ui.botDlg.sectionId);
  renderBotDlgPickers();
  openDlg('dlgBot');
  $('botDlgName').focus();
  $('botDlgName').select();
}

// ---------------------------------------------------------------------------
// Create / Rename Section Dialog
// ---------------------------------------------------------------------------

function openSectionDlg({ id = null, onSaved = null } = {}) {
  const existing = id ? getSection(id) : null;
  ui.sectionDlg = { id: existing?.id || null, onSaved };
  $('dlgSectionTitle').textContent = existing ? 'Rename section' : 'New section';
  $('sectionSubmitBtn').textContent = existing ? 'Save' : 'Create';
  $('sectionNameInput').value = existing?.name || '';
  openDlg('dlgSection');
  $('sectionNameInput').focus();
  if (existing) $('sectionNameInput').select();
}

// ---------------------------------------------------------------------------
// Group, Routine, Settings, Shortcuts, Palette
// ---------------------------------------------------------------------------

function openNewGroupDlg() {
  if (getBots().length < 2) { showToast('Create at least 2 Bots first.'); return; }
  ui.ngSelected = new Set(getBots().slice(0, 2).map((b) => b.id));
  $('ngName').value = '';
  renderNgMembers();
  openDlg('dlgNewGroup');
}

function renderNgMembers() {
  $('ngMemberList').innerHTML = getBots()
    .map((b) => {
      const on = ui.ngSelected.has(b.id);
      return `<label class="gb-member-opt ${on ? 'selected' : ''}"><input type="checkbox" ${on ? 'checked' : ''} data-ng-bot="${esc(b.id)}" />${mascotSvg(b.mascot, b.color, 20)}<span>${esc(b.name)}</span></label>`;
    })
    .join('');
  $('ngSubmit').disabled = ui.ngSelected.size < 2 || ui.ngSelected.size > 6;
}

function openRoutineDlg(routineId) {
  ui.activeRoutineId = routineId;
  renderRoutineDlg();
  openDlg('dlgRoutine');
}

function renderRoutineDlg() {
  const r = (snapshot?.routines || []).find((x) => x.id === ui.activeRoutineId);
  if (!r) { closeDlg('dlgRoutine'); return; }
  const bot = getBot(r.botId);
  const webhookUrl = `${window.location.origin}${r.webhookPath}`;
  $('dlgRoutineTitle').textContent = r.name;
  $('dlgRoutineBody').innerHTML = `
    <div class="gb-stack">
      <div class="gb-setting-row" style="padding-top:0">
        <div>
          <div class="gb-setting-label">${esc(bot?.name || 'Bot')} · ${esc(r.scheduleText)}</div>
          ${r.nextRunAt ? `<div class="gb-setting-sub">Next run: ${esc(new Date(r.nextRunAt).toLocaleString())}</div>` : ''}
        </div>
        <label class="gb-switch"><input type="checkbox" ${r.enabled ? 'checked' : ''} data-rt-toggle="${esc(r.id)}" data-on="${r.enabled ? '1' : '0'}" /><span class="gb-switch-track"></span></label>
      </div>
      <div style="font-size:13px;padding:10px 12px;border-radius:9px;background:var(--bg-elevated);color:var(--text-1)">${esc(r.prompt)}</div>
      ${
        r.triggerType === 'webhook'
          ? `<div class="gb-stack" style="gap:6px">
              <div class="gb-copy-box" data-copy-val="${esc(webhookUrl)}"><span class="gb-copy-val">${esc(webhookUrl)}</span><span>Copy URL</span></div>
              <div class="gb-copy-box" data-copy-val="${esc(r.webhookKey)}"><span class="gb-copy-val">Bearer ${esc(r.webhookKey)}</span><span>Copy key</span></div>
            </div>`
          : ''
      }
      ${
        r.history?.length
          ? `<div>
              <div class="gb-sec-title">Recent runs</div>
              <div class="gb-list-stack">${r.history
                .slice(0, 5)
                .map((h) => `<div class="gb-item-row"><span class="gb-run-pill ${h.status}">${esc(h.status)}</span><span class="gb-item-sub" style="flex:1">${esc(h.summary || h.error || relTime(h.timestamp))}</span></div>`)
                .join('')}</div>
            </div>`
          : ''
      }
      <footer class="gb-dlg-foot" style="justify-content:space-between">
        <button type="button" class="gb-btn-danger-link" data-rt-del="${esc(r.id)}">Delete</button>
        <div style="display:flex;gap:8px">
          <button type="button" class="gb-btn gb-btn-sm" data-rt-chat="${esc(r.id)}">Edit in chat</button>
          <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-rt-test="${esc(r.id)}">Test</button>
        </div>
      </footer>
    </div>
  `;
}

function openSettingsDlg({ expandRules = false } = {}) {
  if (expandRules) ui.rulesExpanded = true;
  renderSettingsDlg();
  openDlg('dlgSettings');
}

function renderSettingsDlg() {
  const s = snapshot?.settings || {};
  const rules = s.customRules || [];
  $('dlgSettingsBody').innerHTML = `
    <div class="gb-stack" style="gap:4px">
      <div class="gb-setting-row">
        <div>
          <div class="gb-setting-label">Appearance</div>
        </div>
        <div class="gb-seg">
          ${['system', 'light', 'dark']
            .map((m) => `<button type="button" class="${(s.appearance || 'system') === m ? 'active' : ''}" data-set-appearance="${m}">${m[0].toUpperCase() + m.slice(1)}</button>`)
            .join('')}
        </div>
      </div>

      <div class="gb-setting-row">
        <div>
          <div class="gb-setting-label">Ask before risky actions</div>
          <div class="gb-setting-sub">Pause deletes, pushes, deploys, and external sends.</div>
        </div>
        <label class="gb-switch"><input type="checkbox" id="chkAutoReview" ${s.autoReview !== false ? 'checked' : ''} /><span class="gb-switch-track"></span></label>
      </div>

      <div style="padding-top:8px">
        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnToggleRules" style="padding-left:0">
          ${iconSvg(ui.rulesExpanded ? 'chevronDown' : 'chevronRight', 13)}
          <span>Custom rules (${rules.length})</span>
        </button>
        ${
          ui.rulesExpanded
            ? `<div class="gb-stack" style="margin-top:8px;gap:8px">
                ${
                  rules.length
                    ? rules
                        .map(
                          (r) => `<div class="gb-item-row">
                            <span class="gb-item-title">${esc(r.action === 'allow' ? 'Allow: ' : 'Ask: ')}${esc(r.description)}</span>
                            <button type="button" class="gb-btn-danger-link" data-del-rule="${esc(r.id)}">Remove</button>
                          </div>`
                        )
                        .join('')
                    : `<p class="gb-muted-copy">No custom rules yet — or just tell any Bot "always ask before X".</p>`
                }
                <form id="formAddRule" style="display:flex;gap:6px">
                  <input type="text" id="newRuleDesc" class="gb-input" placeholder="e.g. deploy, send email" required />
                  <select id="newRuleAction" class="gb-select" style="width:auto">
                    <option value="ask">Ask</option>
                    <option value="allow">Allow</option>
                  </select>
                  <button type="submit" class="gb-btn gb-btn-primary">Add</button>
                </form>
              </div>`
            : ''
        }
      </div>

      <div class="gb-setting-row" style="margin-top:6px;padding-bottom:0">
        <div>
          <div class="gb-setting-label">Project</div>
          <div class="gb-setting-sub">${esc(snapshot?.studioProject?.name || 'gravitybot/studio')}</div>
        </div>
        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnOpenShortcuts">Shortcuts</button>
      </div>
    </div>
  `;
}

function openShortcutsDlg() {
  const rows = [
    ['⌘ K', 'Search'],
    ['⌘ N', 'New Bot'],
    ['⇧ ⌘ N', 'New group'],
    ['⌘ ⇧ I', 'Workspace panel'],
    ['⌘ ,', 'Settings'],
    ['⌘ [ / ]', 'Previous / next chat']
  ];
  $('dlgShortcutsBody').innerHTML = rows
    .map(([k, d]) => `<div class="gb-setting-row"><span>${esc(d)}</span><kbd>${esc(k)}</kbd></div>`)
    .join('');
  openDlg('dlgShortcuts');
}

function openPalette() {
  $('paletteInput').value = '';
  buildPalette('');
  openDlg('dlgPalette');
  $('paletteInput').focus();
}

function buildPalette(raw) {
  const q = String(raw || '').trim().toLowerCase();
  const items = [];
  for (const b of getBots()) {
    const sec = b.sectionId ? getSection(b.sectionId) : null;
    if (!q || b.name.toLowerCase().includes(q) || (b.label || '').toLowerCase().includes(q) || (sec?.name || '').toLowerCase().includes(q)) {
      const tag = [b.pinned ? 'Pinned' : '', sec?.name || '', b.label || ''].filter(Boolean).join(' · ') || 'Bot';
      items.push({ title: b.name, sub: tag, fn: () => selectThread(b.id) });
    }
  }
  for (const g of getGroups()) {
    if (!q || g.name.toLowerCase().includes(q)) {
      items.push({ title: g.name, sub: g.pinned ? 'Pinned · Group' : 'Group', fn: () => selectThread(g.id) });
    }
  }
  if (!q) {
    items.push({ title: 'New Bot', sub: '⌘N', fn: () => openCreateBotDlg() });
    items.push({ title: 'New section', sub: 'Organize Bots', fn: () => openSectionDlg() });
    if (getBots().length >= 2) items.push({ title: 'New group', sub: '⇧⌘N', fn: () => openNewGroupDlg() });
    items.push({ title: 'Settings', sub: '⌘,', fn: () => openSettingsDlg() });
  } else {
    for (const b of getBots()) {
      for (const m of b.messages || []) {
        if (m.text && m.text.toLowerCase().includes(q)) {
          items.push({ title: stripMd(m.text).slice(0, 64), sub: b.name, fn: () => selectThread(b.id) });
          if (items.length > 20) break;
        }
      }
    }
  }
  ui.paletteItems = items;
  ui.paletteIdx = 0;
  paintPalette();
}

function paintPalette() {
  $('paletteList').innerHTML = ui.paletteItems.length
    ? ui.paletteItems
        .map(
          (it, i) =>
            `<button type="button" class="gb-pal-item ${i === ui.paletteIdx ? 'selected' : ''}" data-pal-idx="${i}"><span class="gb-pal-title">${esc(it.title)}</span><span class="gb-pal-sub">${esc(it.sub)}</span></button>`
        )
        .join('')
    : `<div class="gb-sidebar-empty">No matches</div>`;
}

// ---------------------------------------------------------------------------
// Context Menu (Pin/Unpin, Edit, Move to Section, Rename, Hide, Delete)
// ---------------------------------------------------------------------------

function openCtxMenu(x, y, id, type) {
  const menu = $('contextMenu');
  const items = [];
  if (type === 'bot') {
    const b = getBot(id);
    if (!b) return;
    const sections = getSections();
    items.push({
      label: b.pinned ? 'Unpin' : 'Pin & highlight',
      icon: b.pinned ? 'pinFilled' : 'pin',
      fn: () => api('/api/bots/upsert', { id: b.id, pinned: !b.pinned })
    });
    items.push({ label: 'Edit Bot', icon: 'edit', fn: () => openEditBotDlg(b.id) });
    items.push({ label: 'Rename', icon: 'edit', fn: () => { ui.renamingId = b.id; renderSidebar(); } });
    items.push({
      label: b.unreadCount > 0 ? 'Mark as read' : 'Mark as unread',
      icon: 'check',
      fn: () => api(b.unreadCount > 0 ? '/api/threads/mark-read' : '/api/threads/mark-unread', { threadId: b.id })
    });
    items.push({ sep: true });
    items.push({ heading: 'Section' });
    if (b.sectionId) {
      items.push({
        label: 'Remove from section',
        icon: 'close',
        fn: () => api('/api/bots/upsert', { id: b.id, sectionId: null }).then(() => showToast('Removed from section'))
      });
    }
    for (const sec of sections) {
      const current = b.sectionId === sec.id;
      items.push({
        label: sec.name,
        icon: current ? 'check' : 'folder',
        fn: () => api('/api/bots/upsert', { id: b.id, sectionId: sec.id }).then(() => showToast(`Moved to ${sec.name}`))
      });
    }
    items.push({
      label: 'New section…',
      icon: 'plus',
      fn: () =>
        openSectionDlg({
          onSaved: (sec) => api('/api/bots/upsert', { id: b.id, sectionId: sec.id }).then(() => showToast(`Moved to ${sec.name}`))
        })
    });
    items.push({ sep: true });
    items.push({
      label: b.hidden ? 'Show in sidebar' : 'Hide',
      icon: 'eyeOff',
      fn: () => api('/api/bots/upsert', { id: b.id, hidden: !b.hidden })
    });
    items.push({
      label: 'Delete',
      icon: 'trash',
      danger: true,
      fn: () => confirmAction(`Delete ${b.name}?`, 'Erases its chat, memory, and routines. This cannot be undone.', () => api('/api/bots/delete', { botId: b.id }))
    });
  } else {
    const g = getGroup(id);
    if (!g) return;
    items.push({
      label: g.pinned ? 'Unpin' : 'Pin & highlight',
      icon: g.pinned ? 'pinFilled' : 'pin',
      fn: () => api('/api/groups/upsert', { id: g.id, pinned: !g.pinned })
    });
    items.push({ label: 'Rename', icon: 'edit', fn: () => { ui.renamingId = g.id; renderSidebar(); } });
    items.push({ sep: true });
    items.push({
      label: 'Delete group',
      icon: 'trash',
      danger: true,
      fn: () => confirmAction(`Delete "${g.name}"?`, 'The Bots themselves stay untouched.', () => api('/api/groups/delete', { groupId: g.id }))
    });
  }

  menu.innerHTML = items
    .map((it, i) => {
      if (it.sep) return '<div class="gb-menu-sep"></div>';
      if (it.heading) return `<div class="gb-menu-heading">${esc(it.heading)}</div>`;
      return `<button type="button" class="gb-menu-item ${it.danger ? 'danger' : ''}" data-ctx-i="${i}"><span class="gb-menu-label">${it.icon ? iconSvg(it.icon, 13) : ''}<span>${esc(it.label)}</span></span></button>`;
    })
    .join('');
  menu._items = items;
  menu.hidden = false;
  const rect = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - rect.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - rect.height - 8))}px`;
}
