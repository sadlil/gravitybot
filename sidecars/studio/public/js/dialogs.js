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
      `<button type="button" class="gb-mascot-choice ${m === ui.botDlg.mascot ? 'active' : ''}" data-dlg-mascot="${m}" title="${MASCOT_LABELS[m] || m}" aria-label="${MASCOT_LABELS[m] || m}" aria-pressed="${m === ui.botDlg.mascot}">${mascotSvg(m, ui.botDlg.color, 26)}</button>`
  ).join('');
  $('botDlgColorRow').innerHTML = COLORS.map(
    (c) =>
      `<button type="button" class="gb-swatch ${c === ui.botDlg.color ? 'active' : ''}" style="background:${c}" data-dlg-color="${c}" aria-label="${esc(COLOR_NAMES[c] || c)} color" aria-pressed="${c === ui.botDlg.color}"></button>`
  ).join('');
}

const COZY_NAMES = [
  'Atlas', 'Scout', 'Nova', 'Maya', 'Pixel', 'Vera', 'Orion', 'Miso',
  'Lumen', 'Koda', 'Iris', 'Taro', 'Zephyr', 'Sage', 'Echo', 'Clio',
  'Juno', 'Nori', 'Soren', 'Vesper', 'Arlo', 'Brio', 'Cleo', 'Delta'
];

function setBotDlgMode(mode = 'custom') {
  ui.botDlg.mode = mode;
  const isGallery = mode === 'gallery';
  const card = $('dlgBotCard');
  if (card) card.classList.toggle('gb-dlg-sm', !isGallery);
  if ($('formBot')) $('formBot').hidden = isGallery;
  if ($('botGalleryPane')) $('botGalleryPane').hidden = !isGallery;
  if ($('btnShuffleBot')) $('btnShuffleBot').hidden = isGallery;
  document.querySelectorAll('[data-bot-dlg-mode]').forEach((btn) => {
    const on = btn.dataset.botDlgMode === mode;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', String(on));
  });
  if (isGallery) renderBotGalleryPane();
}

function renderBotGalleryPane() {
  const pane = $('botGalleryPane');
  if (!pane) return;
  const templates = snapshot?.templates || [];
  if (!templates.length) {
    pane.innerHTML = `<p class="gb-muted-copy">No starter templates available.</p>`;
    return;
  }
  pane.innerHTML = `
    <div class="gb-gallery-grid">
      ${templates
        .map((tpl) => {
          const rtCount = (tpl.starterRoutines || []).length;
          return `
            <div class="gb-tpl-card">
              <div>
                <div class="gb-tpl-top">
                  ${mascotSvg(tpl.mascot || 'gemini', tpl.color || '#3B82F6', 32)}
                  <div>
                    <div class="gb-tpl-title">${esc(tpl.name)}</div>
                    <div class="gb-tpl-role">${esc(tpl.label)}</div>
                  </div>
                </div>
                <div class="gb-tpl-desc">${esc(tpl.summary)}</div>
              </div>
              <div class="gb-tpl-foot">
                <span class="gb-tpl-tag">${rtCount ? `${rtCount} routine (paused)` : esc(tpl.category || 'ready')}</span>
                <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-install-tpl="${esc(tpl.id)}">Add</button>
              </div>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

function shuffleBotDlg() {
  const used = new Set(getBots().map((b) => (b.name || '').toLowerCase()));
  const curName = ($('botDlgName')?.value || '').trim().toLowerCase();
  const pool = COZY_NAMES.filter((n) => !used.has(n.toLowerCase()) && n.toLowerCase() !== curName);
  const pickName = pool.length ? pool[Math.floor(Math.random() * pool.length)] : COZY_NAMES[Math.floor(Math.random() * COZY_NAMES.length)];
  const mascotChoices = MASCOTS.filter((m) => m !== 'crown' && m !== ui.botDlg.mascot);
  ui.botDlg.mascot = mascotChoices[Math.floor(Math.random() * mascotChoices.length)] || 'gemini';
  ui.botDlg.color = COLORS[Math.floor(Math.random() * COLORS.length)];
  if ($('botDlgName')) $('botDlgName').value = pickName;
  renderBotDlgPickers();
}

function openCreateBotDlg({ sectionId = '', mode = 'custom' } = {}) {
  const next = snapshot?.nextIdentity || {};
  const n = getBots().length;
  ui.botDlg = {
    id: null,
    mode,
    mascot: MASCOTS.includes(next.mascot) ? next.mascot : 'gemini',
    color: next.color || COLORS[n % COLORS.length],
    sectionId: sectionId || ''
  };
  $('dlgBotTitle').textContent = 'New Bot';
  $('botDlgSubmit').textContent = 'Create';
  $('botDlgName').value = next.name || '';
  $('botDlgLabel').value = '';
  $('botDlgPinned').checked = false;
  if ($('botDlgModeBar')) $('botDlgModeBar').hidden = false;
  if ($('botDlgInstructions')) $('botDlgInstructions').value = '';
  if ($('botDlgModel')) $('botDlgModel').value = 'auto';
  if ($('botDlgAntiJobs')) $('botDlgAntiJobs').value = '';
  if ($('botDlgBoundaries')) $('botDlgBoundaries').value = '';
  if ($('botDlgNotifications')) $('botDlgNotifications').checked = true;
  if ($('botDlgAdvanced')) $('botDlgAdvanced').open = false;
  populateBotSectionSelect(ui.botDlg.sectionId);
  renderBotDlgPickers();
  setBotDlgMode(mode);
  openDlg('dlgBot');
  if (mode === 'custom') {
    $('botDlgName').focus();
    $('botDlgName').select();
  }
}

function openEditBotDlg(botId, { expandAdvanced = false } = {}) {
  const bot = getBot(botId);
  if (!bot) return;
  ui.botDlg = {
    id: bot.id,
    mode: 'custom',
    mascot: MASCOTS.includes(bot.mascot) ? bot.mascot : 'gemini',
    color: bot.color || COLORS[0],
    sectionId: bot.sectionId || ''
  };
  $('dlgBotTitle').textContent = `Edit ${bot.name}`;
  $('botDlgSubmit').textContent = 'Save changes';
  $('botDlgName').value = bot.name || '';
  $('botDlgLabel').value = bot.label || '';
  $('botDlgPinned').checked = Boolean(bot.pinned);
  if ($('botDlgModeBar')) $('botDlgModeBar').hidden = true;
  if ($('botGalleryPane')) $('botGalleryPane').hidden = true;
  if ($('formBot')) $('formBot').hidden = false;
  if ($('dlgBotCard')) $('dlgBotCard').classList.add('gb-dlg-sm');
  if ($('botDlgInstructions')) $('botDlgInstructions').value = bot.instructions || '';
  const knownModels = [
    'auto',
    'gemini-4-hydrogen-low',
    'gemini-4-hydrogen-medium',
    'gemini-4-hydrogen-high',
    'flash_lite',
    'flash',
    'pro'
  ];
  if ($('botDlgModel')) $('botDlgModel').value = knownModels.includes(bot.model) ? bot.model : 'auto';
  if ($('botDlgAntiJobs')) $('botDlgAntiJobs').value = (bot.antiJobs || []).join('\n');
  if ($('botDlgBoundaries')) $('botDlgBoundaries').value = (bot.approvalBoundaries || []).join('\n');
  if ($('botDlgNotifications')) $('botDlgNotifications').checked = bot.notifications !== false;
  if ($('botDlgAdvanced')) $('botDlgAdvanced').open = Boolean(expandAdvanced);
  populateBotSectionSelect(ui.botDlg.sectionId);
  renderBotDlgPickers();
  openDlg('dlgBot');
  if (expandAdvanced && $('botDlgInstructions')) $('botDlgInstructions').focus();
  else {
    $('botDlgName').focus();
    $('botDlgName').select();
  }
}

// ---------------------------------------------------------------------------
// Create / Rename Section Dialog
// ---------------------------------------------------------------------------

function openSectionDlg({ id = null, onSaved = null } = {}) {
  const existing = id ? getSection(id) : null;
  ui.sectionDlg = { id: existing?.id || null, onSaved };
  $('dlgSectionTitle').textContent = existing ? 'Edit section' : 'New section';
  $('sectionSubmitBtn').textContent = existing ? 'Save' : 'Create';
  $('sectionNameInput').value = existing?.name || '';
  if ($('sectionInstructionsInput')) $('sectionInstructionsInput').value = existing?.instructions || '';
  const leadSel = $('sectionLeadSelect');
  if (leadSel) {
    const candidates = existing ? getBots().filter((b) => b.sectionId === existing.id || !b.sectionId) : getBots();
    leadSel.innerHTML =
      `<option value="">No lead Bot</option>` +
      candidates.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}${b.label ? ` (${esc(b.label)})` : ''}</option>`).join('');
    leadSel.value = existing?.leadBotId || '';
    if ($('sectionLeadRow')) $('sectionLeadRow').hidden = candidates.length === 0;
  }
  openDlg('dlgSection');
  $('sectionNameInput').focus();
  if (existing) $('sectionNameInput').select();
}

// ---------------------------------------------------------------------------
// Portable Team / Bot Markdown Package Dialog (.md Import / Export)
// ---------------------------------------------------------------------------

async function openPackageDlg({ mode = 'export', sectionId = '', botId = '' } = {}) {
  ui.pkgDlg = {
    mode: getBots().length === 0 ? 'import' : mode,
    scope: sectionId ? `sec:${sectionId}` : botId ? `bot:${botId}` : 'all',
    markdown: '',
    title: 'gravitybot-team',
    preview: null,
    importText: ''
  };
  openDlg('dlgPackage');
  renderPackageDlg();
  if (ui.pkgDlg.mode === 'export' && getBots().length > 0) {
    await refreshPackageExport();
  }
}

async function refreshPackageExport() {
  if (!ui.pkgDlg) return;
  const scope = ui.pkgDlg.scope || 'all';
  const payload =
    scope.startsWith('sec:')
      ? { sectionId: scope.slice(4) }
      : scope.startsWith('bot:')
        ? { botIds: [scope.slice(4)] }
        : {};
  try {
    const res = await api('/api/packages/export', payload);
    ui.pkgDlg.markdown = res.markdown || '';
    ui.pkgDlg.title = (res.title || 'gravitybot-package').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    renderPackageDlg();
  } catch (err) {
    showToast(err.message);
  }
}

function renderPackageDlg() {
  const body = $('dlgPackageBody');
  if (!body || !ui.pkgDlg) return;
  const { mode, scope, markdown, preview, importText } = ui.pkgDlg;
  const bots = getBots();
  const sections = getSections();

  const tabsHtml = `
    <div class="gb-bot-mode-bar">
      <div class="gb-seg" role="tablist" aria-label="Package action">
        <button type="button" class="${mode === 'export' ? 'active' : ''}" data-pkg-mode="export" ${bots.length === 0 ? 'disabled' : ''}>Export (.md)</button>
        <button type="button" class="${mode === 'import' ? 'active' : ''}" data-pkg-mode="import">Import (.md)</button>
      </div>
    </div>
  `;

  if (mode === 'export') {
    body.innerHTML = `
      ${tabsHtml}
      <div class="gb-stack">
        <div class="gb-field-row">
          <label for="pkgScopeSelect" class="gb-field-label">What to include</label>
          <select id="pkgScopeSelect" class="gb-select">
            <option value="all" ${scope === 'all' ? 'selected' : ''}>All Bots (${bots.length})</option>
            ${sections.map((s) => `<option value="sec:${esc(s.id)}" ${scope === `sec:${s.id}` ? 'selected' : ''}>Section: ${esc(s.name)}</option>`).join('')}
            ${bots.map((b) => `<option value="bot:${esc(b.id)}" ${scope === `bot:${b.id}` ? 'selected' : ''}>Bot: ${esc(b.name)}</option>`).join('')}
          </select>
        </div>
        <p class="gb-muted-copy">Chats, private memories, and webhook keys are never included. Starter routines export paused.</p>
        <label for="pkgExportOutput" class="visually-hidden">Exported package markdown</label>
        <textarea id="pkgExportOutput" class="gb-textarea gb-mono" rows="8" readonly>${esc(markdown)}</textarea>
        <footer class="gb-dlg-foot">
          <button type="button" class="gb-btn" data-pkg-copy="1">${iconSvg('copy', 13)}<span>Copy .md</span></button>
          <button type="button" class="gb-btn gb-btn-primary" data-pkg-download="1">${iconSvg('download', 13)}<span>Download .md</span></button>
        </footer>
      </div>
    `;
    return;
  }

  body.innerHTML = `
    ${tabsHtml}
    <div class="gb-stack">
      <div class="gb-select-row">
        <span class="gb-muted-copy">Paste a GravityBot <code>.md</code> playbook or pick a file from disk.</span>
        <button type="button" class="gb-btn gb-btn-sm" id="btnPickPkgFile">${iconSvg('upload', 13)}<span>Choose file</span></button>
        <input type="file" id="pkgFileInput" accept=".md,.markdown,.txt,.json" hidden />
      </div>
      <label for="pkgImportInput" class="visually-hidden">Package markdown to import</label>
      <textarea id="pkgImportInput" class="gb-textarea gb-mono" rows="7" placeholder="# Team Package…">${esc(importText || '')}</textarea>
      ${
        preview
          ? `<div class="gb-pkg-preview">
              <strong>${esc(preview.title)}</strong> — ${preview.botCount} Bot${preview.botCount === 1 ? '' : 's'}${preview.groupCount ? `, ${preview.groupCount} group` : ''}${preview.routineCount ? `, ${preview.routineCount} routine (paused)` : ''}${preview.skillCount ? `, ${preview.skillCount} skill` : ''}
            </div>`
          : ''
      }
      <footer class="gb-dlg-foot">
        <button type="button" class="gb-btn" id="btnPreviewPkg">Preview</button>
        <button type="button" class="gb-btn gb-btn-primary" id="btnConfirmPkgImport">Import Team</button>
      </footer>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Group, Routine, Settings, Shortcuts, Palette
// ---------------------------------------------------------------------------

function openSubthreadDlg({ botId, subthreadId = null } = {}) {
  const existing = subthreadId ? resolveThreadById(subthreadId) : null;
  const ownerId = botId || existing?.bot?.id || (getSelected()?.bot?.id || getSelected()?.item?.id);
  if (!ownerId) return;
  ui.subthreadDlg = { botId: ownerId, subthreadId: existing?.type === 'subthread' ? existing.item.id : null };
  $('dlgSubthreadTitle').textContent = ui.subthreadDlg.subthreadId ? 'Rename thread' : 'New topic thread';
  $('subthreadSubmitBtn').textContent = ui.subthreadDlg.subthreadId ? 'Save' : 'Start thread';
  $('subthreadTitleInput').value = ui.subthreadDlg.subthreadId ? existing.item.title : '';
  openDlg('dlgSubthread');
  $('subthreadTitleInput').focus();
  if (ui.subthreadDlg.subthreadId) $('subthreadTitleInput').select();
}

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
  ui.routineEditor = null;
  renderRoutineDlg();
  openDlg('dlgRoutine');
}

function inferPresetFromRoutine(r) {
  if (!r) return 'weekdays';
  if (r.triggerType === 'interval') return 'interval';
  if (r.triggerType === 'once') return 'once';
  if (r.triggerType === 'webhook') return 'webhook';
  if (r.cronExpression === '0 9 * * 1-5') return 'weekdays';
  if (r.cronExpression === '0 9 * * *') return 'daily';
  return 'cron';
}

function openRoutineEditorDlg({ routineId = null, botId = null, prefillPrompt = '', prefillName = '' } = {}) {
  const existing = routineId ? (snapshot?.routines || []).find((x) => x.id === routineId) : null;
  const fallbackBotId = botId || existing?.botId || (getSelected()?.type === 'bot' ? getSelected().item.id : getBots()[0]?.id || '');
  if (!fallbackBotId) {
    showToast('Create a Bot first.');
    return;
  }
  ui.activeRoutineId = existing?.id || null;
  ui.routineEditor = {
    id: existing?.id || null,
    botId: fallbackBotId,
    name: existing?.name || prefillName || '',
    prompt: existing?.prompt || prefillPrompt || '',
    preset: inferPresetFromRoutine(existing),
    cronExpression: existing?.cronExpression || '0 9 * * 1-5',
    intervalMinutes: existing?.intervalMinutes || 60,
    delayMinutes: 30,
    accessMode: existing?.accessMode || 'standard',
    quietWhenIdle: existing ? Boolean(existing.quietWhenIdle) : false,
    doneWhen: existing?.doneWhen || '',
    enabled: existing ? Boolean(existing.enabled) : true
  };
  renderRoutineDlg();
  openDlg('dlgRoutine');
  $('rtNameInput')?.focus();
}

function renderRoutineDlg() {
  if (ui.routineEditor) {
    const ed = ui.routineEditor;
    const bots = getBots();
    $('dlgRoutineTitle').textContent = ed.id ? 'Edit routine' : 'Schedule automation';
    const presets = [
      ['weekdays', 'Weekdays 9 AM'],
      ['daily', 'Daily 9 AM'],
      ['interval', 'Interval'],
      ['once', 'Once'],
      ['webhook', 'Webhook'],
      ['cron', 'Custom Cron']
    ];
    $('dlgRoutineBody').innerHTML = `
      <form id="formRoutineBuilder" class="gb-stack">
        <div class="gb-field-row">
          <label for="rtBotSelect" class="gb-field-label">Who runs this</label>
          <select id="rtBotSelect" class="gb-select">
            ${bots.map((b) => `<option value="${esc(b.id)}" ${b.id === ed.botId ? 'selected' : ''}>${esc(b.name)}${b.label ? ` (${esc(b.label)})` : ''}</option>`).join('')}
          </select>
        </div>

        <div class="gb-field-row">
          <label for="rtNameInput" class="gb-field-label">Automation name</label>
          <input type="text" id="rtNameInput" class="gb-input" placeholder="e.g. Morning PR &amp; CI check-in" value="${esc(ed.name)}" maxlength="60" required />
        </div>

        <div class="gb-field-row">
          <label for="rtPromptInput" class="gb-field-label">What to do</label>
          <textarea id="rtPromptInput" class="gb-textarea" rows="3" placeholder="Describe what to check, summarize, or prepare…" required>${esc(ed.prompt)}</textarea>
        </div>

        <div class="gb-field-row">
          <span class="gb-field-label">Starts</span>
          <div class="gb-preset-chips" role="group" aria-label="Schedule trigger">
            ${presets
              .map(([k, label]) => `<button type="button" class="gb-chip-btn ${ed.preset === k ? 'active' : ''}" data-rt-preset="${k}" aria-pressed="${ed.preset === k}">${esc(label)}</button>`)
              .join('')}
          </div>
          ${
            ed.preset === 'interval'
              ? `<div style="margin-top:6px">
                  <label for="rtIntervalSelect" class="visually-hidden">Interval</label>
                  <select id="rtIntervalSelect" class="gb-select">
                    ${[
                      [15, 'Every 15 minutes'],
                      [30, 'Every 30 minutes'],
                      [60, 'Every hour'],
                      [120, 'Every 2 hours'],
                      [240, 'Every 4 hours'],
                      [720, 'Every 12 hours'],
                      [1440, 'Every 24 hours']
                    ]
                      .map(([v, lbl]) => `<option value="${v}" ${Number(ed.intervalMinutes) === v ? 'selected' : ''}>${lbl}</option>`)
                      .join('')}
                  </select>
                </div>`
              : ed.preset === 'once'
                ? `<div style="margin-top:6px">
                    <label for="rtDelaySelect" class="visually-hidden">Run once after</label>
                    <select id="rtDelaySelect" class="gb-select">
                      ${[
                        [15, 'In 15 minutes'],
                        [30, 'In 30 minutes'],
                        [60, 'In 1 hour'],
                        [180, 'In 3 hours'],
                        [1440, 'Tomorrow (in 24 hours)']
                      ]
                        .map(([v, lbl]) => `<option value="${v}" ${Number(ed.delayMinutes) === v ? 'selected' : ''}>${lbl}</option>`)
                        .join('')}
                    </select>
                  </div>`
                : ed.preset === 'cron'
                  ? `<div style="margin-top:6px">
                      <label for="rtCronInput" class="visually-hidden">5-field cron expression</label>
                      <input type="text" id="rtCronInput" class="gb-input gb-mono" value="${esc(ed.cronExpression)}" placeholder="0 9 * * 1-5" />
                    </div>`
                  : ''
          }
        </div>

        <div class="gb-field-row">
          <span class="gb-field-label">Access level</span>
          <div class="gb-seg">
            <button type="button" class="${ed.accessMode !== 'read_only' ? 'active' : ''}" data-rt-access="standard">Standard</button>
            <button type="button" class="${ed.accessMode === 'read_only' ? 'active' : ''}" data-rt-access="read_only">Read-only check-in</button>
          </div>
        </div>

        <div class="gb-setting-row" style="padding:4px 0">
          <div>
            <label for="rtQuietChk" class="gb-setting-label">Quiet when nothing new</label>
            <div class="gb-setting-sub">Stay silent in chat when output is <code>NOTHING NEW</code></div>
          </div>
          <label class="gb-switch">
            <input type="checkbox" id="rtQuietChk" ${ed.quietWhenIdle ? 'checked' : ''} />
            <span class="gb-switch-track"></span>
          </label>
        </div>

        <div class="gb-field-row">
          <label for="rtDoneWhenInput" class="gb-field-label">Goal / stopping condition (optional)</label>
          <input type="text" id="rtDoneWhenInput" class="gb-input" placeholder="e.g. Until PR #42 merges or deploy succeeds" value="${esc(ed.doneWhen || '')}" maxlength="180" />
        </div>

        <footer class="gb-dlg-foot">
          <button type="button" class="gb-btn gb-btn-ghost" data-close-dlg="dlgRoutine">Cancel</button>
          <button type="submit" class="gb-btn gb-btn-primary">${ed.id ? 'Save routine' : 'Schedule'}</button>
        </footer>
      </form>
    `;
    return;
  }

  const r = (snapshot?.routines || []).find((x) => x.id === ui.activeRoutineId);
  if (!r) { closeDlg('dlgRoutine'); return; }
  const bot = getBot(r.botId);
  const webhookUrl = `${window.location.origin}${r.webhookPath}`;
  $('dlgRoutineTitle').textContent = r.name;
  $('dlgRoutineBody').innerHTML = `
    <div class="gb-stack">
      ${
        r.health === 'needs_input'
          ? `<div class="gb-health-banner warn">
              <div>
                <strong>Needs your input</strong>
                <div>${esc(r.needsInputQuestion || 'This routine asked a clarifying question.')}</div>
              </div>
              <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-rt-answer="${esc(r.id)}">Answer</button>
            </div>`
          : r.health === 'auto_paused'
            ? `<div class="gb-health-banner danger">
                <div>
                  <strong>Paused automatically</strong>
                  <div>${esc(r.pausedReason || 'Paused after repeated errors.')}</div>
                </div>
                <button type="button" class="gb-btn gb-btn-sm" data-rt-toggle="${esc(r.id)}" data-on="0">Resume</button>
              </div>`
            : ''
      }
      <div class="gb-setting-row" style="padding-top:0">
        <div>
          <div class="gb-setting-label">${esc(bot?.name || 'Bot')} · ${esc(r.scheduleText)}</div>
          ${r.sentence ? `<div class="gb-rt-sentence">${esc(r.sentence)}</div>` : ''}
          ${r.nextRunAt ? `<div class="gb-setting-sub">Next run: ${esc(new Date(r.nextRunAt).toLocaleString())}</div>` : ''}
        </div>
        <label class="gb-switch"><input type="checkbox" ${r.enabled ? 'checked' : ''} data-rt-toggle="${esc(r.id)}" data-on="${r.enabled ? '1' : '0'}" /><span class="gb-switch-track"></span></label>
      </div>
      <div class="gb-mem-badges">
        <span class="gb-tpl-tag">${r.accessMode === 'read_only' ? 'read-only check-in' : 'standard access'}</span>
        ${r.quietWhenIdle ? `<span class="gb-tpl-tag">quiet (${r.skippedSilentCount || 0} silent)</span>` : ''}
        ${r.doneWhen ? `<span class="gb-tpl-tag">goal: ${esc(r.doneWhen)}</span>` : ''}
      </div>
      <div style="font-size:13px;padding:10px 12px;border-radius:9px;background:var(--bg-elevated);color:var(--text-1)">${esc(r.prompt)}</div>
      ${
        r.triggerType === 'webhook'
          ? `<div class="gb-stack" style="gap:6px">
              <div class="gb-copy-box" data-copy-val="${esc(webhookUrl)}"><span class="gb-copy-val gb-mono">${esc(webhookUrl)}</span><span>Copy URL</span></div>
              <div style="display:flex;gap:6px;align-items:center">
                <div class="gb-copy-box" style="flex:1" data-copy-val="${esc(r.webhookKey)}"><span class="gb-copy-val gb-mono">Bearer ${esc(r.webhookKey)}</span><span>Copy key</span></div>
                <button type="button" class="gb-btn gb-btn-sm" data-rt-rotate="${esc(r.id)}" title="Rotate webhook key">${iconSvg('refresh', 12)}<span>Rotate</span></button>
              </div>
            </div>`
          : ''
      }
      ${
        r.history?.length
          ? `<div>
              <div class="gb-sec-title">Recent runs</div>
              <div class="gb-list-stack">${r.history
                .slice(0, 6)
                .map((h) => `<div class="gb-item-row"><span class="gb-run-pill ${h.status === 'succeeded_quiet' ? 'succeeded' : h.status}">${esc(h.status === 'succeeded_quiet' ? 'quiet' : h.status)}</span><span class="gb-item-sub" style="flex:1">${esc(h.summary || h.error || relTime(h.timestamp))}</span></div>`)
                .join('')}</div>
            </div>`
          : ''
      }
      <footer class="gb-dlg-foot" style="justify-content:space-between">
        <button type="button" class="gb-btn-danger-link" data-rt-del="${esc(r.id)}">Delete</button>
        <div style="display:flex;gap:6px">
          <button type="button" class="gb-btn gb-btn-sm" data-rt-edit="${esc(r.id)}">Edit</button>
          <button type="button" class="gb-btn gb-btn-sm" data-rt-chat="${esc(r.id)}">In chat</button>
          <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-rt-test="${esc(r.id)}">Test</button>
        </div>
      </footer>
    </div>
  `;
}

async function openRoutinesHubDlg({ tab = 'list' } = {}) {
  ui.routinesHubTab = tab;
  renderRoutinesHubDlg();
  openDlg('dlgRoutinesHub');
  if (tab === 'timeline') {
    await refreshRoutinesTimeline();
  }
}

async function refreshRoutinesTimeline() {
  try {
    ui.routinesTimeline = await api('/api/routines/timeline?days=7');
    if ($('dlgRoutinesHub')?.open && ui.routinesHubTab === 'timeline') {
      renderRoutinesHubDlg();
    }
  } catch (err) {
    showToast(err.message);
  }
}

function renderRoutinesHubDlg() {
  const body = $('dlgRoutinesHubBody');
  if (!body) return;
  const tab = ui.routinesHubTab || 'list';
  const routines = [...(snapshot?.routines || [])];
  const rank = (r) =>
    r.health === 'needs_input' ? 0 : r.health === 'auto_paused' ? 1 : r.enabled ? 2 : 3;
  routines.sort((a, b) => rank(a) - rank(b));

  const headerBar = `
    <div class="gb-bot-mode-bar">
      <div class="gb-seg" role="tablist" aria-label="Automations view">
        <button type="button" class="${tab === 'list' ? 'active' : ''}" data-hub-tab="list">Automations (${routines.length})</button>
        <button type="button" class="${tab === 'timeline' ? 'active' : ''}" data-hub-tab="timeline">7-Day Schedule</button>
      </div>
      <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-open-rt-editor="1">+ New</button>
    </div>
  `;

  if (tab === 'timeline') {
    const tl = ui.routinesTimeline;
    const days = tl?.days || [];
    body.innerHTML = `
      ${headerBar}
      ${
        !tl
          ? `<p class="gb-muted-copy">Loading upcoming 7-day schedule…</p>`
          : days.length === 0
            ? `<p class="gb-muted-copy">No scheduled runs over the next 7 days. Enable or create an automation to see its timeline.</p>`
            : `<div class="gb-stack" style="gap:12px">
                ${days
                  .map(
                    (d) => `<div class="gb-timeline-day">
                      <div class="gb-sec-title">${esc(d.date)} (${d.items.length})</div>
                      <div class="gb-list-stack">
                        ${d.items
                          .slice(0, 12)
                          .map((it) => {
                            const tStr = new Date(it.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                            return `<div class="gb-item-row click" data-open-rt="${esc(it.routineId)}">
                              <span class="gb-mono gb-item-sub" style="min-width:64px">${esc(tStr)}</span>
                              ${mascotSvg(it.botMascot || 'gemini', it.botColor || '#3B82F6', 18)}
                              <div style="flex:1;min-width:0">
                                <div class="gb-item-title">${esc(it.routineName)}</div>
                                <div class="gb-item-sub">${esc(it.botName)}${it.accessMode === 'read_only' ? ' · read-only' : ''}${it.quietWhenIdle ? ' · quiet' : ''}</div>
                              </div>
                            </div>`;
                          })
                          .join('')}
                      </div>
                    </div>`
                  )
                  .join('')}
              </div>`
      }
    `;
    return;
  }

  body.innerHTML = `
    ${headerBar}
    ${
      routines.length === 0
        ? `<p class="gb-muted-copy">No automations yet. Schedule recurring check-ins, intervals, follow-ups, or webhooks for any Bot.</p>`
        : `<div class="gb-list-stack">
            ${routines
              .map((r) => {
                const bot = getBot(r.botId);
                return `<div class="gb-item-row click" data-open-rt="${esc(r.id)}">
                  ${mascotSvg(bot?.mascot || 'gemini', bot?.color || '#3B82F6', 24)}
                  <div style="flex:1;min-width:0">
                    <div class="gb-row-top">
                      <span class="gb-item-title">${esc(r.name)}</span>
                      ${
                        r.health === 'needs_input'
                          ? `<span class="gb-run-pill running">Needs input</span>`
                          : r.health === 'auto_paused'
                            ? `<span class="gb-run-pill failed">Auto-paused</span>`
                            : r.health === 'completed'
                              ? `<span class="gb-tpl-tag">completed</span>`
                              : ''
                      }
                    </div>
                    <div class="gb-item-sub" style="white-space:normal">${esc(r.sentence || `${bot?.name || 'Bot'} · ${r.scheduleText}`)}</div>
                  </div>
                  <label class="gb-switch" data-stop="1"><input type="checkbox" aria-label="Enable ${esc(r.name)}" ${r.enabled ? 'checked' : ''} data-rt-toggle="${esc(r.id)}" data-on="${r.enabled ? '1' : '0'}" /><span class="gb-switch-track"></span></label>
                </div>`;
              })
              .join('')}
          </div>`
    }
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
  const shared = snapshot?.sharedMemory || [];
  const audit = snapshot?.auditLog || [];
  const resolvedTz = snapshot?.timezoneResolved || 'UTC';
  const curTz = s.timezone || 'auto';
  const tzChoices = Array.from(
    new Set(['auto', resolvedTz, 'UTC', 'America/Los_Angeles', 'America/New_York', 'Europe/London', 'Europe/Berlin', 'Asia/Tokyo', 'Asia/Singapore'])
  );

  $('dlgSettingsBody').innerHTML = `
    <div class="gb-stack" style="gap:6px">
      <div class="gb-setting-row">
        <div>
          <div class="gb-setting-label">Appearance</div>
        </div>
        <div class="gb-seg">
          ${['system', 'light', 'dark']
            .map((m) => `<button type="button" class="${(s.appearance || 'system') === m ? 'active' : ''}" data-set-appearance="${m}" aria-pressed="${(s.appearance || 'system') === m}">${m[0].toUpperCase() + m.slice(1)}</button>`)
            .join('')}
        </div>
      </div>

      <div class="gb-setting-row">
        <div>
          <div class="gb-setting-label">Workspace detail mode</div>
          <div class="gb-setting-sub">Advanced reveals live XML prompt gauges &amp; byte metrics</div>
        </div>
        <div class="gb-seg">
          ${['simple', 'advanced']
            .map((m) => `<button type="button" class="${(s.interfaceMode || 'simple') === m ? 'active' : ''}" data-set-ifmode="${m}" aria-pressed="${(s.interfaceMode || 'simple') === m}">${m[0].toUpperCase() + m.slice(1)}</button>`)
            .join('')}
        </div>
      </div>

      <div class="gb-setting-row">
        <div>
          <label for="selTimezone" class="gb-setting-label">Time zone</label>
          <div class="gb-setting-sub">Used for scheduled Bot routines</div>
        </div>
        <select id="selTimezone" class="gb-select" style="width:auto;max-width:190px">
          ${tzChoices
            .map((tz) => `<option value="${esc(tz)}" ${curTz === tz ? 'selected' : ''}>${tz === 'auto' ? `Auto (${esc(resolvedTz)})` : esc(tz)}</option>`)
            .join('')}
        </select>
      </div>

      <div class="gb-setting-row">
        <div>
          <label for="chkAutoReview" class="gb-setting-label">Ask before risky actions</label>
          <div class="gb-setting-sub">Pause deletes, pushes, deploys, and external sends.</div>
        </div>
        <label class="gb-switch"><input type="checkbox" id="chkAutoReview" ${s.autoReview !== false ? 'checked' : ''} /><span class="gb-switch-track"></span></label>
      </div>

      <div style="padding-top:4px">
        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnToggleRules" style="padding-left:0" aria-expanded="${Boolean(ui.rulesExpanded)}">
          ${iconSvg(ui.rulesExpanded ? 'chevronDown' : 'chevronRight', 13)}
          <span>Custom rules (${rules.length})</span>
        </button>
        ${
          ui.rulesExpanded
            ? `<div class="gb-stack" style="margin-top:8px;gap:8px">
                ${
                  rules.length
                    ? rules
                        .map((r) => {
                          const scopedBot = r.botId ? getBot(r.botId) : null;
                          return `<div class="gb-item-row">
                            <span class="gb-item-title">${esc(r.action === 'allow' ? 'Allow: ' : 'Ask: ')}${esc(r.description)}${scopedBot ? ` (${esc(scopedBot.name)})` : ''}</span>
                            <button type="button" class="gb-btn-danger-link" data-del-rule="${esc(r.id)}">Remove</button>
                          </div>`;
                        })
                        .join('')
                    : `<p class="gb-muted-copy">No custom rules yet — or just tell any Bot "always ask before X".</p>`
                }
                <form id="formAddRule" style="display:flex;gap:6px">
                  <label for="newRuleDesc" class="visually-hidden">Rule description</label>
                  <input type="text" id="newRuleDesc" class="gb-input" placeholder="e.g. deploy, send email" required />
                  <label for="newRuleAction" class="visually-hidden">Rule action</label>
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

      <details class="gb-details">
        <summary>Rules for every Bot ${s.everyBotRules ? '(active)' : ''}</summary>
        <form id="formEveryBotRules" class="gb-stack">
          <label for="txtEveryBotRules" class="visually-hidden">Standing rules for every Bot</label>
          <textarea id="txtEveryBotRules" class="gb-textarea" rows="3" placeholder="e.g. Always cite file paths, prefer concise summaries, run tests before claiming done…">${esc(s.everyBotRules || '')}</textarea>
          <div class="gb-dlg-foot">
            <button type="submit" class="gb-btn gb-btn-primary gb-btn-sm">Save global rules</button>
          </div>
        </form>
      </details>

      <details class="gb-details">
        <summary>Shared memory across Bots (${shared.length})</summary>
        <div class="gb-stack" style="margin-top:8px;gap:6px">
          ${
            shared.length
              ? shared
                  .map(
                    (sm) => `<div class="gb-item-row">
                      <span class="gb-item-sub" style="white-space:normal;color:var(--text-1);flex:1">${esc(sm.content)}</span>
                      <button type="button" class="gb-btn-danger-link" data-del-shared="${esc(sm.id)}">Remove</button>
                    </div>`
                  )
                  .join('')
              : `<p class="gb-muted-copy">Facts saved here are remembered by every Bot.</p>`
          }
          <form id="formAddSharedMem" style="display:flex;gap:6px">
            <label for="newSharedMemInput" class="visually-hidden">Shared fact</label>
            <input type="text" id="newSharedMemInput" class="gb-input" placeholder="e.g. Prefer concise markdown summaries" required />
            <button type="submit" class="gb-btn gb-btn-sm">Add</button>
          </form>
        </div>
      </details>

      ${
        audit.length
          ? `<details class="gb-details">
              <summary>Recent Auto-Review audit (${audit.length})</summary>
              <div class="gb-list-stack" style="margin-top:8px">${audit
                .slice(0, 8)
                .map((a) => {
                  const ab = a.botId ? getBot(a.botId) : null;
                  return `<div class="gb-item-row">
                    <span class="gb-run-pill ${String(a.decision).startsWith('approved') ? 'succeeded' : a.decision === 'deny' || a.decision === 'denied' ? 'failed' : 'running'}">${esc(a.decision)}</span>
                    <span class="gb-item-sub" style="flex:1">${esc(ab ? `${ab.name}: ` : '')}${esc(a.target || a.toolName)}</span>
                  </div>`;
                })
                .join('')}</div>
            </details>`
          : ''
      }

      <div class="gb-setting-row" style="margin-top:4px;padding-bottom:0">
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
    ['⌘ R', 'Automations & 7-day schedule'],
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
    for (const st of b.subthreads || []) {
      if (q && st.title.toLowerCase().includes(q)) {
        items.push({ title: `${b.name} ↳ ${st.title}`, sub: 'Thread', fn: () => selectThread(st.id) });
      }
    }
  }
  for (const g of getGroups()) {
    if (!q || g.name.toLowerCase().includes(q)) {
      items.push({ title: g.name, sub: g.pinned ? 'Pinned · Group' : 'Group', fn: () => selectThread(g.id) });
    }
  }
  for (const sk of snapshot?.skills || []) {
    if (q && (sk.title.toLowerCase().includes(q) || sk.slug.toLowerCase().includes(q))) {
      items.push({
        title: `/${sk.slug} — ${sk.title}`,
        sub: 'Skill',
        fn: () => {
          ui.skillSlug = sk.slug;
          renderComposerChips();
          $('composerInput')?.focus();
        }
      });
    }
  }
  for (const rt of snapshot?.routines || []) {
    if (q && rt.name.toLowerCase().includes(q)) {
      items.push({ title: rt.name, sub: 'Routine', fn: () => openRoutineDlg(rt.id) });
    }
  }
  if (!q) {
    items.push({ title: 'New Bot', sub: '⌘N', fn: () => openCreateBotDlg() });
    items.push({ title: 'Starter gallery', sub: 'Ready-Bot templates', fn: () => openCreateBotDlg({ mode: 'gallery' }) });
    items.push({ title: 'Automations & 7-day schedule', sub: '⌘R', fn: () => openRoutinesHubDlg() });
    items.push({ title: 'Team packages (.md)', sub: 'Import or export playbooks', fn: () => openPackageDlg() });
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
  if (type === 'subthread') {
    const resolved = resolveThreadById(id);
    if (!resolved || resolved.type !== 'subthread') return;
    const st = resolved.item;
    items.push({
      label: 'Rename thread',
      icon: 'edit',
      fn: () => openSubthreadDlg({ botId: resolved.bot.id, subthreadId: st.id })
    });
    items.push({
      label: 'Clear messages',
      icon: 'refresh',
      fn: () => api('/api/messages/clear', { threadId: st.id }).then(() => showToast('Thread cleared'))
    });
    items.push({ sep: true });
    items.push({
      label: 'Delete thread',
      icon: 'trash',
      danger: true,
      fn: () =>
        confirmAction(`Delete "${st.title}"?`, 'Removes this sub-thread. Main Bot chat and memories are kept.', () =>
          api('/api/subthreads/delete', { subthreadId: st.id }).then(() => {
            if (ui.selectedId === st.id) selectThread(resolved.bot.id);
            showToast('Thread deleted');
          })
        )
    });
  } else if (type === 'bot') {
    const b = getBot(id);
    if (!b) return;
    const sections = getSections();
    items.push({
      label: 'New topic thread…',
      icon: 'plus',
      fn: () => openSubthreadDlg({ botId: b.id })
    });
    items.push({
      label: b.pinned ? 'Unpin' : 'Pin & highlight',
      icon: b.pinned ? 'pinFilled' : 'pin',
      fn: () => api('/api/bots/upsert', { id: b.id, pinned: !b.pinned })
    });
    items.push({ label: 'Edit Bot', icon: 'edit', fn: () => openEditBotDlg(b.id) });
    items.push({
      label: 'Duplicate',
      icon: 'copy',
      fn: () => api('/api/bots/clone', { botId: b.id }).then((res) => { selectThread(res.bot.id); showToast(`Duplicated ${res.bot.name}`); })
    });
    items.push({
      label: 'Export package (.md)',
      icon: 'download',
      fn: () => openPackageDlg({ mode: 'export', botId: b.id })
    });
    items.push({ label: 'Rename', icon: 'edit', fn: () => { ui.renamingId = b.id; renderSidebar(true); } });
    items.push({
      label: b.unreadCount > 0 ? 'Mark as read' : 'Mark as unread',
      icon: 'check',
      fn: () => api(b.unreadCount > 0 ? '/api/threads/mark-read' : '/api/threads/mark-unread', { threadId: b.id })
    });
    items.push({
      label: 'Clear messages',
      icon: 'refresh',
      fn: () => confirmAction(`Clear ${b.name}'s chat?`, 'Clears message history while keeping saved memories and routines.', () => api('/api/messages/clear', { threadId: b.id }).then(() => showToast('Messages cleared')), 'Clear')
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
    const sections = getSections();
    items.push({
      label: g.pinned ? 'Unpin' : 'Pin & highlight',
      icon: g.pinned ? 'pinFilled' : 'pin',
      fn: () => api('/api/groups/upsert', { id: g.id, pinned: !g.pinned })
    });
    items.push({ label: 'Rename', icon: 'edit', fn: () => { ui.renamingId = g.id; renderSidebar(); } });
    if (sections.length) {
      items.push({ sep: true });
      items.push({ heading: 'Section' });
      if (g.sectionId) {
        items.push({
          label: 'Remove from section',
          icon: 'close',
          fn: () => api('/api/groups/upsert', { id: g.id, sectionId: null }).then(() => showToast('Removed from section'))
        });
      }
      for (const sec of sections) {
        items.push({
          label: sec.name,
          icon: g.sectionId === sec.id ? 'check' : 'folder',
          fn: () => api('/api/groups/upsert', { id: g.id, sectionId: sec.id }).then(() => showToast(`Moved to ${sec.name}`))
        });
      }
    }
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
  if (typeof menu.showPopover === 'function') {
    try { menu.showPopover(); } catch { menu.classList.add('is-open'); }
  } else {
    menu.classList.add('is-open');
  }
  const rect = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - rect.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - rect.height - 8))}px`;
}
