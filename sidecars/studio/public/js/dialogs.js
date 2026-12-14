// Pure, simple dialogs: Create New Bot, Bot Templates, Sections, Group, Schedules, 2-Column Settings, Search, Context Menus.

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
  $('dlgConfirmCancel')?.focus();
}

// ---------------------------------------------------------------------------
// Create / Edit Bot Dialog (Pure: Icon preview, Name, Role, Shape, Color, Details)
// ---------------------------------------------------------------------------

function renderBotDlgPickers() {
  const preview = $('botDlgPreview');
  if (preview) preview.innerHTML = mascotSvg(ui.botDlg.mascot, ui.botDlg.color, 76);

  const shapeChoices = MASCOTS.filter((m) => m !== 'egg' || m === ui.botDlg.mascot);
  const mascotRow = $('botDlgMascotRow');
  if (mascotRow) {
    mascotRow.innerHTML = shapeChoices
      .map(
        (m) =>
          `<button type="button" class="gb-mascot-choice ${m === ui.botDlg.mascot ? 'active' : ''}" data-dlg-mascot="${m}" title="${MASCOT_LABELS[m] || m}" aria-label="${MASCOT_LABELS[m] || m}" aria-pressed="${m === ui.botDlg.mascot}">${mascotSvg(m, ui.botDlg.color, 30)}</button>`
      )
      .join('');
  }

  const colorRow = $('botDlgColorRow');
  if (colorRow) {
    colorRow.innerHTML = COLORS.map(
      (c) =>
        `<button type="button" class="gb-swatch ${c === ui.botDlg.color ? 'active' : ''}" style="background:${c}" data-dlg-color="${c}" aria-label="${esc(COLOR_NAMES[c] || c)} color" aria-pressed="${c === ui.botDlg.color}"></button>`
    ).join('');
  }
}

function openCreateBotDlg({ sectionId = '' } = {}) {
  const next = snapshot?.nextIdentity || {};
  const n = getBots().length;
  const defaultMascot =
    MASCOTS.includes(next.mascot) && next.mascot !== 'egg' ? next.mascot : MASCOTS[n % 10] || 'gemini';
  ui.botDlg = {
    id: null,
    mascot: defaultMascot,
    color: next.color || COLORS[n % COLORS.length],
    sectionId: sectionId || ''
  };
  $('dlgBotTitle').textContent = 'Create New Bot';
  $('botDlgSubmit').textContent = 'Create';
  $('botDlgName').value = '';
  $('botDlgLabel').value = '';
  if ($('botDlgInstructions')) $('botDlgInstructions').value = '';
  renderBotDlgPickers();
  openDlg('dlgBot');
  $('botDlgName')?.focus();
}

function openEditBotDlg(botId, { focusDetails = false } = {}) {
  const bot = getBot(botId);
  if (!bot) return;
  ui.botDlg = {
    id: bot.id,
    mascot: MASCOTS.includes(bot.mascot) ? bot.mascot : 'gemini',
    color: bot.color || COLORS[0],
    sectionId: bot.sectionId || ''
  };
  $('dlgBotTitle').textContent = `Edit ${bot.name}`;
  $('botDlgSubmit').textContent = 'Save';
  $('botDlgName').value = bot.name || '';
  $('botDlgLabel').value = bot.label || '';
  if ($('botDlgInstructions')) $('botDlgInstructions').value = bot.instructions || '';
  renderBotDlgPickers();
  openDlg('dlgBot');
  if (focusDetails && $('botDlgInstructions')) {
    $('botDlgInstructions').focus();
  } else {
    $('botDlgName')?.focus();
    $('botDlgName')?.select();
  }
}

// ---------------------------------------------------------------------------
// Bot Templates Dialog
// ---------------------------------------------------------------------------

function openTemplatesDlg({ sectionId = '' } = {}) {
  ui.tplSectionId = sectionId || '';
  renderTemplatesDlg();
  openDlg('dlgTemplates');
}

function renderTemplatesDlg() {
  const body = $('dlgTemplatesBody');
  if (!body) return;
  const templates = snapshot?.templates || [];
  if (!templates.length) {
    body.innerHTML = `<p class="gb-muted-copy">No Bot templates available yet.</p>`;
    return;
  }
  body.innerHTML = `
    <p class="gb-muted-copy" style="margin-top:-4px">Start from a ready Bot template, then customize it anytime in chat.</p>
    <div class="gb-gallery-grid">
      ${templates
        .map((tpl) => {
          const rtCount = (tpl.starterRoutines || []).length;
          return `
            <div class="gb-tpl-card">
              <div>
                <div class="gb-tpl-top">
                  ${mascotSvg(tpl.mascot || 'gemini', tpl.color || '#3B82F6', 38)}
                  <div style="min-width:0">
                    <div class="gb-tpl-title">${esc(tpl.name)}</div>
                    <div class="gb-tpl-role">${esc(tpl.label)}</div>
                  </div>
                </div>
                <div class="gb-tpl-desc">${esc(tpl.summary)}</div>
              </div>
              <div class="gb-tpl-foot">
                <span class="gb-tpl-tag">${rtCount ? 'Optional schedule' : esc(tpl.category || 'ready')}</span>
                <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-install-tpl="${esc(tpl.id)}">Add</button>
              </div>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Section Dialog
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
      `<option value="">No lead</option>` +
      candidates
        .map((b) => `<option value="${esc(b.id)}">${esc(b.name)}${b.label ? ` (${esc(b.label)})` : ''}</option>`)
        .join('');
    leadSel.value = existing?.leadBotId || '';
    if ($('sectionLeadRow')) $('sectionLeadRow').hidden = candidates.length === 0;
  }
  openDlg('dlgSection');
  $('sectionNameInput').focus();
  if (existing) $('sectionNameInput').select();
}

// ---------------------------------------------------------------------------
// Share / Import Team Playbook Dialog (.md)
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
  const payload = scope.startsWith('sec:')
    ? { sectionId: scope.slice(4) }
    : scope.startsWith('bot:')
      ? { botIds: [scope.slice(4)] }
      : {};
  try {
    const res = await api('/api/packages/export', payload);
    ui.pkgDlg.markdown = res.markdown || '';
    ui.pkgDlg.title = (res.title || 'gravitybot-team').toLowerCase().replace(/[^a-z0-9]+/g, '-');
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
      <div class="gb-seg" role="tablist" aria-label="Share or import">
        <button type="button" class="${mode === 'export' ? 'active' : ''}" data-pkg-mode="export" ${bots.length === 0 ? 'disabled' : ''}>Share</button>
        <button type="button" class="${mode === 'import' ? 'active' : ''}" data-pkg-mode="import">Import</button>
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
            ${bots.map((b) => `<option value="bot:${esc(b.id)}" ${scope === `bot:${b.id}` ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
          </select>
        </div>
        <p class="gb-muted-copy">Your chats, private memories, and keys are never included.</p>
        <label for="pkgExportOutput" class="visually-hidden">Exported playbook</label>
        <textarea id="pkgExportOutput" class="gb-textarea gb-mono" rows="7" readonly>${esc(markdown)}</textarea>
        <footer class="gb-dlg-foot">
          <button type="button" class="gb-btn" data-pkg-copy="1">${iconSvg('copy', 13)}<span>Copy</span></button>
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
        <span class="gb-muted-copy">Paste a shared team playbook or choose a file.</span>
        <button type="button" class="gb-btn gb-btn-sm" id="btnPickPkgFile">${iconSvg('upload', 13)}<span>Choose file</span></button>
        <input type="file" id="pkgFileInput" accept=".md,.markdown,.txt,.json" hidden />
      </div>
      <label for="pkgImportInput" class="visually-hidden">Playbook to import</label>
      <textarea id="pkgImportInput" class="gb-textarea gb-mono" rows="7" placeholder="# Team Playbook…">${esc(importText || '')}</textarea>
      ${
        preview
          ? `<div class="gb-pkg-preview">
              <strong>${esc(preview.title)}</strong> — ${preview.botCount} Bot${preview.botCount === 1 ? '' : 's'}${preview.groupCount ? `, ${preview.groupCount} group` : ''}${preview.routineCount ? `, ${preview.routineCount} schedule (paused)` : ''}
            </div>`
          : ''
      }
      <footer class="gb-dlg-foot">
        <button type="button" class="gb-btn" id="btnPreviewPkg">Preview</button>
        <button type="button" class="gb-btn gb-btn-primary" id="btnConfirmPkgImport">Import</button>
      </footer>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Topic, Group, Schedule & Schedules Hub
// ---------------------------------------------------------------------------

function openSubthreadDlg({ botId, subthreadId = null } = {}) {
  const existing = subthreadId ? resolveThreadById(subthreadId) : null;
  const ownerId = botId || existing?.bot?.id || getSelected()?.bot?.id || getSelected()?.item?.id;
  if (!ownerId) return;
  ui.subthreadDlg = { botId: ownerId, subthreadId: existing?.type === 'subthread' ? existing.item.id : null };
  $('dlgSubthreadTitle').textContent = ui.subthreadDlg.subthreadId ? 'Rename topic' : 'New topic';
  $('subthreadSubmitBtn').textContent = ui.subthreadDlg.subthreadId ? 'Save' : 'Start topic';
  $('subthreadTitleInput').value = ui.subthreadDlg.subthreadId ? existing.item.title : '';
  openDlg('dlgSubthread');
  $('subthreadTitleInput').focus();
  if (ui.subthreadDlg.subthreadId) $('subthreadTitleInput').select();
}

function openNewGroupDlg() {
  if (getBots().length < 2) {
    showToast('Create at least 2 Bots first.');
    return;
  }
  ui.ngSelected = new Set(
    getBots()
      .slice(0, 2)
      .map((b) => b.id)
  );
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
  const fallbackBotId =
    botId || existing?.botId || getSelected()?.bot?.id || getSelected()?.item?.id || getBots()[0]?.id || '';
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
    $('dlgRoutineTitle').textContent = ed.id ? 'Edit schedule' : 'New schedule';
    const simplePresets = [
      ['weekdays', 'Weekdays 9 AM'],
      ['daily', 'Every day 9 AM'],
      ['interval', 'Every hour…'],
      ['once', 'Once later']
    ];
    const hasAdvTrigger = ed.preset === 'webhook' || ed.preset === 'cron';
    const hasAdvOptions = hasAdvTrigger || ed.accessMode === 'read_only' || ed.quietWhenIdle || Boolean(ed.doneWhen);

    $('dlgRoutineBody').innerHTML = `
      <form id="formRoutineBuilder" class="gb-stack">
        <div class="gb-field-row">
          <label for="rtBotSelect" class="gb-field-label">Bot</label>
          <select id="rtBotSelect" class="gb-select">
            ${bots.map((b) => `<option value="${esc(b.id)}" ${b.id === ed.botId ? 'selected' : ''}>${esc(b.name)}${b.label ? ` · ${esc(b.label)}` : ''}</option>`).join('')}
          </select>
        </div>

        <div class="gb-field-row">
          <label for="rtNameInput" class="gb-field-label">Title</label>
          <input type="text" id="rtNameInput" class="gb-input" placeholder="e.g. Weekday morning briefing" value="${esc(ed.name)}" maxlength="60" required />
        </div>

        <div class="gb-field-row">
          <label for="rtPromptInput" class="gb-field-label">What should it do?</label>
          <textarea id="rtPromptInput" class="gb-textarea" rows="3" placeholder="Describe what to check, summarize, or prepare…" required>${esc(ed.prompt)}</textarea>
        </div>

        <div class="gb-field-row">
          <span class="gb-field-label">When</span>
          <div class="gb-preset-chips" role="group" aria-label="Schedule timing">
            ${simplePresets
              .map(
                ([k, label]) =>
                  `<button type="button" class="gb-chip-btn ${ed.preset === k ? 'active' : ''}" data-rt-preset="${k}" aria-pressed="${ed.preset === k}">${esc(label)}</button>`
              )
              .join('')}
          </div>
          ${
            ed.preset === 'interval'
              ? `<div style="margin-top:6px">
                  <label for="rtIntervalSelect" class="visually-hidden">Repeat interval</label>
                  <select id="rtIntervalSelect" class="gb-select">
                    ${[
                      [15, 'Every 15 minutes'],
                      [30, 'Every 30 minutes'],
                      [60, 'Every hour'],
                      [120, 'Every 2 hours'],
                      [240, 'Every 4 hours'],
                      [720, 'Twice a day'],
                      [1440, 'Once a day']
                    ]
                      .map(
                        ([v, lbl]) =>
                          `<option value="${v}" ${Number(ed.intervalMinutes) === v ? 'selected' : ''}>${lbl}</option>`
                      )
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
                        [1440, 'Tomorrow']
                      ]
                        .map(
                          ([v, lbl]) =>
                            `<option value="${v}" ${Number(ed.delayMinutes) === v ? 'selected' : ''}>${lbl}</option>`
                        )
                        .join('')}
                    </select>
                  </div>`
                : ''
          }
        </div>

        <details class="gb-details" ${hasAdvOptions ? 'open' : ''}>
          <summary>More options (quiet mode, custom timing, webhook)</summary>
          <div class="gb-stack" style="margin-top:10px">
            <div class="gb-field-row">
              <span class="gb-field-label">Advanced triggers</span>
              <div class="gb-preset-chips">
                <button type="button" class="gb-chip-btn ${ed.preset === 'cron' ? 'active' : ''}" data-rt-preset="cron">Custom cron</button>
                <button type="button" class="gb-chip-btn ${ed.preset === 'webhook' ? 'active' : ''}" data-rt-preset="webhook">External webhook</button>
              </div>
              ${
                ed.preset === 'cron'
                  ? `<input type="text" id="rtCronInput" class="gb-input gb-mono" style="margin-top:6px" value="${esc(ed.cronExpression)}" placeholder="0 9 * * 1-5" aria-label="Cron expression" />`
                  : ''
              }
            </div>

            <div class="gb-setting-row" style="padding:4px 0">
              <div>
                <label for="rtQuietChk" class="gb-setting-label">Stay quiet if nothing new</label>
                <div class="gb-setting-sub">Only message you when there's an actual update</div>
              </div>
              <label class="gb-switch">
                <input type="checkbox" id="rtQuietChk" ${ed.quietWhenIdle ? 'checked' : ''} />
                <span class="gb-switch-track"></span>
              </label>
            </div>

            <div class="gb-field-row">
              <span class="gb-field-label">Permissions</span>
              <div class="gb-seg">
                <button type="button" class="${ed.accessMode !== 'read_only' ? 'active' : ''}" data-rt-access="standard">Standard</button>
                <button type="button" class="${ed.accessMode === 'read_only' ? 'active' : ''}" data-rt-access="read_only">Read-only</button>
              </div>
            </div>

            <div class="gb-field-row">
              <label for="rtDoneWhenInput" class="gb-field-label">Stop automatically when (optional)</label>
              <input type="text" id="rtDoneWhenInput" class="gb-input" placeholder="e.g. Until the launch finishes" value="${esc(ed.doneWhen || '')}" maxlength="180" />
            </div>
          </div>
        </details>

        <footer class="gb-dlg-foot">
          <button type="button" class="gb-btn gb-btn-ghost" data-close-dlg="dlgRoutine">Cancel</button>
          <button type="submit" class="gb-btn gb-btn-primary">${ed.id ? 'Save' : 'Create schedule'}</button>
        </footer>
      </form>
    `;
    return;
  }

  const r = (snapshot?.routines || []).find((x) => x.id === ui.activeRoutineId);
  if (!r) {
    closeDlg('dlgRoutine');
    return;
  }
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
                <div>${esc(r.needsInputQuestion || 'This schedule asked a quick question.')}</div>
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
          ${r.nextRunAt ? `<div class="gb-setting-sub">Next: ${esc(new Date(r.nextRunAt).toLocaleString())}</div>` : ''}
        </div>
        <label class="gb-switch"><input type="checkbox" ${r.enabled ? 'checked' : ''} data-rt-toggle="${esc(r.id)}" data-on="${r.enabled ? '1' : '0'}" /><span class="gb-switch-track"></span></label>
      </div>
      <div style="font-size:13.5px;padding:11px 13px;border-radius:12px;background:var(--bg-card);border:1px solid var(--border-subtle);color:var(--text-1)">${esc(r.prompt)}</div>
      ${
        r.triggerType === 'webhook'
          ? `<div class="gb-stack" style="gap:6px">
              <div class="gb-copy-box" data-copy-val="${esc(webhookUrl)}"><span class="gb-copy-val gb-mono">${esc(webhookUrl)}</span><span>Copy URL</span></div>
              <div style="display:flex;gap:6px;align-items:center">
                <div class="gb-copy-box" style="flex:1" data-copy-val="${esc(r.webhookKey)}"><span class="gb-copy-val gb-mono">Bearer ${esc(r.webhookKey)}</span><span>Copy key</span></div>
                <button type="button" class="gb-btn gb-btn-sm" data-rt-rotate="${esc(r.id)}" title="Generate new key">${iconSvg('refresh', 12)}<span>Rotate</span></button>
              </div>
            </div>`
          : ''
      }
      ${
        r.history?.length
          ? `<div>
              <span class="gb-sec-title" style="margin-bottom:6px">Recent runs</span>
              <div class="gb-list-stack">${r.history
                .slice(0, 5)
                .map(
                  (h) =>
                    `<div class="gb-item-row"><span class="gb-run-pill ${h.status === 'succeeded_quiet' ? 'succeeded' : h.status}">${esc(h.status === 'succeeded_quiet' ? 'quiet' : h.status)}</span><span class="gb-item-sub" style="flex:1">${esc(h.summary || h.error || relTime(h.timestamp))}</span></div>`
                )
                .join('')}</div>
            </div>`
          : ''
      }
      <footer class="gb-dlg-foot" style="justify-content:space-between">
        <button type="button" class="gb-btn-danger-link" data-rt-del="${esc(r.id)}">Delete</button>
        <div style="display:flex;gap:6px">
          <button type="button" class="gb-btn gb-btn-sm" data-rt-edit="${esc(r.id)}">Edit</button>
          <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-rt-test="${esc(r.id)}">Run now</button>
        </div>
      </footer>
    </div>
  `;
}

async function openRoutinesHubDlg({ tab = 'list' } = {}) {
  ui.routinesHubTab = tab;
  renderRoutinesHubDlg();
  openDlg('dlgRoutinesHub');
  if (tab === 'timeline') await refreshRoutinesTimeline();
}

async function refreshRoutinesTimeline() {
  try {
    ui.routinesTimeline = await api('/api/routines/timeline?days=7');
    if ($('dlgRoutinesHub')?.open && ui.routinesHubTab === 'timeline') renderRoutinesHubDlg();
  } catch (err) {
    showToast(err.message);
  }
}

function renderRoutinesHubDlg() {
  const body = $('dlgRoutinesHubBody');
  if (!body) return;
  const tab = ui.routinesHubTab || 'list';
  const routines = [...(snapshot?.routines || [])];
  const rank = (r) => (r.health === 'needs_input' ? 0 : r.health === 'auto_paused' ? 1 : r.enabled ? 2 : 3);
  routines.sort((a, b) => rank(a) - rank(b));

  const headerBar = `
    <div class="gb-bot-mode-bar">
      <div class="gb-seg" role="tablist" aria-label="Schedules view">
        <button type="button" class="${tab === 'list' ? 'active' : ''}" data-hub-tab="list">All (${routines.length})</button>
        <button type="button" class="${tab === 'timeline' ? 'active' : ''}" data-hub-tab="timeline">Next 7 days</button>
      </div>
      <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-open-rt-editor="1">+ New schedule</button>
    </div>
  `;

  if (tab === 'timeline') {
    const tl = ui.routinesTimeline;
    const days = tl?.days || [];
    body.innerHTML = `
      ${headerBar}
      ${
        !tl
          ? `<p class="gb-muted-copy">Loading 7-day schedule…</p>`
          : days.length === 0
            ? `<p class="gb-muted-copy">Nothing scheduled over the next 7 days.</p>`
            : `<div class="gb-stack" style="gap:12px">
                ${days
                  .map(
                    (d) => `<div>
                      <span class="gb-sec-title" style="margin-bottom:6px">${esc(d.date)}</span>
                      <div class="gb-list-stack">
                        ${d.items
                          .slice(0, 10)
                          .map((it) => {
                            const tStr = new Date(it.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
                            return `<div class="gb-item-row click" data-open-rt="${esc(it.routineId)}">
                              <span class="gb-mono gb-item-sub" style="min-width:66px">${esc(tStr)}</span>
                              ${mascotSvg(it.botMascot || 'gemini', it.botColor || '#3B82F6', 22)}
                              <div style="flex:1;min-width:0">
                                <div class="gb-item-title">${esc(it.routineName)}</div>
                                <div class="gb-item-sub">${esc(it.botName)}</div>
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
        ? `<p class="gb-muted-copy">No schedules yet. Tap <strong>+ New schedule</strong> or ask any Bot in chat to check in regularly.</p>`
        : `<div class="gb-list-stack">
            ${routines
              .map((r) => {
                const bot = getBot(r.botId);
                return `<div class="gb-item-row click" data-open-rt="${esc(r.id)}">
                  ${mascotSvg(bot?.mascot || 'gemini', bot?.color || '#3B82F6', 28)}
                  <div style="flex:1;min-width:0">
                    <div class="gb-row-top">
                      <span class="gb-item-title">${esc(r.name)}</span>
                      ${
                        r.health === 'needs_input'
                          ? `<span class="gb-run-pill running">Needs input</span>`
                          : r.health === 'auto_paused'
                            ? `<span class="gb-run-pill failed">Paused</span>`
                            : ''
                      }
                    </div>
                    <div class="gb-item-sub">${esc(bot?.name || 'Bot')} · ${esc(r.scheduleText)}</div>
                  </div>
                  <label class="gb-switch" data-stop="1"><input type="checkbox" aria-label="Enable ${esc(r.name)}" ${r.enabled ? 'checked' : ''} data-rt-toggle="${esc(r.id)}" data-on="${r.enabled ? '1' : '0'}" /><span class="gb-switch-track"></span></label>
                </div>`;
              })
              .join('')}
          </div>`
    }
  `;
}

// ---------------------------------------------------------------------------
// Clean 2-Column Settings Dialog (General · Safety · Knowledge · Advanced)
// ---------------------------------------------------------------------------

const SETTINGS_NAV_ITEMS = [
  { id: 'general', label: 'General', icon: 'gear' },
  { id: 'safety', label: 'Safety', icon: 'shield' },
  { id: 'knowledge', label: 'Knowledge', icon: 'sparkles' },
  { id: 'advanced', label: 'Advanced', icon: 'layers' }
];

function settingsNavIcon(name) {
  if (name === 'gear') {
    return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>`;
  }
  return iconSvg(name, 15);
}

function openSettingsDlg({ tab = null, expandRules = false } = {}) {
  if (tab) ui.settingsTab = tab;
  else if (expandRules) ui.settingsTab = 'safety';
  else if (!ui.settingsTab) ui.settingsTab = 'general';
  renderSettingsDlg();
  openDlg('dlgSettings');
}

function formatRuntimeUptime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const remS = s % 60;
  if (m < 60) return remS ? `${m}m ${remS}s` : `${m}m`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return remM ? `${h}h ${remM}m` : `${h}h`;
}

function renderRuntimeSettingsSection(rt) {
  if (!rt) return '';
  const cliPath = rt.agyPath || rt.agyBinary || '';
  const workers = rt.cliWorkers || {};
  const activeWorkers = Number(workers.activeWorkers) || 0;
  const busyWorkers = Number(workers.busyWorkers) || 0;
  const idleWorkers = Number(workers.idleWorkers) || 0;
  const maxWorkers = Number(workers.maxWorkers) || 0;
  const authSignedOut =
    rt.agyAuthState === 'signed_out' ||
    /not signed in|authentication required|please log in/i.test(String(rt.agyError || ''));
  const isOffline = ui.liveStatus === 'offline';
  const isReconnecting = ui.liveStatus === 'reconnecting';
  const isReady =
    !isOffline &&
    (rt.mode === 'sidecar'
      ? snapshot?.runtime?.hostAppAvailable !== false
      : rt.mode === 'cli'
        ? !authSignedOut
        : rt.mode === 'dry_run');

  const modeLabel =
    rt.mode === 'sidecar'
      ? 'Antigravity App (Sidecar)'
      : rt.mode === 'cli'
        ? `Server Mode (Antigravity CLI${rt.agyVersion ? ` ${rt.agyVersion}` : ''})`
        : rt.mode === 'dry_run'
          ? 'Dry Run (Simulated)'
          : 'Unavailable';

  const statusPill = isOffline
    ? { cls: 'failed', label: 'Offline' }
    : isReconnecting
      ? { cls: 'attention', label: 'Reconnecting' }
      : rt.mode === 'sidecar'
        ? { cls: 'succeeded', label: 'Connected' }
        : rt.mode === 'cli'
          ? authSignedOut
            ? { cls: 'attention', label: 'Sign-in needed' }
            : !rt.pluginInstalled
              ? { cls: 'attention', label: 'Plugin missing' }
              : { cls: 'succeeded', label: 'Ready' }
          : rt.mode === 'dry_run'
            ? { cls: 'running', label: 'Simulated' }
            : { cls: 'failed', label: 'Action needed' };

  const liveLabel =
    ui.liveStatus === 'connected'
      ? 'Connected (SSE)'
      : ui.liveStatus === 'reconnecting'
        ? 'Reconnecting…'
        : ui.liveStatus === 'offline'
          ? 'Offline'
          : 'Connecting…';

  const authLabel =
    rt.agyAuthState === 'signed_in' ? 'Signed in' : rt.agyAuthState === 'signed_out' ? 'Not signed in' : '';

  const workerSummary =
    rt.mode === 'cli'
      ? `${activeWorkers} active${activeWorkers > 0 ? ` (${busyWorkers} busy, ${idleWorkers} idle)` : ''}${maxWorkers ? ` · max ${maxWorkers}` : ''}`
      : '';

  const needsAttention = !isReady || (rt.mode === 'cli' && !rt.pluginInstalled);
  const backendSteps = Array.isArray(rt.recoverySteps) ? rt.recoverySteps : [];
  const recoverySteps = needsAttention
    ? backendSteps.length
      ? backendSteps.map((s) => ({
          title: s.title || 'Action needed',
          desc: s.detail || s.desc || '',
          cmd: s.command || s.cmd || ''
        }))
      : []
    : [];
  if (needsAttention && !recoverySteps.length) {
    if (rt.mode === 'unavailable' && !rt.agyAvailable) {
      recoverySteps.push({
        title: 'Install or locate Antigravity CLI',
        desc: rt.agyError || "Studio could not find 'agy' on PATH and is not running inside Antigravity App.",
        cmd: 'gravitybot doctor'
      });
    } else if (authSignedOut) {
      recoverySteps.push({
        title: 'Sign in to Antigravity CLI',
        desc: "Run 'agy login' in your terminal, or set GEMINI_API_KEY before starting the server.",
        cmd: 'agy login'
      });
    }
    if (rt.mode === 'cli' && !rt.pluginInstalled) {
      recoverySteps.push({
        title: 'Install GravityBot plugin into Antigravity',
        desc: 'Lets Antigravity CLI workers load GravityBot MCP tools and Auto-Review safety hooks.',
        cmd: 'gravitybot install'
      });
    }
  }
  const hints = needsAttention && Array.isArray(rt.hints) ? rt.hints.filter(Boolean) : [];

  return `
    <div class="gb-panel-section" id="settingsRuntimeSection">
      <div class="gb-panel-section-head">
        <span class="gb-sec-title">Runtime</span>
        <button type="button" class="gb-btn gb-btn-ghost gb-btn-xs ${ui.runtimeRefreshing ? 'is-spinning' : ''}" id="btnRefreshRuntime" ${ui.runtimeRefreshing ? 'disabled' : ''}>
          ${iconSvg('refresh', 11)}
          <span>${ui.runtimeRefreshing ? 'Checking…' : 'Re-check'}</span>
        </button>
      </div>
      <div class="gb-nav-group">
        <div class="gb-nav-row">
          <div class="gb-nav-row-meta">
            <span class="gb-nav-row-title">${esc(modeLabel)}</span>
            <span class="gb-nav-row-sub">${esc(
              rt.mode === 'cli'
                ? 'Standalone server using agy CLI workers'
                : rt.mode === 'sidecar'
                  ? 'Running inside Antigravity Desktop App'
                  : rt.mode === 'dry_run'
                    ? 'Dry-run test runtime'
                    : rt.agyError || 'No active execution backend'
            )}</span>
          </div>
          <span class="gb-run-pill ${esc(statusPill.cls)}">${esc(statusPill.label)}</span>
        </div>
        ${
          rt.mode === 'cli' || !rt.agyAvailable
            ? `<div class="gb-nav-row">
                <span class="gb-nav-row-title">Antigravity CLI</span>
                <span class="gb-nav-val gb-mono" title="${esc(cliPath || rt.agyError || '')}">${esc(
                  rt.agyAvailable ? `${rt.agyVersion || 'available'}${cliPath ? ` · ${cliPath}` : ''}` : 'Not found'
                )}</span>
              </div>`
            : ''
        }
        ${
          rt.mode === 'cli' && authLabel
            ? `<div class="gb-nav-row">
                <span class="gb-nav-row-title">CLI sign-in</span>
                <span class="gb-nav-val" title="${esc(rt.agyAuthDetail || '')}">${esc(
                  rt.agyAuthDetail ? `${authLabel} · ${rt.agyAuthDetail}` : authLabel
                )}</span>
              </div>`
            : ''
        }
        ${
          rt.mode === 'cli'
            ? `<div class="gb-nav-row">
                <span class="gb-nav-row-title">CLI workers</span>
                <span class="gb-nav-val">${esc(workerSummary)}</span>
              </div>`
            : ''
        }
        <div class="gb-nav-row">
          <span class="gb-nav-row-title">GravityBot plugin</span>
          <span class="gb-nav-val">${rt.pluginInstalled ? 'Installed' : 'Not installed'}</span>
        </div>
        <div class="gb-nav-row">
          <span class="gb-nav-row-title">Live sync</span>
          <span class="gb-nav-val">${esc(liveLabel)}</span>
        </div>
        ${
          typeof rt.uptimeSeconds === 'number'
            ? `<div class="gb-nav-row">
                <span class="gb-nav-row-title">Server uptime</span>
                <span class="gb-nav-val gb-mono">${esc(formatRuntimeUptime(rt.uptimeSeconds))}</span>
              </div>`
            : ''
        }
      </div>
      ${
        recoverySteps.length || hints.length
          ? `<div class="gb-runtime-recovery is-warn">
              ${recoverySteps
                .map(
                  (step) => `<div class="gb-runtime-step">
                    <div class="gb-runtime-step-title">${esc(step.title)}</div>
                    ${step.desc ? `<div class="gb-runtime-step-desc">${esc(step.desc)}</div>` : ''}
                    ${
                      step.cmd
                        ? `<div class="gb-runtime-cmd-row">
                            <code class="gb-mono">${esc(step.cmd)}</code>
                            <button type="button" class="gb-btn gb-btn-ghost gb-btn-xs" data-copy-cmd="${esc(step.cmd)}">${iconSvg('copy', 11)}<span>Copy</span></button>
                          </div>`
                        : ''
                    }
                  </div>`
                )
                .join('')}
              ${
                !recoverySteps.length && hints.length
                  ? hints.map((h) => `<div class="gb-runtime-step-desc">${esc(h)}</div>`).join('')
                  : ''
              }
            </div>`
          : ''
      }
    </div>
  `;
}

function renderSettingsDlg() {
  const s = snapshot?.settings || {};
  const rules = s.customRules || [];
  const shared = snapshot?.sharedMemory || [];
  const audit = snapshot?.auditLog || [];
  const resolvedTz = snapshot?.timezoneResolved || 'UTC';
  const curTz = s.timezone || 'auto';
  const curAppearance = s.appearance || 'system';
  const tab = SETTINGS_NAV_ITEMS.some((it) => it.id === ui.settingsTab) ? ui.settingsTab : 'general';
  const tzChoices = Array.from(
    new Set([
      'auto',
      resolvedTz,
      'UTC',
      'America/Los_Angeles',
      'America/New_York',
      'Europe/London',
      'Europe/Dublin',
      'Europe/Berlin',
      'Asia/Tokyo',
      'Asia/Singapore'
    ])
  );

  const nav = $('settingsNav');
  if (nav) {
    nav.innerHTML = SETTINGS_NAV_ITEMS.map(
      (it) =>
        `<button type="button" class="gb-settings-nav-btn ${tab === it.id ? 'active' : ''}" data-settings-tab="${it.id}" aria-current="${tab === it.id ? 'page' : 'false'}">${settingsNavIcon(it.icon)}<span>${esc(it.label)}</span></button>`
    ).join('');
  }

  const activeItem = SETTINGS_NAV_ITEMS.find((it) => it.id === tab) || SETTINGS_NAV_ITEMS[0];
  if ($('dlgSettingsTitle')) $('dlgSettingsTitle').textContent = activeItem.label;

  let bodyHtml;

  if (tab === 'general') {
    bodyHtml = `
      <div class="gb-panel-section">
        <span class="gb-sec-title">Appearance</span>
        <div class="gb-nav-group">
          <div class="gb-nav-row">
            <label for="selAppearance">Theme</label>
            <select id="selAppearance" class="gb-nav-select">
              <option value="system" ${curAppearance === 'system' ? 'selected' : ''}>Follow System</option>
              <option value="light" ${curAppearance === 'light' ? 'selected' : ''}>Light</option>
              <option value="dark" ${curAppearance === 'dark' ? 'selected' : ''}>Dark</option>
            </select>
          </div>
        </div>
      </div>

      <div class="gb-panel-section">
        <span class="gb-sec-title">Chat &amp; Schedules</span>
        <div class="gb-nav-group">
          <div class="gb-nav-row">
            <div class="gb-nav-row-meta">
              <label for="chkSendWithMeta" class="gb-nav-row-title">Send with ⌘↵</label>
              <span class="gb-nav-row-sub">Press ⌘↵ to send your message. Enter starts a new line.</span>
            </div>
            <label class="gb-switch">
              <input type="checkbox" id="chkSendWithMeta" ${ui.sendWithMeta ? 'checked' : ''} />
              <span class="gb-switch-track"></span>
            </label>
          </div>
          <div class="gb-nav-row">
            <div class="gb-nav-row-meta">
              <label for="selTimezone" class="gb-nav-row-title">Time zone</label>
              <span class="gb-nav-row-sub">Used for scheduled check-ins</span>
            </div>
            <select id="selTimezone" class="gb-nav-select">
              ${tzChoices
                .map(
                  (tz) =>
                    `<option value="${esc(tz)}" ${curTz === tz ? 'selected' : ''}>${tz === 'auto' ? `Auto (${esc(resolvedTz)})` : esc(tz)}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>
      </div>

      <div class="gb-panel-section">
        <span class="gb-sec-title">Shortcuts</span>
        <div class="gb-nav-group">
          <button type="button" class="gb-nav-row" id="btnOpenShortcuts">
            <span class="gb-nav-row-title">Keyboard shortcuts</span>
            <span class="gb-nav-val">⌘ /</span>
          </button>
        </div>
      </div>
      ${renderRuntimeSettingsSection(snapshot?.runtime)}
      ${
        window.__STUDIO_COOKIE_AUTH__
          ? `<div class="gb-panel-section">
              <span class="gb-sec-title">Session</span>
              <div class="gb-nav-group">
                <div class="gb-nav-row">
                  <div class="gb-nav-row-meta">
                    <span class="gb-nav-row-title">Browser session</span>
                    <span class="gb-nav-row-sub">Saved on this browser via persistent session cookie</span>
                  </div>
                  <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnStudioSignOut">Sign out</button>
                </div>
              </div>
            </div>`
          : ''
      }
    `;
  } else if (tab === 'safety') {
    bodyHtml = `
      <div class="gb-panel-section">
        <span class="gb-sec-title">Approvals</span>
        <div class="gb-nav-group">
          <div class="gb-nav-row">
            <div class="gb-nav-row-meta">
              <label for="chkAutoReview" class="gb-nav-row-title">Ask before risky actions</label>
              <span class="gb-nav-row-sub">Pause before deleting files, pushing code, or sending messages outside.</span>
            </div>
            <label class="gb-switch">
              <input type="checkbox" id="chkAutoReview" ${s.autoReview !== false ? 'checked' : ''} />
              <span class="gb-switch-track"></span>
            </label>
          </div>
        </div>
      </div>

      <div class="gb-panel-section">
        <span class="gb-sec-title">Custom safety rules (${rules.length})</span>
        ${
          rules.length
            ? `<div class="gb-list-stack">${rules
                .map((r) => {
                  const scopedBot = r.botId ? getBot(r.botId) : null;
                  return `<div class="gb-item-row">
                    <span class="gb-item-title">${esc(r.action === 'allow' ? 'Allow: ' : 'Ask: ')}${esc(r.description)}${scopedBot ? ` (${esc(scopedBot.name)})` : ''}</span>
                    <button type="button" class="gb-btn-danger-link" data-del-rule="${esc(r.id)}">Remove</button>
                  </div>`;
                })
                .join('')}</div>`
            : `<p class="gb-muted-copy">Or just tell any Bot "always ask before X".</p>`
        }
        <form id="formAddRule" style="display:flex;gap:6px;margin-top:4px">
          <label for="newRuleDesc" class="visually-hidden">Rule description</label>
          <input type="text" id="newRuleDesc" class="gb-input" placeholder="e.g. send email, deploy" required />
          <label for="newRuleAction" class="visually-hidden">Rule action</label>
          <select id="newRuleAction" class="gb-select" style="width:auto">
            <option value="ask">Ask</option>
            <option value="allow">Allow</option>
          </select>
          <button type="submit" class="gb-btn gb-btn-primary gb-btn-sm">Add</button>
        </form>
      </div>

      ${
        audit.length
          ? `<div class="gb-panel-section">
              <span class="gb-sec-title">Recent safety checks</span>
              <div class="gb-list-stack">${audit
                .slice(0, 6)
                .map((a) => {
                  const ab = a.botId ? getBot(a.botId) : null;
                  return `<div class="gb-item-row">
                    <span class="gb-run-pill ${String(a.decision).startsWith('approved') ? 'succeeded' : a.decision === 'deny' || a.decision === 'denied' ? 'failed' : 'running'}">${esc(a.decision)}</span>
                    <span class="gb-item-sub" style="flex:1">${esc(ab ? `${ab.name}: ` : '')}${esc(a.target || a.toolName)}</span>
                  </div>`;
                })
                .join('')}</div>
            </div>`
          : ''
      }
    `;
  } else if (tab === 'knowledge') {
    bodyHtml = `
      <div class="gb-panel-section">
        <span class="gb-sec-title">Shared across all Bots (${shared.length})</span>
        ${
          shared.length
            ? `<div class="gb-list-stack">${shared
                .map(
                  (sm) => `<div class="gb-item-row">
                    <span class="gb-item-sub" style="white-space:normal;color:var(--text-1);flex:1">${esc(sm.content)}</span>
                    <button type="button" class="gb-btn-danger-link" data-del-shared="${esc(sm.id)}">Remove</button>
                  </div>`
                )
                .join('')}</div>`
            : `<p class="gb-muted-copy">Facts saved here are remembered by every Bot.</p>`
        }
        <form id="formAddSharedMem" class="gb-select-row" style="margin-top:4px">
          <label for="newSharedMemInput" class="visually-hidden">Shared preference</label>
          <input type="text" id="newSharedMemInput" class="gb-input" placeholder="e.g. Keep summaries short and clear" required />
          <button type="submit" class="gb-btn gb-btn-sm">Add</button>
        </form>
      </div>

      <form id="formEveryBotRules" class="gb-panel-section">
        <label for="txtEveryBotRules" class="gb-sec-title">Standing guidelines for every Bot</label>
        <textarea id="txtEveryBotRules" class="gb-textarea" rows="3" placeholder="Optional guidelines every Bot should follow…">${esc(s.everyBotRules || '')}</textarea>
        <div style="display:flex;justify-content:flex-end">
          <button type="submit" class="gb-btn gb-btn-sm">Save guidelines</button>
        </div>
      </form>
    `;
  } else {
    const isAdv = s.interfaceMode === 'advanced';
    bodyHtml = `
      <div class="gb-panel-section">
        <span class="gb-sec-title">Interface</span>
        <div class="gb-nav-group">
          <div class="gb-nav-row">
            <div class="gb-nav-row-meta">
              <label for="chkAdvancedMode" class="gb-nav-row-title">Advanced mode</label>
              <span class="gb-nav-row-sub">Show model picker in composer, prompt size &amp; version history</span>
            </div>
            <label class="gb-switch">
              <input type="checkbox" id="chkAdvancedMode" ${isAdv ? 'checked' : ''} />
              <span class="gb-switch-track"></span>
            </label>
          </div>
        </div>
      </div>

      <div class="gb-panel-section">
        <span class="gb-sec-title">Team &amp; Automation</span>
        <div class="gb-nav-group">
          <button type="button" class="gb-nav-row" id="btnSettingsOpenRoutines">
            <div class="gb-nav-row-meta">
              <span class="gb-nav-row-title">Schedules</span>
              <span class="gb-nav-row-sub">View and manage recurring Bot check-ins</span>
            </div>
            <span class="gb-nav-val">${(snapshot?.routines || []).length}</span>
          </button>
          <button type="button" class="gb-nav-row" id="btnSettingsOpenPackage">
            <div class="gb-nav-row-meta">
              <span class="gb-nav-row-title">Share or import team (.md)</span>
              <span class="gb-nav-row-sub">Export your Bots as a Markdown playbook or import one</span>
            </div>
            <span class="gb-nav-val">Open</span>
          </button>
        </div>
      </div>
    `;
  }

  $('dlgSettingsBody').innerHTML = bodyHtml;
}

function openShortcutsDlg() {
  const rows = [
    ['⌘ K', 'Search'],
    ['⌘ F', 'Find in chat'],
    ['⌘ N', 'Create New Bot'],
    ['⌘ T', 'New topic'],
    ['⇧ ⌘ N', 'New group chat'],
    ['⌘ B', 'Toggle sidebar'],
    ['⌘ R', 'Schedules'],
    ['⌘ ⇧ I', 'Toggle Bot details'],
    ['⌘ ,', 'Settings'],
    ['⌘ [ / ]', 'Previous / next chat']
  ];
  $('dlgShortcutsBody').innerHTML = rows
    .map(([k, d]) => `<div class="gb-setting-row"><span>${esc(d)}</span><kbd>${esc(k)}</kbd></div>`)
    .join('');
  openDlg('dlgShortcuts');
}

// ---------------------------------------------------------------------------
// Antigravity Connectors Menu (next to Settings in sidebar footer)
// ---------------------------------------------------------------------------

function connectorBadgeLetter(c) {
  const name = String(c?.displayName || c?.name || 'C').trim();
  return name.slice(0, 1).toUpperCase();
}

function connectorKindLabel(c) {
  if (c?.account) return c.account;
  if (c?.kind === 'oauth_cli') {
    if (c.connected) return 'Connected · CLI';
    return isEmbeddedInAntigravityApp() ? 'Sign in via Antigravity' : 'Sign in via Antigravity App or agy';
  }
  if (c?.kind === 'mcp' || c?.kind === 'plugin_mcp') return c.connected ? 'Connected · MCP' : 'Disabled · MCP';
  return c?.connected ? 'Connected' : 'Disabled';
}

function renderConnectorsBadge() {
  const list = Array.isArray(snapshot?.connectors) ? snapshot.connectors : [];
  const connectedCount = list.filter((c) => c.connected).length;
  const dot = $('connectorsBadgeDot');
  const countEl = $('connectorsBadgeCount');
  const btn = $('btnOpenConnectors');
  if (dot) dot.hidden = connectedCount === 0;
  if (countEl) {
    countEl.textContent = String(connectedCount);
    countEl.hidden = connectedCount === 0;
  }
  if (btn) {
    btn.title = connectedCount > 0 ? `Connectors (${connectedCount} connected)` : 'Antigravity Connectors';
    btn.setAttribute('aria-label', connectedCount > 0 ? `Connectors, ${connectedCount} connected` : 'Connectors');
  }
}

function renderConnectorsMenu() {
  const menu = $('connectorsMenu');
  if (!menu) return;
  const list = Array.isArray(snapshot?.connectors) ? snapshot.connectors : [];
  const connected = list.filter((c) => c.connected);
  const needsAuth = list.filter((c) => !c.connected && c.status === 'needs_auth');
  const disabled = list.filter((c) => c.status === 'disabled');
  const standalone = !isEmbeddedInAntigravityApp();

  const renderRow = (c) => {
    const sub = connectorKindLabel(c);
    const statusCls = c.connected ? 'is-connected' : c.status === 'needs_auth' ? 'is-pending' : 'is-disabled';
    let rightHtml = '';
    if (c.connected) {
      rightHtml = `<span class="gb-conn-pill is-connected"><span class="gb-conn-status-dot"></span>Connected</span>`;
    } else if (c.status === 'needs_auth') {
      rightHtml = `<button type="button" class="gb-btn gb-btn-sm gb-conn-act-btn" data-plugin-auth="${esc(c.name)}">${standalone ? 'How to sign in' : 'Sign in'}</button>`;
    } else if (c.canToggle) {
      rightHtml = `<button type="button" class="gb-btn gb-btn-sm gb-conn-act-btn" data-conn-enable="${esc(c.name)}" data-conn-id="${esc(c.id)}" data-conn-kind="${esc(c.kind)}">Enable</button>`;
    }
    return `
      <div class="gb-conn-row ${statusCls}">
        <span class="gb-conn-icon" aria-hidden="true">${esc(connectorBadgeLetter(c))}</span>
        <div class="gb-conn-meta">
          <div class="gb-conn-name">${esc(c.displayName || c.name)}</div>
          <div class="gb-conn-sub">${esc(sub)}</div>
        </div>
        ${rightHtml}
      </div>
    `;
  };

  menu.innerHTML = `
    <div class="gb-conn-head">
      <div class="gb-conn-title-row">
        <span class="gb-conn-title">Connectors</span>
        ${connected.length ? `<span class="gb-pill-count">${connected.length}</span>` : ''}
      </div>
      <button type="button" class="gb-mini-btn ${ui.connectorsLoading ? 'is-spinning' : ''}" id="btnRefreshConnectors" title="Refresh connectors" aria-label="Refresh connectors">
        ${iconSvg('refresh', 12)}
      </button>
    </div>
    <div class="gb-conn-note">${
      standalone
        ? 'Antigravity connectors work for every Bot. In Server Mode, OAuth sign-in happens via Antigravity App or the agy CLI.'
        : 'Antigravity connectors work for every Bot, including Chat only.'
    }</div>
    ${
      standalone && ui.connectorAuthHint
        ? `<div class="gb-conn-auth-hint">
            <div class="gb-conn-auth-hint-title">Sign in for ${esc(ui.connectorAuthHint)}</div>
            <p class="gb-conn-auth-hint-copy">OAuth sign-in is managed outside the browser. Open <strong>Plugins Manager</strong> in Antigravity App or run <code>agy</code> in your terminal, then click Refresh.</p>
            <div class="gb-conn-auth-hint-actions">
              <button type="button" class="gb-btn gb-btn-ghost gb-btn-xs" data-copy-cmd="agy">${iconSvg('copy', 11)}<span>Copy agy</span></button>
              <button type="button" class="gb-btn gb-btn-ghost gb-btn-xs" id="btnDismissConnHint">Dismiss</button>
            </div>
          </div>`
        : ''
    }
    <div class="gb-conn-list">
      ${
        connected.length
          ? `<div class="gb-menu-heading">Connected</div>${connected.map(renderRow).join('')}`
          : `<div class="gb-conn-empty">${
              standalone
                ? 'No Antigravity connectors connected yet. Connect Gmail, Calendar, or MCP servers in Antigravity App (or via agy CLI), then refresh.'
                : 'No Antigravity connectors connected yet. Connect Gmail, Calendar, or MCP servers in Antigravity and they appear here automatically.'
            }</div>`
      }
      ${
        needsAuth.length
          ? `<div class="gb-menu-sep"></div><div class="gb-menu-heading">Installed · Needs sign-in</div>${needsAuth.map(renderRow).join('')}`
          : ''
      }
      ${
        disabled.length
          ? `<div class="gb-menu-sep"></div><div class="gb-menu-heading">Disabled</div>${disabled.map(renderRow).join('')}`
          : ''
      }
    </div>
  `;
}

async function refreshConnectors({ silent = false } = {}) {
  if (ui.connectorsLoading) return;
  ui.connectorsLoading = true;
  renderConnectorsMenu();
  try {
    const res = await api('/api/connectors/list');
    if (snapshot && Array.isArray(res?.connectors)) {
      snapshot.connectors = res.connectors;
    }
  } catch (err) {
    if (!silent) showToast(err.message || 'Could not refresh connectors');
  } finally {
    ui.connectorsLoading = false;
    renderConnectorsBadge();
    renderConnectorsMenu();
  }
}

function openConnectorsMenu() {
  const menu = $('connectorsMenu');
  if (!menu) return;
  renderConnectorsMenu();
  if (typeof menu.showPopover === 'function') {
    try {
      menu.showPopover();
    } catch {
      menu.classList.add('is-open');
    }
  } else {
    menu.classList.add('is-open');
  }
  positionPopoverFallback('btnOpenConnectors', 'connectorsMenu', { openUp: true });
  refreshConnectors({ silent: true });
}

// ---------------------------------------------------------------------------
// Quick Search Palette (⌘K)
// ---------------------------------------------------------------------------

function openPalette() {
  $('paletteInput').value = '';
  buildPalette('');
  openDlg('dlgPalette');
  $('paletteInput').focus();
}

function buildPalette(raw) {
  const q = String(raw || '')
    .trim()
    .toLowerCase();
  const items = [];
  for (const b of getBots()) {
    const sec = b.sectionId ? getSection(b.sectionId) : null;
    if (
      !q ||
      b.name.toLowerCase().includes(q) ||
      (b.label || '').toLowerCase().includes(q) ||
      (sec?.name || '').toLowerCase().includes(q)
    ) {
      const tag = [b.pinned ? 'Pinned' : '', sec?.name || '', b.label || ''].filter(Boolean).join(' · ') || 'Bot';
      items.push({ title: b.name, sub: tag, fn: () => selectThread(b.id) });
    }
    for (const st of b.subthreads || []) {
      if (q && st.title.toLowerCase().includes(q)) {
        items.push({ title: `${b.name} #${st.title}`, sub: 'Topic', fn: () => selectThread(st.id) });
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
        title: sk.title,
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
      items.push({ title: rt.name, sub: 'Schedule', fn: () => openRoutineDlg(rt.id) });
    }
  }
  if (!q) {
    items.push({ title: 'Create New Bot', sub: '⌘N', fn: () => openCreateBotDlg() });
    items.push({ title: 'Bot Templates', sub: 'Ready', fn: () => openTemplatesDlg() });
    items.push({ title: 'New section', sub: 'Organize', fn: () => openSectionDlg() });
    if (getBots().length >= 2) items.push({ title: 'New group chat', sub: '⇧⌘N', fn: () => openNewGroupDlg() });
    items.push({ title: 'Schedules', sub: '⌘R', fn: () => openRoutinesHubDlg() });
    items.push({ title: 'Share or import team (.md)', sub: 'Playbook', fn: () => openPackageDlg() });
    items.push({ title: 'Connectors', sub: 'Antigravity', fn: () => openConnectorsMenu() });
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
// Context Menus (Bot, Group, Topic, Section)
// ---------------------------------------------------------------------------

function showContextMenuAt(x, y, items) {
  const menu = $('contextMenu');
  if (!menu) return;
  if (typeof menu.hidePopover === 'function') {
    try {
      menu.hidePopover();
    } catch {
      /* not open */
    }
  }
  menu.classList.remove('is-open');
  menu.innerHTML = items
    .map((it, i) => {
      if (it.sep) return '<div class="gb-menu-sep"></div>';
      if (it.heading) return `<div class="gb-menu-heading">${esc(it.heading)}</div>`;
      return `<button type="button" class="gb-menu-item ${it.danger ? 'danger' : ''}" data-ctx-i="${i}"><span class="gb-menu-label">${it.icon ? iconSvg(it.icon, 13) : ''}<span>${esc(it.label)}</span></span></button>`;
    })
    .join('');
  menu._items = items;
  menu.style.left = '0px';
  menu.style.top = '0px';
  if (typeof menu.showPopover === 'function') {
    try {
      menu.showPopover();
    } catch {
      menu.classList.add('is-open');
    }
  } else {
    menu.classList.add('is-open');
  }
  const rect = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - rect.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - rect.height - 8))}px`;
}

function openSidebarCtxMenu(x, y) {
  const sections = getSections();
  const items = [
    { label: 'New section', icon: 'folder', fn: () => openSectionDlg() },
    { label: 'Create New Bot', icon: 'plus', fn: () => openCreateBotDlg() },
    { label: 'Bot Templates', icon: 'sparkles', fn: () => openTemplatesDlg() }
  ];
  if (getBots().length >= 2) {
    items.push({ label: 'New group chat', icon: 'layers', fn: () => openNewGroupDlg() });
  }
  if (sections.length) {
    items.push({ sep: true });
    items.push({ heading: 'Edit section' });
    for (const sec of sections) {
      items.push({
        label: sec.name,
        icon: 'edit',
        fn: () => openSectionDlg({ id: sec.id })
      });
    }
    items.push({ sep: true });
    items.push({ heading: 'Delete section' });
    for (const sec of sections) {
      items.push({
        label: sec.name,
        icon: 'trash',
        danger: true,
        fn: () =>
          confirmAction(`Delete "${sec.name}"?`, 'Your Bots inside this section are kept.', () =>
            api('/api/sections/delete', { sectionId: sec.id }).then(() => showToast('Section deleted'))
          )
      });
    }
  }
  showContextMenuAt(x, y, items);
}

function openSectionCtxMenu(x, y, secId) {
  const sections = getSections();
  const secIdx = sections.findIndex((s) => s.id === secId);
  const sec = sections[secIdx];
  if (!sec) return;
  const items = [
    { label: 'Create Bot here', icon: 'plus', fn: () => openCreateBotDlg({ sectionId: sec.id }) },
    { label: 'New section', icon: 'folder', fn: () => openSectionDlg() },
    { label: 'Edit section', icon: 'edit', fn: () => openSectionDlg({ id: sec.id }) }
  ];
  if (secIdx > 0) {
    items.push({
      label: 'Move up',
      icon: 'arrowUp',
      fn: () => {
        const ids = sections.map((s) => s.id);
        [ids[secIdx], ids[secIdx - 1]] = [ids[secIdx - 1], ids[secIdx]];
        return api('/api/sections/reorder', { orderedIds: ids });
      }
    });
  }
  if (secIdx < sections.length - 1) {
    items.push({
      label: 'Move down',
      icon: 'arrowDown',
      fn: () => {
        const ids = sections.map((s) => s.id);
        [ids[secIdx], ids[secIdx + 1]] = [ids[secIdx + 1], ids[secIdx]];
        return api('/api/sections/reorder', { orderedIds: ids });
      }
    });
  }
  items.push({ sep: true });
  items.push({
    label: 'Delete section',
    icon: 'trash',
    danger: true,
    fn: () =>
      confirmAction(`Delete "${sec.name}"?`, 'Your Bots inside this section are kept.', () =>
        api('/api/sections/delete', { sectionId: sec.id }).then(() => showToast('Section deleted'))
      )
  });
  showContextMenuAt(x, y, items);
}

function openCtxMenu(x, y, id, type) {
  const items = [];
  if (type === 'subthread') {
    const resolved = resolveThreadById(id);
    if (!resolved || resolved.type !== 'subthread') return;
    const st = resolved.item;
    items.push({
      label: 'Rename topic',
      icon: 'edit',
      fn: () => openSubthreadDlg({ botId: resolved.bot.id, subthreadId: st.id })
    });
    items.push({
      label: 'Clear messages',
      icon: 'refresh',
      fn: () => api('/api/messages/clear', { threadId: st.id }).then(() => showToast('Messages cleared'))
    });
    items.push({ sep: true });
    items.push({
      label: 'Delete topic',
      icon: 'trash',
      danger: true,
      fn: () =>
        confirmAction(`Delete "${st.title}"?`, 'Removes this topic. Your main chat and memories stay safe.', () =>
          api('/api/subthreads/delete', { subthreadId: st.id }).then(() => {
            if (ui.selectedId === st.id) selectThread(resolved.bot.id);
            showToast('Topic deleted');
          })
        )
    });
  } else if (type === 'bot') {
    const b = getBot(id);
    if (!b) return;
    const sections = getSections();
    if (
      b.status === 'working' ||
      (snapshot?.takeovers || []).some((tk) => tk.botId === b.id && tk.status === 'pending')
    ) {
      items.push({ label: 'Watch Computer', icon: 'monitor', fn: () => openComputerWindow(b.id) });
    }
    items.push({
      label: b.pinned ? 'Unpin' : 'Pin to top',
      icon: b.pinned ? 'pinFilled' : 'pin',
      fn: () => api('/api/bots/upsert', { id: b.id, pinned: !b.pinned })
    });
    items.push({ label: 'New topic…', icon: 'plus', fn: () => openSubthreadDlg({ botId: b.id }) });
    items.push({ label: 'Edit Bot', icon: 'edit', fn: () => openEditBotDlg(b.id) });
    items.push({
      label: 'Rename',
      icon: 'edit',
      fn: () => {
        ui.renamingId = b.id;
        renderSidebar(true);
      }
    });
    items.push({
      label: b.unreadCount > 0 ? 'Mark as read' : 'Mark as unread',
      icon: 'check',
      fn: () => api(b.unreadCount > 0 ? '/api/threads/mark-read' : '/api/threads/mark-unread', { threadId: b.id })
    });
    items.push({ sep: true });
    items.push({ heading: 'Move to section' });
    if (b.sectionId) {
      items.push({
        label: 'No section',
        icon: 'close',
        fn: () => api('/api/bots/upsert', { id: b.id, sectionId: null }).then(() => showToast('Removed from section'))
      });
    }
    for (const sec of sections) {
      items.push({
        label: sec.name,
        icon: b.sectionId === sec.id ? 'check' : 'folder',
        fn: () => api('/api/bots/upsert', { id: b.id, sectionId: sec.id }).then(() => showToast(`Moved to ${sec.name}`))
      });
    }
    items.push({
      label: 'New section…',
      icon: 'plus',
      fn: () =>
        openSectionDlg({
          onSaved: (sec) =>
            api('/api/bots/upsert', { id: b.id, sectionId: sec.id }).then(() => showToast(`Moved to ${sec.name}`))
        })
    });
    items.push({ sep: true });
    items.push({
      label: b.hidden ? 'Show in list' : 'Hide',
      icon: 'eyeOff',
      fn: () => api('/api/bots/upsert', { id: b.id, hidden: !b.hidden })
    });
    items.push({
      label: 'Delete',
      icon: 'trash',
      danger: true,
      fn: () =>
        confirmAction(`Delete ${b.name}?`, 'Erases its chat, memory, and schedules. This cannot be undone.', () =>
          api('/api/bots/delete', { botId: b.id })
        )
    });
  } else {
    const g = getGroup(id);
    if (!g) return;
    const sections = getSections();
    items.push({
      label: g.pinned ? 'Unpin' : 'Pin to top',
      icon: g.pinned ? 'pinFilled' : 'pin',
      fn: () => api('/api/groups/upsert', { id: g.id, pinned: !g.pinned })
    });
    items.push({
      label: 'Rename',
      icon: 'edit',
      fn: () => {
        ui.renamingId = g.id;
        renderSidebar(true);
      }
    });
    if (sections.length) {
      items.push({ sep: true });
      items.push({ heading: 'Move to section' });
      if (g.sectionId) {
        items.push({
          label: 'No section',
          icon: 'close',
          fn: () => api('/api/groups/upsert', { id: g.id, sectionId: null })
        });
      }
      for (const sec of sections) {
        items.push({
          label: sec.name,
          icon: g.sectionId === sec.id ? 'check' : 'folder',
          fn: () => api('/api/groups/upsert', { id: g.id, sectionId: sec.id })
        });
      }
    }
    items.push({ sep: true });
    items.push({
      label: 'Delete group',
      icon: 'trash',
      danger: true,
      fn: () =>
        confirmAction(`Delete "${g.name}"?`, 'Your Bots stay untouched.', () =>
          api('/api/groups/delete', { groupId: g.id })
        )
    });
  }
  showContextMenuAt(x, y, items);
}

// ---------------------------------------------------------------------------
// Interactive Bot Computer Window (Live Screen + Direct Click/Scroll/Key Control + Pop-Out)
// ---------------------------------------------------------------------------

let compWinStreamTimer = null;
let compWinFrameBusy = false;
const miniCompInFlight = new Set();

function syncMiniComputerViewports({ fresh = false } = {}) {
  if (document.hidden || $('dlgComputer')?.open) return;
  const activeIds = new Set();
  for (const bot of getBots()) {
    const hasTko = (snapshot?.takeovers || []).some((tk) => tk.botId === bot.id && tk.status === 'pending');
    const isRunning = (bot.status === 'working' || hasTko) && bot.computer?.mode !== 'off';
    if (isRunning) {
      activeIds.add(bot.id);
    } else if (ui.miniCompFrames?.[bot.id]) {
      delete ui.miniCompFrames[bot.id];
    }
  }
  if (!activeIds.size) return;

  for (const botId of activeIds) {
    if (!document.querySelector(`.gb-comp-mini-img[data-comp-bot="${CSS.escape(botId)}"]`)) continue;
    if (miniCompInFlight.has(botId)) continue;
    miniCompInFlight.add(botId);
    const url = withTokenUrl(
      `/api/computer/live-frame?botId=${encodeURIComponent(botId)}${fresh ? '&fresh=1' : ''}&t=${Date.now()}`
    );
    const pre = new Image();
    let miniDone = false;
    const miniTimer = setTimeout(() => {
      if (miniDone) return;
      miniDone = true;
      miniCompInFlight.delete(botId);
    }, 6000);
    pre.onload = () => {
      if (miniDone) return;
      miniDone = true;
      clearTimeout(miniTimer);
      miniCompInFlight.delete(botId);
      if (pre.naturalWidth > 0) {
        ui.miniCompFrames = ui.miniCompFrames || {};
        ui.miniCompFrames[botId] = url;
        document.querySelectorAll(`.gb-comp-mini-img[data-comp-bot="${CSS.escape(botId)}"]`).forEach((img) => {
          img.src = url;
          img.hidden = false;
          img.previousElementSibling?.classList.add('has-frame');
        });
      }
    };
    pre.onerror = () => {
      if (miniDone) return;
      miniDone = true;
      clearTimeout(miniTimer);
      miniCompInFlight.delete(botId);
    };
    pre.src = url;
  }
}

function stopComputerWindowStream() {
  if (compWinStreamTimer) {
    clearInterval(compWinStreamTimer);
    compWinStreamTimer = null;
  }
  compWinFrameBusy = false;
}

function preloadComputerLiveFrame(botId, { fresh = false } = {}) {
  if (compWinFrameBusy || !botId) return;
  const dlg = $('dlgComputer');
  if (!dlg || !dlg.open) return;
  compWinFrameBusy = true;
  const url = withTokenUrl(
    `/api/computer/live-frame?botId=${encodeURIComponent(botId)}${fresh ? '&fresh=1' : ''}&t=${Date.now()}`
  );
  const pre = new Image();
  let settled = false;
  const safetyTimer = setTimeout(() => {
    if (settled) return;
    settled = true;
    compWinFrameBusy = false;
  }, 6000);
  pre.onload = () => {
    if (settled) return;
    settled = true;
    clearTimeout(safetyTimer);
    compWinFrameBusy = false;
    if (ui.compWinBotId !== botId) return;
    ui.compWinHasFrame = true;
    ui.compWinLastFrameSrc = url;
    const liveImg = $('compWinImg');
    if (liveImg) {
      liveImg.src = url;
    } else if ($('dlgComputer')?.open) {
      renderComputerWindow();
    }
  };
  pre.onerror = () => {
    if (settled) return;
    settled = true;
    clearTimeout(safetyTimer);
    compWinFrameBusy = false;
  };
  pre.src = url;
}

async function refreshComputerWindowStatus(botId = ui.compWinBotId) {
  if (!botId) return;
  try {
    const res = await api('/api/computer/browser', { botId, action: 'status' });
    ui.compWinStatus = res;
    if (res.running || res.screenshotPath) {
      preloadComputerLiveFrame(botId, { fresh: Boolean(res.running) });
    }
    if ($('dlgComputer')?.open && !hasActiveInputInside($('dlgComputer'))) {
      renderComputerWindow();
    }
  } catch {
    // ignore transient status error
  }
}

function syncComputerWindowLifecycle() {
  const dlg = $('dlgComputer');
  if (!dlg || !dlg.open || !ui.compWinBotId) return;
  const bot = getBot(ui.compWinBotId);
  if (!bot) return;
  const hasPendingTko = (snapshot?.takeovers || []).some((tk) => tk.botId === bot.id && tk.status === 'pending');
  const isActive = Boolean(bot.status === 'working' || hasPendingTko);
  if (isActive) {
    ui.compWinWasWorking = true;
    return;
  }
  if (ui.compWinWasWorking && !ui.compWinManual) {
    stopComputerWindowStream();
    ui.compWinWasWorking = false;
    ui.compWinHasFrame = false;
    ui.compWinLastFrameSrc = '';
    ui.compWinStatus = null;
    if (window.location.pathname === '/computer') {
      try {
        window.close();
      } catch {}
      renderComputerWindow();
    } else {
      closeDlg('dlgComputer');
    }
  }
}

function openComputerWindow(botId, { manual = false } = {}) {
  const b = getBot(botId) || getSelected()?.bot || (getSelected()?.type === 'bot' ? getSelected().item : null);
  if (!b) return;
  const hasPendingTko = (snapshot?.takeovers || []).some((tk) => tk.botId === b.id && tk.status === 'pending');
  ui.compWinBotId = b.id;
  ui.compWinWasWorking = Boolean(b.status === 'working' || hasPendingTko);
  ui.compWinManual = Boolean(manual);
  ui.compWinHasFrame = Boolean(b.computer?.lastScreenPath);
  ui.compWinLastFrameSrc = b.computer?.lastScreenPath
    ? withEmbedTokenUrl(`/api/artifact-embed?path=${encodeURIComponent(b.computer.lastScreenPath)}`)
    : '';
  ui.compWinMaskInput = false;
  ui.compWinView = null;
  compWinFrameBusy = false;
  renderComputerWindow();
  openDlg('dlgComputer');
  if (b.status === 'working' || hasPendingTko) {
    preloadComputerLiveFrame(b.id, { fresh: true });
  }
  refreshComputerWindowStatus(b.id);

  stopComputerWindowStream();
  compWinStreamTimer = setInterval(() => {
    const dlg = $('dlgComputer');
    if (!dlg || !dlg.open || document.hidden) {
      if (!dlg?.open) stopComputerWindowStream();
      return;
    }
    syncComputerWindowLifecycle();
    if (!dlg.open) return;
    const curBot = getBot(ui.compWinBotId);
    if (!curBot) return;
    if (ui.compWinStatus?.running || curBot.status === 'working') {
      preloadComputerLiveFrame(curBot.id, { fresh: true });
    }
  }, 950);
}

function renderComputerWindow() {
  const body = $('dlgComputerBody');
  if (!body) return;
  const bot = getBot(ui.compWinBotId);
  if (!bot) return;
  const comp = bot.computer || { mode: 'workspace', status: 'idle' };
  const st = ui.compWinStatus?.botId === bot.id ? ui.compWinStatus : null;
  const currentUrl = (st?.url && st.url !== 'about:blank' ? st.url : '') || comp.currentUrl || '';
  const tabs = st?.tabs || [];
  const isStandalone = window.location.pathname === '/computer';
  const pendingTko = (snapshot?.takeovers || []).find((tk) => tk.botId === bot.id && tk.status === 'pending');
  const frameSrc =
    ui.compWinLastFrameSrc ||
    (comp.lastScreenPath
      ? withEmbedTokenUrl(`/api/artifact-embed?path=${encodeURIComponent(comp.lastScreenPath)}`)
      : '');
  const recentCmds = Array.isArray(comp.recentCommands) ? comp.recentCommands.slice(-12) : [];
  const latestCmd = recentCmds.at(-1) || null;
  const hasRunningCmd = Boolean(latestCmd?.status === 'running');
  const hasBrowser = Boolean(frameSrc || st?.running || pendingTko || currentUrl);
  const cmdTs = latestCmd?.timestamp ? Date.parse(latestCmd.timestamp) : 0;
  const screenTs = comp.lastScreenAt ? Date.parse(comp.lastScreenAt) : 0;
  const autoView = pendingTko
    ? 'browser'
    : recentCmds.length > 0 && (!hasBrowser || hasRunningCmd || cmdTs >= screenTs)
      ? 'shell'
      : 'browser';
  const activeView = ui.compWinView === 'browser' || ui.compWinView === 'shell' ? ui.compWinView : autoView;

  const statusText = pendingTko
    ? 'Sign-in needed'
    : bot.status === 'working'
      ? bot.statusText || 'Working…'
      : st?.running
        ? 'Active'
        : comp.mode === 'off'
          ? 'Off'
          : 'Ready';

  const browserStageHtml =
    frameSrc || st?.running
      ? `<div class="gb-cwin-app-frame">
        <div class="gb-cwin-browser-bar">
          <div class="gb-cwin-nav-btns">
            <button type="button" class="gb-mini-btn" data-cwin-act="back" title="Back" aria-label="Back">←</button>
            <button type="button" class="gb-mini-btn" data-cwin-act="forward" title="Forward" aria-label="Forward">→</button>
            <button type="button" class="gb-mini-btn" data-cwin-act="reload" title="Reload" aria-label="Reload">${iconSvg('refresh', 12)}</button>
          </div>
          <form id="formCompWinUrl" class="gb-cwin-urlbar">
            <label for="compWinUrlInput" class="visually-hidden">Address</label>
            <input
              type="text"
              id="compWinUrlInput"
              class="gb-cwin-url-input gb-mono"
              value="${esc(currentUrl)}"
              placeholder="Enter URL…"
            />
          </form>
        </div>
        ${
          tabs.length > 1
            ? `<div class="gb-cwin-tabs" role="tablist" aria-label="Browser tabs">
                ${tabs
                  .map(
                    (
                      t
                    ) => `<button type="button" class="gb-cwin-tab ${t.active ? 'active' : ''}" data-cwin-tab="${esc(t.id)}" role="tab" aria-selected="${Boolean(t.active)}">
                      ${iconSvg('globe', 11)}
                      <span>${esc((t.title || t.url || 'Tab').slice(0, 30))}</span>
                    </button>`
                  )
                  .join('')}
              </div>`
            : ''
        }
        <div class="gb-cwin-canvas-wrap" id="compWinCanvasWrap">
          ${
            frameSrc
              ? `<img id="compWinImg" src="${esc(frameSrc)}" alt="${esc(bot.name)} live screen" draggable="false" />`
              : `<div class="gb-cwin-loading">Loading page…</div>`
          }
          <span class="gb-cwin-ripple" id="compWinRipple" hidden></span>
        </div>
      </div>`
      : `<div class="gb-cwin-empty" id="compWinEmpty">
        ${mascotSvg(bot.mascot, bot.color, 44)}
        <h3>${esc(comp.mode === 'off' ? `${bot.name}'s Computer is off` : `${bot.name}'s Browser`)}</h3>
        <p>${esc(
          comp.mode === 'off'
            ? 'Turn on Bot Computer in details when you want this Bot to browse or run shell commands.'
            : 'No browser page is open yet.'
        )}</p>
        ${
          comp.mode !== 'off'
            ? `<button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-cwin-launch="https://duckduckgo.com">${iconSvg('globe', 13)}<span>Open Browser</span></button>`
            : ''
        }
      </div>`;

  const shellStageHtml = `
    <div class="gb-cwin-term" aria-label="Shell output for ${esc(bot.name)}">
      <div class="gb-cwin-term-bar">
        <span class="gb-cwin-term-dots" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="gb-cwin-term-title gb-mono">${esc(bot.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'))} — shell</span>
        ${hasRunningCmd ? `<span class="gb-cwin-term-live"><span class="gb-comp-live-dot"></span>Running</span>` : ''}
      </div>
      <div class="gb-cwin-term-body gb-mono" id="compWinTermBody">
        ${
          recentCmds.length
            ? recentCmds
                .map((c) => {
                  const cwdLabel = c.cwd && c.cwd !== '~' ? `~/${c.cwd}` : '~';
                  const running = c.status === 'running';
                  const failed = !running && typeof c.exitCode === 'number' && c.exitCode !== 0;
                  return `<div class="gb-term-entry ${running ? 'is-running' : ''} ${failed ? 'is-failed' : ''}">
                    <div class="gb-term-cmd-line">
                      <span class="gb-term-prompt">${esc(cwdLabel)} $</span>
                      <span class="gb-term-cmd">${esc(c.command)}</span>
                      ${
                        running
                          ? `<span class="gb-term-cursor" aria-hidden="true"></span>`
                          : failed
                            ? `<span class="gb-term-exit">exit ${esc(c.exitCode)}</span>`
                            : ''
                      }
                    </div>
                    ${c.stdout ? `<pre class="gb-term-out">${esc(c.stdout)}</pre>` : ''}
                    ${c.stderr ? `<pre class="gb-term-err">${esc(c.stderr)}</pre>` : ''}
                  </div>`;
                })
                .join('')
            : `<div class="gb-term-empty">
                <div class="gb-term-cmd-line"><span class="gb-term-prompt">~ $</span><span class="gb-term-cursor" aria-hidden="true"></span></div>
                <div class="gb-term-muted">Shell commands run by ${esc(bot.name)} appear here.</div>
              </div>`
        }
      </div>
    </div>
  `;

  body.innerHTML = `
    <header class="gb-cwin-head">
      <div class="gb-cwin-title-wrap">
        ${mascotSvg(bot.mascot, bot.color, 22)}
        <h2 id="dlgComputerTitle" class="gb-cwin-title">${esc(bot.name)}'s Computer</h2>
        <span class="gb-cwin-status-dot ${pendingTko ? 'attention' : bot.status === 'working' || hasRunningCmd ? 'working' : ''}">${esc(statusText)}</span>
      </div>

      ${
        comp.mode !== 'off'
          ? `<div class="gb-cwin-switcher" role="tablist" aria-label="Computer view">
              <button type="button" class="gb-cwin-switch-btn ${activeView === 'browser' ? 'active' : ''}" data-cwin-view="browser" role="tab" aria-selected="${activeView === 'browser'}">
                ${iconSvg('globe', 12)}<span>Browser</span>
              </button>
              <button type="button" class="gb-cwin-switch-btn ${activeView === 'shell' ? 'active' : ''}" data-cwin-view="shell" role="tab" aria-selected="${activeView === 'shell'}">
                ${iconSvg('terminal', 12)}<span>Shell</span>
                ${hasRunningCmd ? `<span class="gb-comp-live-dot"></span>` : ''}
              </button>
            </div>`
          : ''
      }

      <div class="gb-cwin-actions">
        ${
          pendingTko
            ? `<button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-resolve-tko="${esc(pendingTko.id)}" data-tko-status="completed">Done — Continue</button>`
            : ''
        }
        ${
          !isStandalone
            ? `<button type="button" class="gb-icon-btn" id="btnExpandComputerWin" aria-label="Maximize Computer window" aria-pressed="${Boolean(ui.compWinExpanded)}" title="${ui.compWinExpanded ? 'Restore size' : 'Make bigger'}">${iconSvg(ui.compWinExpanded ? 'collapse' : 'expand', 14)}</button>`
            : ''
        }
        ${
          !isStandalone
            ? `<button type="button" class="gb-icon-btn" id="btnCloseComputerWin" aria-label="Close Computer window">${iconSvg('close', 15)}</button>`
            : ''
        }
      </div>
    </header>

    <div class="gb-cwin-stage" id="compWinStage" tabindex="0" aria-label="Bot Computer view for ${esc(bot.name)}">
      ${activeView === 'shell' ? shellStageHtml : browserStageHtml}
    </div>

    ${
      pendingTko && activeView === 'browser'
        ? `<footer class="gb-cwin-foot">
            <form id="formCompWinType" class="gb-cwin-typebar">
              <label for="compWinTypeInput" class="visually-hidden">Type or paste text into page</label>
              <input
                type="${ui.compWinMaskInput ? 'password' : 'text'}"
                id="compWinTypeInput"
                class="gb-input"
                ${ui.compWinMaskInput ? 'autocomplete="current-password"' : ''}
                placeholder="Type into focused field…"
              />
              <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnToggleMaskCompInput">${ui.compWinMaskInput ? 'Show' : 'Mask'}</button>
              <button type="submit" class="gb-btn gb-btn-primary gb-btn-sm">Send</button>
            </form>
          </footer>`
        : ''
    }
  `;

  if (activeView === 'shell') {
    const termBody = $('compWinTermBody');
    if (termBody) termBody.scrollTop = termBody.scrollHeight;
  }
}

// ---------------- FULL-PANE MULTI-TYPE FILE PREVIEW & HIGHLIGHTED CODE VIEWER ----------------

function ensureFilePreviewState() {
  if (!ui.filePreview) {
    ui.filePreview = {
      history: [],
      index: -1,
      loading: false,
      error: '',
      file: null,
      hash: '',
      rawPath: '',
      viewMode: 'demo',
      wrap: false,
      codeQuery: '',
      csvQuery: '',
      htmlViewport: 'full',
      imgZoom: 100,
      imgGrid: false,
      reloadSeq: 0
    };
  }
  return ui.filePreview;
}

function buildStandaloneArtifactUrl(absPath, hash = '') {
  const params = new URLSearchParams({
    path: absPath,
    theme: typeof activeStudioThemeName === 'function' ? activeStudioThemeName() : 'dark',
    standalone: '1'
  });
  const base = `/api/artifact-embed?${params.toString()}`;
  const signed = typeof withEmbedTokenUrl === 'function' ? withEmbedTokenUrl(base) : withTokenUrl(base);
  return `${signed}${hash || ''}`;
}

function buildDownloadArtifactUrl(absPath) {
  const params = new URLSearchParams({ path: absPath, download: '1' });
  const base = `/api/artifact-embed?${params.toString()}`;
  return typeof withEmbedTokenUrl === 'function' ? withEmbedTokenUrl(base) : withTokenUrl(base);
}

function buildModalArtifactUrl(absPath, hash = '', reloadSeq = 0) {
  const params = new URLSearchParams({
    path: absPath,
    theme: typeof activeStudioThemeName === 'function' ? activeStudioThemeName() : 'dark',
    embedId: 'modal_preview'
  });
  if (reloadSeq) params.set('_r', String(reloadSeq));
  const base = `/api/artifact-embed?${params.toString()}`;
  const signed = typeof withEmbedTokenUrl === 'function' ? withEmbedTokenUrl(base) : withTokenUrl(base);
  return `${signed}${hash || ''}`;
}

function openFilePreview(rawPath, { hash = '', pushHistory = true } = {}) {
  const cleanRaw = String(rawPath || '').trim();
  if (!cleanRaw) return;
  let extractedHash = hash || '';
  if (!extractedHash && cleanRaw.includes('#')) {
    const idx = cleanRaw.indexOf('#');
    extractedHash = cleanRaw.slice(idx);
  }
  const fp = ensureFilePreviewState();
  if (pushHistory) {
    const curEntry = fp.history[fp.index];
    if (!curEntry || curEntry.rawPath !== cleanRaw || curEntry.hash !== extractedHash) {
      fp.history = fp.history.slice(0, fp.index + 1);
      fp.history.push({ rawPath: cleanRaw, hash: extractedHash });
      fp.index = fp.history.length - 1;
    }
  }
  fp.loading = true;
  fp.error = '';
  fp.rawPath = cleanRaw;
  fp.hash = extractedHash;
  fp.viewMode = 'demo';
  fp.codeQuery = '';
  fp.csvQuery = '';
  fp.htmlViewport = 'full';
  fp.imgZoom = 100;
  fp.reloadSeq = 0;

  const dlg = $('dlgFilePreview');
  if (dlg && !dlg.open) openDlg('dlgFilePreview');
  renderFilePreviewDlg();

  api(`/api/artifact-info?path=${encodeURIComponent(cleanRaw)}`)
    .then((res) => {
      if (fp.rawPath !== cleanRaw) return;
      fp.loading = false;
      fp.file = res.file || null;
      fp.error = '';
      renderFilePreviewDlg();
    })
    .catch((err) => {
      if (fp.rawPath !== cleanRaw) return;
      fp.loading = false;
      fp.file = null;
      fp.error = err?.message || 'Could not open file';
      renderFilePreviewDlg();
    });
}

function navigateFilePreview(delta) {
  const fp = ensureFilePreviewState();
  const nextIdx = fp.index + delta;
  if (nextIdx < 0 || nextIdx >= fp.history.length) return;
  fp.index = nextIdx;
  const target = fp.history[nextIdx];
  openFilePreview(target.rawPath, { hash: target.hash, pushHistory: false });
}

function buildPreviewCodeStageHtml(file, fp) {
  const langInfo = typeof detectCodeLang === 'function' ? detectCodeLang(file.ext, file.name) : { label: 'Code' };
  const rendered =
    typeof renderHighlightedCodeLines === 'function'
      ? renderHighlightedCodeLines(file.content || '', file.ext, {
          fileName: file.name,
          hash: fp.hash,
          searchQuery: fp.codeQuery
        })
      : {
          html: `<div class="gb-code-line"><span class="gb-code-lt">${esc(file.content || '')}</span></div>`,
          lineCount: String(file.content || '').split('\n').length,
          matchCount: 0,
          highlightStart: 0
        };
  const dlUrl = buildDownloadArtifactUrl(file.absPath);
  return {
    highlightStart: rendered.highlightStart,
    html: `
      <div class="gb-preview-subbar">
        <div class="gb-preview-subbar-left">
          <span class="gb-preview-meta-pill">${esc(langInfo.label)}</span>
          <span class="gb-preview-meta-txt">${rendered.lineCount.toLocaleString()} line${rendered.lineCount === 1 ? '' : 's'}${file.truncated ? ' (truncated)' : ''}</span>
        </div>
        <div class="gb-preview-subbar-right">
          <div class="gb-preview-find">
            <input type="search" id="previewCodeFind" class="gb-preview-find-input" value="${esc(fp.codeQuery)}" placeholder="Find in file…" aria-label="Find in file" />
            <span class="gb-preview-find-count" id="previewCodeFindCount">${fp.codeQuery ? `${rendered.matchCount} match${rendered.matchCount === 1 ? '' : 'es'}` : ''}</span>
          </div>
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm ${fp.wrap ? 'active' : ''}" id="btnPreviewWrap" aria-pressed="${Boolean(fp.wrap)}" title="Toggle word wrap">Wrap</button>
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnPreviewCopy">${iconSvg('copy', 13)}<span>Copy</span></button>
          <a class="gb-btn gb-btn-ghost gb-btn-sm" href="${esc(dlUrl)}" download="${esc(file.name)}" title="Download file">${iconSvg('download', 13)}<span>Download</span></a>
        </div>
      </div>
      <div class="gb-code-scroll ${fp.wrap ? 'is-wrap' : ''}" id="previewCodeScroll" tabindex="0">
        <div class="gb-code-view" id="previewCodeLines">${rendered.html}</div>
      </div>
    `
  };
}

function updatePreviewCodeSearchInPlace(query) {
  const fp = ensureFilePreviewState();
  fp.codeQuery = String(query || '');
  const file = fp.file;
  const host = $('previewCodeLines');
  const countEl = $('previewCodeFindCount');
  if (!file || !host || typeof renderHighlightedCodeLines !== 'function') return;
  const rendered = renderHighlightedCodeLines(file.content || '', file.ext, {
    fileName: file.name,
    hash: fp.hash,
    searchQuery: fp.codeQuery
  });
  host.innerHTML = rendered.html;
  if (countEl) {
    countEl.textContent = fp.codeQuery ? `${rendered.matchCount} match${rendered.matchCount === 1 ? '' : 'es'}` : '';
  }
  const firstHit = host.querySelector('.gb-code-line.has-hit');
  if (firstHit) firstHit.scrollIntoView({ block: 'center', behavior: 'instant' });
}

function buildCsvRowsHtml(rows, filterQuery) {
  const header = rows[0] || [];
  const dataRows = rows.slice(1);
  const q = String(filterQuery || '')
    .trim()
    .toLowerCase();
  const filtered = q
    ? dataRows.filter((r) =>
        r.some((cell) =>
          String(cell || '')
            .toLowerCase()
            .includes(q)
        )
      )
    : dataRows;
  const bodyHtml = filtered.length
    ? filtered
        .map(
          (r, ri) =>
            `<tr><td class="gb-csv-rn">${ri + 1}</td>${header
              .map((_, ci) => `<td>${esc(r[ci] ?? '')}</td>`)
              .join('')}</tr>`
        )
        .join('')
    : `<tr><td colspan="${header.length + 1}" class="gb-csv-empty">No matching rows</td></tr>`;
  return { header, totalRows: dataRows.length, shownRows: filtered.length, bodyHtml };
}

function updatePreviewCsvFilterInPlace(query) {
  const fp = ensureFilePreviewState();
  fp.csvQuery = String(query || '');
  const file = fp.file;
  const tbody = $('previewCsvTbody');
  const meta = $('previewCsvMeta');
  if (!file || !tbody || typeof parseDelimitedText !== 'function') return;
  const delim = file.ext === '.tsv' ? '\t' : ',';
  const rows = parseDelimitedText(file.content || '', delim, 500);
  const { totalRows, shownRows, bodyHtml } = buildCsvRowsHtml(rows, fp.csvQuery);
  tbody.innerHTML = bodyHtml;
  if (meta) {
    meta.textContent = fp.csvQuery
      ? `${shownRows} of ${totalRows} rows`
      : `${totalRows} rows · ${(rows[0] || []).length} cols`;
  }
}

function buildPreviewJsonStageHtml(file) {
  const dlUrl = buildDownloadArtifactUrl(file.absPath);
  let parsed = null;
  let parseErr = '';
  try {
    const trimmed = String(file.content || '').trim();
    if (file.ext === '.jsonl' || file.ext === '.ndjson') {
      parsed = trimmed
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line));
    } else {
      parsed = JSON.parse(trimmed);
    }
  } catch (e) {
    parseErr = e?.message || 'Invalid JSON';
  }
  if (parseErr) {
    return buildPreviewCodeStageHtml(file, ensureFilePreviewState()).html;
  }
  const treeHtml =
    typeof renderJsonTreeNode === 'function'
      ? renderJsonTreeNode(parsed, null, 0)
      : esc(JSON.stringify(parsed, null, 2));
  return `
    <div class="gb-preview-subbar">
      <div class="gb-preview-subbar-left">
        <span class="gb-preview-meta-pill">${file.ext === '.jsonl' || file.ext === '.ndjson' ? 'JSONL' : 'JSON'}</span>
        <span class="gb-preview-meta-txt">${esc(formatFileSize(file.size))}</span>
      </div>
      <div class="gb-preview-subbar-right">
        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-json-toggle="expand">Expand all</button>
        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-json-toggle="collapse">Collapse</button>
        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnPreviewCopyJson">${iconSvg('copy', 13)}<span>Copy formatted</span></button>
        <a class="gb-btn gb-btn-ghost gb-btn-sm" href="${esc(dlUrl)}" download="${esc(file.name)}">${iconSvg('download', 13)}<span>Download</span></a>
      </div>
    </div>
    <div class="gb-jt-wrap" id="previewJsonTree" tabindex="0">${treeHtml}</div>
  `;
}

function renderFilePreviewDlg() {
  const body = $('dlgFilePreviewBody');
  if (!body) return;
  const fp = ensureFilePreviewState();

  const file = fp.file;
  const title =
    file?.name ||
    String(fp.rawPath || '')
      .split('/')
      .pop()
      ?.split('#')[0] ||
    'Preview';
  const absPath = file?.absPath || fp.rawPath || '';
  const canBack = fp.index > 0;
  const hasSourceToggle = file && ['html', 'svg', 'markdown', 'csv', 'json'].includes(file.kind);
  const dlUrl = file?.absPath ? buildDownloadArtifactUrl(file.absPath) : '';

  let stageHtml;
  let scrollLineTarget = 0;

  if (fp.loading) {
    stageHtml = `<div class="gb-preview-empty"><span class="gb-spinner" aria-hidden="true"></span><span>Opening ${esc(title)}…</span></div>`;
  } else if (fp.error) {
    stageHtml = `
      <div class="gb-preview-empty">
        <p class="gb-preview-err">${esc(fp.error)}</p>
        <p class="gb-muted-copy gb-mono" style="word-break:break-all;margin:0">${esc(absPath)}</p>
      </div>
    `;
  } else if (!file) {
    stageHtml = `<div class="gb-preview-empty"><span>No file selected.</span></div>`;
  } else if (hasSourceToggle && fp.viewMode === 'source') {
    const codeStage = buildPreviewCodeStageHtml(file, fp);
    stageHtml = codeStage.html;
    scrollLineTarget = codeStage.highlightStart;
  } else if (file.kind === 'html') {
    const iframeSrc = buildModalArtifactUrl(file.absPath, fp.hash, fp.reloadSeq);
    const vp = fp.htmlViewport || 'full';
    stageHtml = `
      <div class="gb-preview-subbar">
        <div class="gb-preview-subbar-left">
          <div class="gb-cwin-switcher" role="group" aria-label="Viewport size">
            <button type="button" class="gb-cwin-switch-btn ${vp === 'full' ? 'active' : ''}" data-html-vp="full">Full</button>
            <button type="button" class="gb-cwin-switch-btn ${vp === 'tablet' ? 'active' : ''}" data-html-vp="tablet">Tablet</button>
            <button type="button" class="gb-cwin-switch-btn ${vp === 'mobile' ? 'active' : ''}" data-html-vp="mobile">Mobile</button>
          </div>
        </div>
        <div class="gb-preview-subbar-right">
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnPreviewReload" title="Reload preview">Reload</button>
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnPreviewCopy">${iconSvg('copy', 13)}<span>Copy code</span></button>
          <a class="gb-btn gb-btn-ghost gb-btn-sm" href="${esc(dlUrl)}" download="${esc(file.name)}">${iconSvg('download', 13)}<span>Download</span></a>
        </div>
      </div>
      <div class="gb-preview-frame-stage is-vp-${esc(vp)}">
        <iframe
          class="gb-preview-iframe"
          data-embed-id="modal_preview"
          src="${esc(iframeSrc)}"
          sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"
          title="${esc(file.name)}"
        ></iframe>
      </div>
    `;
  } else if (file.kind === 'image' || file.kind === 'svg') {
    const imgSrc = buildStandaloneArtifactUrl(file.absPath);
    const zoom = Number(fp.imgZoom) || 100;
    stageHtml = `
      <div class="gb-preview-subbar">
        <div class="gb-preview-subbar-left">
          <span class="gb-preview-meta-pill">${esc((file.ext || '').replace(/^\./, '').toUpperCase() || 'IMG')}</span>
          <span class="gb-preview-meta-txt">${esc(formatFileSize(file.size))}</span>
        </div>
        <div class="gb-preview-subbar-right">
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-img-zoom="-25" aria-label="Zoom out">−</button>
          <span class="gb-preview-meta-txt" style="min-width:40px;text-align:center">${zoom}%</span>
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-img-zoom="25" aria-label="Zoom in">+</button>
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-img-zoom="fit">Fit</button>
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm ${fp.imgGrid ? 'active' : ''}" id="btnPreviewImgGrid" aria-pressed="${Boolean(fp.imgGrid)}">Grid</button>
          ${file.kind === 'svg' ? `<button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnPreviewCopy">${iconSvg('copy', 13)}<span>Copy SVG</span></button>` : ''}
          <a class="gb-btn gb-btn-ghost gb-btn-sm" href="${esc(dlUrl)}" download="${esc(file.name)}">${iconSvg('download', 13)}<span>Download</span></a>
        </div>
      </div>
      <div class="gb-preview-img-wrap ${fp.imgGrid ? 'has-grid' : ''}">
        <img
          class="gb-preview-img"
          src="${esc(imgSrc)}"
          alt="${esc(file.name)}"
          style="${zoom === 100 ? '' : `max-width:none;max-height:none;width:${zoom}%;`}"
        />
      </div>
    `;
  } else if (file.kind === 'pdf') {
    const pdfSrc = buildStandaloneArtifactUrl(file.absPath, fp.hash);
    stageHtml = `
      <div class="gb-preview-subbar">
        <div class="gb-preview-subbar-left">
          <span class="gb-preview-meta-pill">PDF</span>
          <span class="gb-preview-meta-txt">${esc(formatFileSize(file.size))}</span>
        </div>
        <div class="gb-preview-subbar-right">
          <a class="gb-btn gb-btn-ghost gb-btn-sm" href="${esc(dlUrl)}" download="${esc(file.name)}">${iconSvg('download', 13)}<span>Download</span></a>
        </div>
      </div>
      <iframe class="gb-preview-iframe" src="${esc(pdfSrc)}" title="${esc(file.name)}"></iframe>
    `;
  } else if (file.kind === 'audio' || file.kind === 'video') {
    const mediaSrc = buildStandaloneArtifactUrl(file.absPath);
    stageHtml = `
      <div class="gb-preview-subbar">
        <div class="gb-preview-subbar-left">
          <span class="gb-preview-meta-pill">${esc((file.ext || '').replace(/^\./, '').toUpperCase())}</span>
          <span class="gb-preview-meta-txt">${esc(formatFileSize(file.size))}</span>
        </div>
        <div class="gb-preview-subbar-right">
          <a class="gb-btn gb-btn-ghost gb-btn-sm" href="${esc(dlUrl)}" download="${esc(file.name)}">${iconSvg('download', 13)}<span>Download</span></a>
        </div>
      </div>
      <div class="gb-preview-media-wrap">
        ${
          file.kind === 'video'
            ? `<video class="gb-preview-video" src="${esc(mediaSrc)}" controls playsinline></video>`
            : `<audio class="gb-preview-audio" src="${esc(mediaSrc)}" controls></audio>`
        }
      </div>
    `;
  } else if (file.kind === 'markdown') {
    stageHtml = `
      <div class="gb-preview-subbar">
        <div class="gb-preview-subbar-left">
          <span class="gb-preview-meta-pill">Markdown</span>
          <span class="gb-preview-meta-txt">${esc(formatFileSize(file.size))}</span>
        </div>
        <div class="gb-preview-subbar-right">
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnPreviewCopy">${iconSvg('copy', 13)}<span>Copy</span></button>
          <a class="gb-btn gb-btn-ghost gb-btn-sm" href="${esc(dlUrl)}" download="${esc(file.name)}">${iconSvg('download', 13)}<span>Download</span></a>
        </div>
      </div>
      <div class="gb-preview-md-scroll">
        <div class="gb-preview-md gb-md">${renderMd(file.content || '')}</div>
      </div>
    `;
  } else if (file.kind === 'csv') {
    const delim = file.ext === '.tsv' ? '\t' : ',';
    const rows = typeof parseDelimitedText === 'function' ? parseDelimitedText(file.content || '', delim, 500) : [];
    const { header, totalRows, shownRows, bodyHtml } = buildCsvRowsHtml(rows, fp.csvQuery);
    stageHtml = `
      <div class="gb-preview-subbar">
        <div class="gb-preview-subbar-left">
          <span class="gb-preview-meta-pill">${file.ext === '.tsv' ? 'TSV' : 'CSV'}</span>
          <span class="gb-preview-meta-txt" id="previewCsvMeta">${fp.csvQuery ? `${shownRows} of ${totalRows} rows` : `${totalRows} rows · ${header.length} cols`}</span>
        </div>
        <div class="gb-preview-subbar-right">
          <div class="gb-preview-find">
            <input type="search" id="previewCsvFilter" class="gb-preview-find-input" value="${esc(fp.csvQuery)}" placeholder="Filter rows…" aria-label="Filter rows" />
          </div>
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnPreviewCopy">${iconSvg('copy', 13)}<span>Copy</span></button>
          <a class="gb-btn gb-btn-ghost gb-btn-sm" href="${esc(dlUrl)}" download="${esc(file.name)}">${iconSvg('download', 13)}<span>Download</span></a>
        </div>
      </div>
      <div class="gb-csv-scroll">
        <table class="gb-csv-table">
          <thead>
            <tr><th class="gb-csv-rn">#</th>${header.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>
          </thead>
          <tbody id="previewCsvTbody">${bodyHtml}</tbody>
        </table>
      </div>
    `;
  } else if (file.kind === 'json') {
    stageHtml = buildPreviewJsonStageHtml(file);
  } else if (file.content !== null && file.content !== undefined) {
    const codeStage = buildPreviewCodeStageHtml(file, fp);
    stageHtml = codeStage.html;
    scrollLineTarget = codeStage.highlightStart;
  } else {
    stageHtml = `
      <div class="gb-preview-empty">
        <p class="gb-muted-copy">${esc(file.name)} (${esc(formatFileSize(file.size))})</p>
        <a class="gb-btn gb-btn-primary gb-btn-sm" href="${esc(dlUrl)}" download="${esc(file.name)}">${iconSvg('download', 13)}<span>Download file</span></a>
      </div>
    `;
  }

  body.innerHTML = `
    <header class="gb-preview-head">
      <div class="gb-preview-head-left">
        ${
          canBack
            ? `<button type="button" class="gb-icon-btn" id="btnPreviewBack" aria-label="Back" title="Back">${iconSvg('chevronLeft', 15)}</button>`
            : ''
        }
        <h2 id="dlgFilePreviewTitle" class="gb-preview-title" title="${esc(absPath)}">${esc(title)}</h2>
      </div>
      <div class="gb-preview-actions">
        ${
          hasSourceToggle
            ? `<div class="gb-cwin-switcher" role="tablist" aria-label="Preview mode">
                <button type="button" class="gb-cwin-switch-btn ${fp.viewMode !== 'source' ? 'active' : ''}" data-preview-view="demo" role="tab" aria-selected="${fp.viewMode !== 'source'}">Preview</button>
                <button type="button" class="gb-cwin-switch-btn ${fp.viewMode === 'source' ? 'active' : ''}" data-preview-view="source" role="tab" aria-selected="${fp.viewMode === 'source'}">Code</button>
              </div>`
            : ''
        }
        <button type="button" class="gb-icon-btn" id="btnCloseFilePreview" aria-label="Close preview" title="Close">${iconSvg('close', 15)}</button>
      </div>
    </header>
    <div class="gb-preview-body">
      ${stageHtml}
    </div>
  `;

  if (scrollLineTarget > 0) {
    const targetEl = body.querySelector(`.gb-code-line[data-line="${scrollLineTarget}"]`);
    if (targetEl) targetEl.scrollIntoView({ block: 'center', behavior: 'instant' });
  }
}
