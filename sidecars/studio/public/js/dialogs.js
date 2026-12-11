// Pure, simple dialogs: Create New Bot, Bot Templates, Sections, Group, Schedules, 2-Column Settings, Search, Context Menus.

function openDlg(id) {
  const d = $(id);
  if (d && !d.open) d.showModal();
}

function closeDlg(id) {
  const d = $(id);
  if (d?.open) d.close();
}

function confirmAction(title, msg, cb, okLabel = t('common.delete')) {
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
        `<button type="button" class="gb-swatch ${c === ui.botDlg.color ? 'active' : ''}" style="background:${c}" data-dlg-color="${c}" aria-label="${esc(t('dlg.bot.colorChoiceAria', { color: COLOR_NAMES[c] || c }))}" aria-pressed="${c === ui.botDlg.color}"></button>`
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
  $('dlgBotTitle').textContent = t('dlg.bot.createTitle');
  $('botDlgSubmit').textContent = t('common.create');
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
  $('dlgBotTitle').textContent = t('dlg.bot.editTitle', { name: bot.name });
  $('botDlgSubmit').textContent = t('common.save');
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
    body.innerHTML = `<p class="gb-muted-copy">${esc(t('dlg.templates.empty'))}</p>`;
    return;
  }
  body.innerHTML = `
    <p class="gb-muted-copy" style="margin-top:-4px">${esc(t('dlg.templates.subtitle'))}</p>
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
                <span class="gb-tpl-tag">${esc(rtCount ? t('dlg.templates.optionalSchedule') : tpl.category || t('dlg.templates.ready'))}</span>
                <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-install-tpl="${esc(tpl.id)}">${esc(t('common.add'))}</button>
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
  $('dlgSectionTitle').textContent = existing ? t('dlg.section.editTitle') : t('dlg.section.newTitle');
  $('sectionSubmitBtn').textContent = existing ? t('common.save') : t('common.create');
  $('sectionNameInput').value = existing?.name || '';
  if ($('sectionInstructionsInput')) $('sectionInstructionsInput').value = existing?.instructions || '';
  const leadSel = $('sectionLeadSelect');
  if (leadSel) {
    const candidates = existing ? getBots().filter((b) => b.sectionId === existing.id || !b.sectionId) : getBots();
    leadSel.innerHTML =
      `<option value="">${esc(t('dlg.section.noLead'))}</option>` +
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
      <div class="gb-seg" role="tablist" aria-label="${esc(t('dlg.package.tabsAria'))}">
        <button type="button" class="${mode === 'export' ? 'active' : ''}" data-pkg-mode="export" ${bots.length === 0 ? 'disabled' : ''}>${esc(t('dlg.package.tabShare'))}</button>
        <button type="button" class="${mode === 'import' ? 'active' : ''}" data-pkg-mode="import">${esc(t('dlg.package.tabImport'))}</button>
      </div>
    </div>
  `;

  if (mode === 'export') {
    body.innerHTML = `
      ${tabsHtml}
      <div class="gb-stack">
        <div class="gb-field-row">
          <label for="pkgScopeSelect" class="gb-field-label">${esc(t('dlg.package.whatToInclude'))}</label>
          <select id="pkgScopeSelect" class="gb-select">
            <option value="all" ${scope === 'all' ? 'selected' : ''}>${esc(t('dlg.package.allBots', { count: bots.length }))}</option>
            ${sections.map((s) => `<option value="sec:${esc(s.id)}" ${scope === `sec:${s.id}` ? 'selected' : ''}>${esc(t('dlg.package.sectionPrefix', { name: s.name }))}</option>`).join('')}
            ${bots.map((b) => `<option value="bot:${esc(b.id)}" ${scope === `bot:${b.id}` ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
          </select>
        </div>
        <p class="gb-muted-copy">${esc(t('dlg.package.privacyNote'))}</p>
        <label for="pkgExportOutput" class="visually-hidden">${esc(t('dlg.package.exportedLabel'))}</label>
        <textarea id="pkgExportOutput" class="gb-textarea gb-mono" rows="7" readonly>${esc(markdown)}</textarea>
        <footer class="gb-dlg-foot">
          <button type="button" class="gb-btn" data-pkg-copy="1">${iconSvg('copy', 13)}<span>${esc(t('common.copy'))}</span></button>
          <button type="button" class="gb-btn gb-btn-primary" data-pkg-download="1">${iconSvg('download', 13)}<span>${esc(t('dlg.package.downloadMd'))}</span></button>
        </footer>
      </div>
    `;
    return;
  }

  body.innerHTML = `
    ${tabsHtml}
    <div class="gb-stack">
      <div class="gb-select-row">
        <span class="gb-muted-copy">${esc(t('dlg.package.importHint'))}</span>
        <button type="button" class="gb-btn gb-btn-sm" id="btnPickPkgFile">${iconSvg('upload', 13)}<span>${esc(t('dlg.package.chooseFile'))}</span></button>
        <input type="file" id="pkgFileInput" accept=".md,.markdown,.txt,.json" hidden />
      </div>
      <label for="pkgImportInput" class="visually-hidden">${esc(t('dlg.package.importLabel'))}</label>
      <textarea id="pkgImportInput" class="gb-textarea gb-mono" rows="7" placeholder="${esc(t('dlg.package.importPlaceholder'))}">${esc(importText || '')}</textarea>
      ${
        preview
          ? `<div class="gb-pkg-preview">
              <strong>${esc(preview.title)}</strong> — ${esc(tPlural('plural.bot', preview.botCount))}${preview.groupCount ? esc(t('dlg.package.previewGroups', { count: preview.groupCount })) : ''}${preview.routineCount ? esc(t('dlg.package.previewRoutines', { count: preview.routineCount })) : ''}
            </div>`
          : ''
      }
      <footer class="gb-dlg-foot">
        <button type="button" class="gb-btn" id="btnPreviewPkg">${esc(t('common.preview'))}</button>
        <button type="button" class="gb-btn gb-btn-primary" id="btnConfirmPkgImport">${esc(t('dlg.package.tabImport'))}</button>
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
  $('dlgSubthreadTitle').textContent = ui.subthreadDlg.subthreadId ? t('dlg.topic.renameTitle') : t('dlg.topic.newTitle');
  $('subthreadSubmitBtn').textContent = ui.subthreadDlg.subthreadId ? t('common.save') : t('dlg.topic.start');
  $('subthreadTitleInput').value = ui.subthreadDlg.subthreadId ? existing.item.title : '';
  openDlg('dlgSubthread');
  $('subthreadTitleInput').focus();
  if (ui.subthreadDlg.subthreadId) $('subthreadTitleInput').select();
}

function openNewGroupDlg() {
  if (getBots().length < 2) {
    showToast(t('dlg.group.needTwoBots'));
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
    showToast(t('dlg.routine.needBot'));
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
    $('dlgRoutineTitle').textContent = ed.id ? t('dlg.routine.editTitle') : t('dlg.routine.newTitle');
    const simplePresets = [
      ['weekdays', t('dlg.routine.preset.weekdays')],
      ['daily', t('dlg.routine.preset.daily')],
      ['interval', t('dlg.routine.preset.interval')],
      ['once', t('dlg.routine.preset.once')]
    ];
    const hasAdvTrigger = ed.preset === 'webhook' || ed.preset === 'cron';
    const hasAdvOptions = hasAdvTrigger || ed.accessMode === 'read_only' || ed.quietWhenIdle || Boolean(ed.doneWhen);

    $('dlgRoutineBody').innerHTML = `
      <form id="formRoutineBuilder" class="gb-stack">
        <div class="gb-field-row">
          <label for="rtBotSelect" class="gb-field-label">${esc(t('common.bot'))}</label>
          <select id="rtBotSelect" class="gb-select">
            ${bots.map((b) => `<option value="${esc(b.id)}" ${b.id === ed.botId ? 'selected' : ''}>${esc(b.name)}${b.label ? ` · ${esc(b.label)}` : ''}</option>`).join('')}
          </select>
        </div>

        <div class="gb-field-row">
          <label for="rtNameInput" class="gb-field-label">${esc(t('dlg.routine.titleLabel'))}</label>
          <input type="text" id="rtNameInput" class="gb-input" placeholder="${esc(t('dlg.routine.titlePlaceholder'))}" value="${esc(ed.name)}" maxlength="60" required />
        </div>

        <div class="gb-field-row">
          <label for="rtPromptInput" class="gb-field-label">${esc(t('dlg.routine.promptLabel'))}</label>
          <textarea id="rtPromptInput" class="gb-textarea" rows="3" placeholder="${esc(t('dlg.routine.promptPlaceholder'))}" required>${esc(ed.prompt)}</textarea>
        </div>

        <div class="gb-field-row">
          <span class="gb-field-label">${esc(t('dlg.routine.whenLabel'))}</span>
          <div class="gb-preset-chips" role="group" aria-label="${esc(t('dlg.routine.timingAria'))}">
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
                  <label for="rtIntervalSelect" class="visually-hidden">${esc(t('dlg.routine.intervalLabel'))}</label>
                  <select id="rtIntervalSelect" class="gb-select">
                    ${[
                      [15, t('dlg.routine.interval.15')],
                      [30, t('dlg.routine.interval.30')],
                      [60, t('dlg.routine.interval.60')],
                      [120, t('dlg.routine.interval.120')],
                      [240, t('dlg.routine.interval.240')],
                      [720, t('dlg.routine.interval.720')],
                      [1440, t('dlg.routine.interval.1440')]
                    ]
                      .map(
                        ([v, lbl]) =>
                          `<option value="${v}" ${Number(ed.intervalMinutes) === v ? 'selected' : ''}>${esc(lbl)}</option>`
                      )
                      .join('')}
                  </select>
                </div>`
              : ed.preset === 'once'
                ? `<div style="margin-top:6px">
                    <label for="rtDelaySelect" class="visually-hidden">${esc(t('dlg.routine.delayLabel'))}</label>
                    <select id="rtDelaySelect" class="gb-select">
                      ${[
                        [15, t('dlg.routine.delay.15')],
                        [30, t('dlg.routine.delay.30')],
                        [60, t('dlg.routine.delay.60')],
                        [180, t('dlg.routine.delay.180')],
                        [1440, t('dlg.routine.delay.1440')]
                      ]
                        .map(
                          ([v, lbl]) =>
                            `<option value="${v}" ${Number(ed.delayMinutes) === v ? 'selected' : ''}>${esc(lbl)}</option>`
                        )
                        .join('')}
                    </select>
                  </div>`
                : ''
          }
        </div>

        <details class="gb-details" ${hasAdvOptions ? 'open' : ''}>
          <summary>${esc(t('dlg.routine.moreOptions'))}</summary>
          <div class="gb-stack" style="margin-top:10px">
            <div class="gb-field-row">
              <span class="gb-field-label">${esc(t('dlg.routine.advTriggers'))}</span>
              <div class="gb-preset-chips">
                <button type="button" class="gb-chip-btn ${ed.preset === 'cron' ? 'active' : ''}" data-rt-preset="cron">${esc(t('dlg.routine.customCron'))}</button>
                <button type="button" class="gb-chip-btn ${ed.preset === 'webhook' ? 'active' : ''}" data-rt-preset="webhook">${esc(t('dlg.routine.webhook'))}</button>
              </div>
              ${
                ed.preset === 'cron'
                  ? `<input type="text" id="rtCronInput" class="gb-input gb-mono" style="margin-top:6px" value="${esc(ed.cronExpression)}" placeholder="0 9 * * 1-5" aria-label="${esc(t('dlg.routine.cronAria'))}" />`
                  : ''
              }
            </div>

            <div class="gb-setting-row" style="padding:4px 0">
              <div>
                <label for="rtQuietChk" class="gb-setting-label">${esc(t('dlg.routine.quietTitle'))}</label>
                <div class="gb-setting-sub">${esc(t('dlg.routine.quietSub'))}</div>
              </div>
              <label class="gb-switch">
                <input type="checkbox" id="rtQuietChk" ${ed.quietWhenIdle ? 'checked' : ''} />
                <span class="gb-switch-track"></span>
              </label>
            </div>

            <div class="gb-field-row">
              <span class="gb-field-label">${esc(t('dlg.routine.permissions'))}</span>
              <div class="gb-seg">
                <button type="button" class="${ed.accessMode !== 'read_only' ? 'active' : ''}" data-rt-access="standard">${esc(t('dlg.routine.accessStandard'))}</button>
                <button type="button" class="${ed.accessMode === 'read_only' ? 'active' : ''}" data-rt-access="read_only">${esc(t('dlg.routine.accessReadOnly'))}</button>
              </div>
            </div>

            <div class="gb-field-row">
              <label for="rtDoneWhenInput" class="gb-field-label">${esc(t('dlg.routine.doneWhenLabel'))}</label>
              <input type="text" id="rtDoneWhenInput" class="gb-input" placeholder="${esc(t('dlg.routine.doneWhenPlaceholder'))}" value="${esc(ed.doneWhen || '')}" maxlength="180" />
            </div>
          </div>
        </details>

        <footer class="gb-dlg-foot">
          <button type="button" class="gb-btn gb-btn-ghost" data-close-dlg="dlgRoutine">${esc(t('common.cancel'))}</button>
          <button type="submit" class="gb-btn gb-btn-primary">${esc(ed.id ? t('common.save') : t('dlg.routine.createBtn'))}</button>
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
                <strong>${esc(t('dlg.routine.needsInputTitle'))}</strong>
                <div>${esc(r.needsInputQuestion || t('dlg.routine.needsInputFallback'))}</div>
              </div>
              <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-rt-answer="${esc(r.id)}">${esc(t('dlg.routine.answerBtn'))}</button>
            </div>`
          : r.health === 'auto_paused'
            ? `<div class="gb-health-banner danger">
                <div>
                  <strong>${esc(t('dlg.routine.autoPausedTitle'))}</strong>
                  <div>${esc(r.pausedReason || t('dlg.routine.autoPausedFallback'))}</div>
                </div>
                <button type="button" class="gb-btn gb-btn-sm" data-rt-toggle="${esc(r.id)}" data-on="0">${esc(t('common.resume'))}</button>
              </div>`
            : ''
      }
      <div class="gb-setting-row" style="padding-top:0">
        <div>
          <div class="gb-setting-label">${esc(bot?.name || t('common.bot'))} · ${esc(r.scheduleText)}</div>
          ${r.nextRunAt ? `<div class="gb-setting-sub">${esc(t('dlg.routine.nextRun', { time: new Date(r.nextRunAt).toLocaleString(getLocale()) }))}</div>` : ''}
        </div>
        <label class="gb-switch"><input type="checkbox" ${r.enabled ? 'checked' : ''} data-rt-toggle="${esc(r.id)}" data-on="${r.enabled ? '1' : '0'}" /><span class="gb-switch-track"></span></label>
      </div>
      <div style="font-size:13.5px;padding:11px 13px;border-radius:12px;background:var(--bg-card);border:1px solid var(--border-subtle);color:var(--text-1)">${esc(r.prompt)}</div>
      ${
        r.triggerType === 'webhook'
          ? `<div class="gb-stack" style="gap:6px">
              <div class="gb-copy-box" data-copy-val="${esc(webhookUrl)}"><span class="gb-copy-val gb-mono">${esc(webhookUrl)}</span><span>${esc(t('dlg.routine.copyUrl'))}</span></div>
              <div style="display:flex;gap:6px;align-items:center">
                <div class="gb-copy-box" style="flex:1" data-copy-val="${esc(r.webhookKey)}"><span class="gb-copy-val gb-mono">Bearer ${esc(r.webhookKey)}</span><span>${esc(t('dlg.routine.copyKey'))}</span></div>
                <button type="button" class="gb-btn gb-btn-sm" data-rt-rotate="${esc(r.id)}" title="${esc(t('dlg.routine.rotateTitle'))}">${iconSvg('refresh', 12)}<span>${esc(t('dlg.routine.rotateBtn'))}</span></button>
              </div>
            </div>`
          : ''
      }
      ${
        r.history?.length
          ? `<div>
              <span class="gb-sec-title" style="margin-bottom:6px">${esc(t('dlg.routine.recentRuns'))}</span>
              <div class="gb-list-stack">${r.history
                .slice(0, 5)
                .map(
                  (h) =>
                    `<div class="gb-item-row"><span class="gb-run-pill ${h.status === 'succeeded_quiet' ? 'succeeded' : h.status}">${esc(h.status === 'succeeded_quiet' ? t('dlg.routine.statusQuiet') : h.status)}</span><span class="gb-item-sub" style="flex:1">${esc(h.summary || h.error || relTime(h.timestamp))}</span></div>`
                )
                .join('')}</div>
            </div>`
          : ''
      }
      <footer class="gb-dlg-foot" style="justify-content:space-between">
        <button type="button" class="gb-btn-danger-link" data-rt-del="${esc(r.id)}">${esc(t('common.delete'))}</button>
        <div style="display:flex;gap:6px">
          <button type="button" class="gb-btn gb-btn-sm" data-rt-edit="${esc(r.id)}">${esc(t('common.edit'))}</button>
          <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-rt-test="${esc(r.id)}">${esc(t('dlg.routine.runNow'))}</button>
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
      <div class="gb-seg" role="tablist" aria-label="${esc(t('dlg.routinesHub.viewAria'))}">
        <button type="button" class="${tab === 'list' ? 'active' : ''}" data-hub-tab="list">${esc(t('dlg.routinesHub.allTab', { count: routines.length }))}</button>
        <button type="button" class="${tab === 'timeline' ? 'active' : ''}" data-hub-tab="timeline">${esc(t('dlg.routinesHub.next7Days'))}</button>
      </div>
      <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-open-rt-editor="1">${esc(t('dlg.routinesHub.newBtn'))}</button>
    </div>
  `;

  if (tab === 'timeline') {
    const tl = ui.routinesTimeline;
    const days = tl?.days || [];
    body.innerHTML = `
      ${headerBar}
      ${
        !tl
          ? `<p class="gb-muted-copy">${esc(t('dlg.routinesHub.loading7Days'))}</p>`
          : days.length === 0
            ? `<p class="gb-muted-copy">${esc(t('dlg.routinesHub.nothing7Days'))}</p>`
            : `<div class="gb-stack" style="gap:12px">
                ${days
                  .map(
                    (d) => `<div>
                      <span class="gb-sec-title" style="margin-bottom:6px">${esc(d.date)}</span>
                      <div class="gb-list-stack">
                        ${d.items
                          .slice(0, 10)
                          .map((it) => {
                            const tStr = new Date(it.at).toLocaleTimeString(getLocale(), {
                              hour: 'numeric',
                              minute: '2-digit'
                            });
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
        ? `<p class="gb-muted-copy">${t('dlg.routinesHub.emptyHtml')}</p>`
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
                          ? `<span class="gb-run-pill running">${esc(t('dlg.routinesHub.badgeNeedsInput'))}</span>`
                          : r.health === 'auto_paused'
                            ? `<span class="gb-run-pill failed">${esc(t('dlg.routinesHub.badgePaused'))}</span>`
                            : ''
                      }
                    </div>
                    <div class="gb-item-sub">${esc(bot?.name || t('common.bot'))} · ${esc(r.scheduleText)}</div>
                  </div>
                  <label class="gb-switch" data-stop="1"><input type="checkbox" aria-label="${esc(t('drawer.enableItemAria', { name: r.name }))}" ${r.enabled ? 'checked' : ''} data-rt-toggle="${esc(r.id)}" data-on="${r.enabled ? '1' : '0'}" /><span class="gb-switch-track"></span></label>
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
  { id: 'general', labelKey: 'settings.nav.general', icon: 'gear' },
  { id: 'safety', labelKey: 'settings.nav.safety', icon: 'shield' },
  { id: 'knowledge', labelKey: 'settings.nav.knowledge', icon: 'sparkles' },
  { id: 'advanced', labelKey: 'settings.nav.advanced', icon: 'layers' }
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

function renderSettingsDlg() {
  const s = snapshot?.settings || {};
  const rules = s.customRules || [];
  const shared = snapshot?.sharedMemory || [];
  const audit = snapshot?.auditLog || [];
  const resolvedTz = snapshot?.timezoneResolved || 'UTC';
  const curTz = s.timezone || 'auto';
  const curAppearance = s.appearance || 'system';
  const curLanguage = s.language || getLanguagePref() || 'auto';
  const detectedLangName = getLanguageNativeName(resolveLanguage('auto'));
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
      'Europe/Moscow',
      'Asia/Tokyo',
      'Asia/Singapore'
    ])
  );

  const nav = $('settingsNav');
  if (nav) {
    nav.innerHTML = SETTINGS_NAV_ITEMS.map(
      (it) =>
        `<button type="button" class="gb-settings-nav-btn ${tab === it.id ? 'active' : ''}" data-settings-tab="${it.id}" aria-current="${tab === it.id ? 'page' : 'false'}">${settingsNavIcon(it.icon)}<span>${esc(t(it.labelKey))}</span></button>`
    ).join('');
  }

  const activeItem = SETTINGS_NAV_ITEMS.find((it) => it.id === tab) || SETTINGS_NAV_ITEMS[0];
  if ($('dlgSettingsTitle')) $('dlgSettingsTitle').textContent = t(activeItem.labelKey);

  let bodyHtml = '';

  if (tab === 'general') {
    bodyHtml = `
      <div class="gb-panel-section">
        <span class="gb-sec-title">${esc(t('settings.appearance'))}</span>
        <div class="gb-nav-group">
          <div class="gb-nav-row">
            <label for="selAppearance">${esc(t('settings.theme'))}</label>
            <select id="selAppearance" class="gb-nav-select">
              <option value="system" ${curAppearance === 'system' ? 'selected' : ''}>${esc(t('settings.theme.system'))}</option>
              <option value="light" ${curAppearance === 'light' ? 'selected' : ''}>${esc(t('settings.theme.light'))}</option>
              <option value="dark" ${curAppearance === 'dark' ? 'selected' : ''}>${esc(t('settings.theme.dark'))}</option>
            </select>
          </div>
          <div class="gb-nav-row">
            <div class="gb-nav-row-meta">
              <label for="selLanguage" class="gb-nav-row-title">${esc(t('settings.language'))}</label>
              <span class="gb-nav-row-sub">${esc(t('settings.language.sub'))}</span>
            </div>
            <select id="selLanguage" class="gb-nav-select">
              <option value="auto" ${curLanguage === 'auto' ? 'selected' : ''}>${esc(t('settings.language.auto', { lang: detectedLangName }))}</option>
              ${SUPPORTED_LANGUAGES.map(
                (code) =>
                  `<option value="${esc(code)}" ${curLanguage === code ? 'selected' : ''}>${esc(getLanguageNativeName(code))}</option>`
              ).join('')}
            </select>
          </div>
        </div>
      </div>

      <div class="gb-panel-section">
        <span class="gb-sec-title">${esc(t('settings.chatAndSchedules'))}</span>
        <div class="gb-nav-group">
          <div class="gb-nav-row">
            <div class="gb-nav-row-meta">
              <label for="chkSendWithMeta" class="gb-nav-row-title">${esc(t('settings.sendWithMeta'))}</label>
              <span class="gb-nav-row-sub">${esc(t('settings.sendWithMetaSub'))}</span>
            </div>
            <label class="gb-switch">
              <input type="checkbox" id="chkSendWithMeta" ${ui.sendWithMeta ? 'checked' : ''} />
              <span class="gb-switch-track"></span>
            </label>
          </div>
          <div class="gb-nav-row">
            <div class="gb-nav-row-meta">
              <label for="selTimezone" class="gb-nav-row-title">${esc(t('settings.timezone'))}</label>
              <span class="gb-nav-row-sub">${esc(t('settings.timezoneSub'))}</span>
            </div>
            <select id="selTimezone" class="gb-nav-select">
              ${tzChoices
                .map(
                  (tz) =>
                    `<option value="${esc(tz)}" ${curTz === tz ? 'selected' : ''}>${tz === 'auto' ? esc(t('settings.timezoneAuto', { tz: resolvedTz })) : esc(tz)}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>
      </div>

      <div class="gb-panel-section">
        <span class="gb-sec-title">${esc(t('settings.shortcuts'))}</span>
        <div class="gb-nav-group">
          <button type="button" class="gb-nav-row" id="btnOpenShortcuts">
            <span class="gb-nav-row-title">${esc(t('settings.keyboardShortcuts'))}</span>
            <span class="gb-nav-val">⌘ /</span>
          </button>
        </div>
      </div>
      ${
        window.__STUDIO_COOKIE_AUTH__
          ? `<div class="gb-panel-section">
              <span class="gb-sec-title">${esc(t('settings.session'))}</span>
              <div class="gb-nav-group">
                <div class="gb-nav-row">
                  <div class="gb-nav-row-meta">
                    <span class="gb-nav-row-title">${esc(t('settings.browserSession'))}</span>
                    <span class="gb-nav-row-sub">${esc(t('settings.browserSessionSub'))}</span>
                  </div>
                  <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnStudioSignOut">${esc(t('common.signOut'))}</button>
                </div>
              </div>
            </div>`
          : ''
      }
    `;
  } else if (tab === 'safety') {
    bodyHtml = `
      <div class="gb-panel-section">
        <span class="gb-sec-title">${esc(t('settings.approvals'))}</span>
        <div class="gb-nav-group">
          <div class="gb-nav-row">
            <div class="gb-nav-row-meta">
              <label for="chkAutoReview" class="gb-nav-row-title">${esc(t('settings.autoReview'))}</label>
              <span class="gb-nav-row-sub">${esc(t('settings.autoReviewSub'))}</span>
            </div>
            <label class="gb-switch">
              <input type="checkbox" id="chkAutoReview" ${s.autoReview !== false ? 'checked' : ''} />
              <span class="gb-switch-track"></span>
            </label>
          </div>
        </div>
      </div>

      <div class="gb-panel-section">
        <span class="gb-sec-title">${esc(t('settings.customRules', { count: rules.length }))}</span>
        ${
          rules.length
            ? `<div class="gb-list-stack">${rules
                .map((r) => {
                  const scopedBot = r.botId ? getBot(r.botId) : null;
                  return `<div class="gb-item-row">
                    <span class="gb-item-title">${esc(r.action === 'allow' ? t('settings.ruleAllowPrefix') : t('settings.ruleAskPrefix'))}${esc(r.description)}${scopedBot ? ` (${esc(scopedBot.name)})` : ''}</span>
                    <button type="button" class="gb-btn-danger-link" data-del-rule="${esc(r.id)}">${esc(t('common.remove'))}</button>
                  </div>`;
                })
                .join('')}</div>`
            : `<p class="gb-muted-copy">${esc(t('settings.customRulesEmpty'))}</p>`
        }
        <form id="formAddRule" style="display:flex;gap:6px;margin-top:4px">
          <label for="newRuleDesc" class="visually-hidden">${esc(t('settings.ruleDescLabel'))}</label>
          <input type="text" id="newRuleDesc" class="gb-input" placeholder="${esc(t('settings.ruleDescPlaceholder'))}" required />
          <label for="newRuleAction" class="visually-hidden">${esc(t('settings.ruleActionLabel'))}</label>
          <select id="newRuleAction" class="gb-select" style="width:auto">
            <option value="ask">${esc(t('settings.ruleAction.ask'))}</option>
            <option value="allow">${esc(t('settings.ruleAction.allow'))}</option>
          </select>
          <button type="submit" class="gb-btn gb-btn-primary gb-btn-sm">${esc(t('common.add'))}</button>
        </form>
      </div>

      ${
        audit.length
          ? `<div class="gb-panel-section">
              <span class="gb-sec-title">${esc(t('settings.recentSafetyChecks'))}</span>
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
        <span class="gb-sec-title">${esc(t('settings.sharedAcrossBots', { count: shared.length }))}</span>
        ${
          shared.length
            ? `<div class="gb-list-stack">${shared
                .map(
                  (sm) => `<div class="gb-item-row">
                    <span class="gb-item-sub" style="white-space:normal;color:var(--text-1);flex:1">${esc(sm.content)}</span>
                    <button type="button" class="gb-btn-danger-link" data-del-shared="${esc(sm.id)}">${esc(t('common.remove'))}</button>
                  </div>`
                )
                .join('')}</div>`
            : `<p class="gb-muted-copy">${esc(t('settings.sharedEmpty'))}</p>`
        }
        <form id="formAddSharedMem" class="gb-select-row" style="margin-top:4px">
          <label for="newSharedMemInput" class="visually-hidden">${esc(t('settings.sharedLabel'))}</label>
          <input type="text" id="newSharedMemInput" class="gb-input" placeholder="${esc(t('settings.sharedPlaceholder'))}" required />
          <button type="submit" class="gb-btn gb-btn-sm">${esc(t('common.add'))}</button>
        </form>
      </div>

      <form id="formEveryBotRules" class="gb-panel-section">
        <label for="txtEveryBotRules" class="gb-sec-title">${esc(t('settings.everyBotRules'))}</label>
        <textarea id="txtEveryBotRules" class="gb-textarea" rows="3" placeholder="${esc(t('settings.everyBotRulesPlaceholder'))}">${esc(s.everyBotRules || '')}</textarea>
        <div style="display:flex;justify-content:flex-end">
          <button type="submit" class="gb-btn gb-btn-sm">${esc(t('settings.saveGuidelines'))}</button>
        </div>
      </form>
    `;
  } else {
    const isAdv = s.interfaceMode === 'advanced';
    bodyHtml = `
      <div class="gb-panel-section">
        <span class="gb-sec-title">${esc(t('settings.interface'))}</span>
        <div class="gb-nav-group">
          <div class="gb-nav-row">
            <div class="gb-nav-row-meta">
              <label for="chkAdvancedMode" class="gb-nav-row-title">${esc(t('settings.advancedMode'))}</label>
              <span class="gb-nav-row-sub">${esc(t('settings.advancedModeSub'))}</span>
            </div>
            <label class="gb-switch">
              <input type="checkbox" id="chkAdvancedMode" ${isAdv ? 'checked' : ''} />
              <span class="gb-switch-track"></span>
            </label>
          </div>
        </div>
      </div>

      <div class="gb-panel-section">
        <span class="gb-sec-title">${esc(t('settings.teamAndAutomation'))}</span>
        <div class="gb-nav-group">
          <button type="button" class="gb-nav-row" id="btnSettingsOpenRoutines">
            <div class="gb-nav-row-meta">
              <span class="gb-nav-row-title">${esc(t('common.schedules'))}</span>
              <span class="gb-nav-row-sub">${esc(t('settings.schedulesSub'))}</span>
            </div>
            <span class="gb-nav-val">${(snapshot?.routines || []).length}</span>
          </button>
          <button type="button" class="gb-nav-row" id="btnSettingsOpenPackage">
            <div class="gb-nav-row-meta">
              <span class="gb-nav-row-title">${esc(t('settings.shareImportTitle'))}</span>
              <span class="gb-nav-row-sub">${esc(t('settings.shareImportSub'))}</span>
            </div>
            <span class="gb-nav-val">${esc(t('common.open'))}</span>
          </button>
        </div>
      </div>
    `;
  }

  $('dlgSettingsBody').innerHTML = bodyHtml;
}

function openShortcutsDlg() {
  const rows = [
    ['⌘ K', t('shortcuts.search')],
    ['⌘ F', t('shortcuts.findInChat')],
    ['⌘ N', t('shortcuts.createBot')],
    ['⌘ T', t('shortcuts.newTopic')],
    ['⇧ ⌘ N', t('shortcuts.newGroup')],
    ['⌘ B', t('shortcuts.toggleSidebar')],
    ['⌘ R', t('shortcuts.schedules')],
    ['⌘ ⇧ I', t('shortcuts.toggleDetails')],
    ['⌘ ,', t('shortcuts.settings')],
    ['⌘ [ / ]', t('shortcuts.prevNextChat')]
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
  if (c?.kind === 'oauth_cli') return c.connected ? t('connectors.cliConnected') : t('connectors.cliSignIn');
  if (c?.kind === 'mcp' || c?.kind === 'plugin_mcp')
    return c.connected ? t('connectors.mcpConnected') : t('connectors.mcpDisabled');
  return c?.connected ? t('common.connected') : t('common.disabled');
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
    btn.title =
      connectedCount > 0 ? t('sidebar.connectorsConnectedTitle', { count: connectedCount }) : t('sidebar.connectorsTitle');
    btn.setAttribute(
      'aria-label',
      connectedCount > 0 ? t('sidebar.connectorsConnectedAria', { count: connectedCount }) : t('common.connectors')
    );
  }
}

function renderConnectorsMenu() {
  const menu = $('connectorsMenu');
  if (!menu) return;
  const list = Array.isArray(snapshot?.connectors) ? snapshot.connectors : [];
  const connected = list.filter((c) => c.connected);
  const needsAuth = list.filter((c) => !c.connected && c.status === 'needs_auth');
  const disabled = list.filter((c) => c.status === 'disabled');

  const renderRow = (c) => {
    const sub = connectorKindLabel(c);
    const statusCls = c.connected ? 'is-connected' : c.status === 'needs_auth' ? 'is-pending' : 'is-disabled';
    let rightHtml = '';
    if (c.connected) {
      rightHtml = `<span class="gb-conn-pill is-connected"><span class="gb-conn-status-dot"></span>${esc(t('common.connected'))}</span>`;
    } else if (c.status === 'needs_auth') {
      rightHtml = `<button type="button" class="gb-btn gb-btn-sm gb-conn-act-btn" data-plugin-auth="${esc(c.name)}">${esc(t('common.signIn'))}</button>`;
    } else if (c.canToggle) {
      rightHtml = `<button type="button" class="gb-btn gb-btn-sm gb-conn-act-btn" data-conn-enable="${esc(c.name)}" data-conn-id="${esc(c.id)}" data-conn-kind="${esc(c.kind)}">${esc(t('common.enable'))}</button>`;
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
        <span class="gb-conn-title">${esc(t('common.connectors'))}</span>
        ${connected.length ? `<span class="gb-pill-count">${connected.length}</span>` : ''}
      </div>
      <button type="button" class="gb-mini-btn ${ui.connectorsLoading ? 'is-spinning' : ''}" id="btnRefreshConnectors" title="${esc(t('connectors.refreshTitle'))}" aria-label="${esc(t('connectors.refreshTitle'))}">
        ${iconSvg('refresh', 12)}
      </button>
    </div>
    <div class="gb-conn-note">${esc(t('connectors.note'))}</div>
    <div class="gb-conn-list">
      ${
        connected.length
          ? `<div class="gb-menu-heading">${esc(t('common.connected'))}</div>${connected.map(renderRow).join('')}`
          : `<div class="gb-conn-empty">${esc(t('connectors.empty'))}</div>`
      }
      ${
        needsAuth.length
          ? `<div class="gb-menu-sep"></div><div class="gb-menu-heading">${esc(t('connectors.needsSignInHeading'))}</div>${needsAuth.map(renderRow).join('')}`
          : ''
      }
      ${
        disabled.length
          ? `<div class="gb-menu-sep"></div><div class="gb-menu-heading">${esc(t('common.disabled'))}</div>${disabled.map(renderRow).join('')}`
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
    if (!silent) showToast(err.message || t('connectors.refreshFailed'));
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
      const tag =
        [b.pinned ? t('drawer.pinned') : '', sec?.name || '', b.label || ''].filter(Boolean).join(' · ') ||
        t('common.bot');
      items.push({ title: b.name, sub: tag, fn: () => selectThread(b.id) });
    }
    for (const st of b.subthreads || []) {
      if (q && st.title.toLowerCase().includes(q)) {
        items.push({ title: `${b.name} #${st.title}`, sub: t('dlg.palette.topic'), fn: () => selectThread(st.id) });
      }
    }
  }
  for (const g of getGroups()) {
    if (!q || g.name.toLowerCase().includes(q)) {
      items.push({
        title: g.name,
        sub: g.pinned ? t('dlg.palette.pinnedGroup') : t('common.group'),
        fn: () => selectThread(g.id)
      });
    }
  }
  for (const sk of snapshot?.skills || []) {
    if (q && (sk.title.toLowerCase().includes(q) || sk.slug.toLowerCase().includes(q))) {
      items.push({
        title: sk.title,
        sub: t('dlg.palette.skill'),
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
      items.push({ title: rt.name, sub: t('dlg.palette.schedule'), fn: () => openRoutineDlg(rt.id) });
    }
  }
  if (!q) {
    items.push({ title: t('sidebar.createBot'), sub: '⌘N', fn: () => openCreateBotDlg() });
    items.push({ title: t('sidebar.templates'), sub: t('dlg.palette.ready'), fn: () => openTemplatesDlg() });
    items.push({ title: t('dlg.section.newTitle'), sub: t('dlg.palette.organize'), fn: () => openSectionDlg() });
    if (getBots().length >= 2) items.push({ title: t('dlg.group.title'), sub: '⇧⌘N', fn: () => openNewGroupDlg() });
    items.push({ title: t('common.schedules'), sub: '⌘R', fn: () => openRoutinesHubDlg() });
    items.push({ title: t('settings.shareImportTitle'), sub: t('dlg.palette.playbook'), fn: () => openPackageDlg() });
    items.push({ title: t('common.connectors'), sub: 'Antigravity', fn: () => openConnectorsMenu() });
    items.push({ title: t('common.settings'), sub: '⌘,', fn: () => openSettingsDlg() });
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
    : `<div class="gb-sidebar-empty">${esc(t('dlg.palette.noMatches'))}</div>`;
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
    { label: t('dlg.section.newTitle'), icon: 'folder', fn: () => openSectionDlg() },
    { label: t('sidebar.createBot'), icon: 'plus', fn: () => openCreateBotDlg() },
    { label: t('sidebar.templates'), icon: 'sparkles', fn: () => openTemplatesDlg() }
  ];
  if (getBots().length >= 2) {
    items.push({ label: t('dlg.group.title'), icon: 'layers', fn: () => openNewGroupDlg() });
  }
  if (sections.length) {
    items.push({ sep: true });
    items.push({ heading: t('dlg.section.editTitle') });
    for (const sec of sections) {
      items.push({
        label: sec.name,
        icon: 'edit',
        fn: () => openSectionDlg({ id: sec.id })
      });
    }
    items.push({ sep: true });
    items.push({ heading: t('ctx.deleteSection') });
    for (const sec of sections) {
      items.push({
        label: sec.name,
        icon: 'trash',
        danger: true,
        fn: () =>
          confirmAction(t('confirm.deleteNamed', { name: sec.name }), t('confirm.deleteSectionMsg'), () =>
            api('/api/sections/delete', { sectionId: sec.id }).then(() => showToast(t('toast.sectionDeleted')))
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
    { label: t('ctx.createBotHere'), icon: 'plus', fn: () => openCreateBotDlg({ sectionId: sec.id }) },
    { label: t('dlg.section.newTitle'), icon: 'folder', fn: () => openSectionDlg() },
    { label: t('dlg.section.editTitle'), icon: 'edit', fn: () => openSectionDlg({ id: sec.id }) }
  ];
  if (secIdx > 0) {
    items.push({
      label: t('ctx.moveUp'),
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
      label: t('ctx.moveDown'),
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
    label: t('ctx.deleteSection'),
    icon: 'trash',
    danger: true,
    fn: () =>
      confirmAction(t('confirm.deleteNamed', { name: sec.name }), t('confirm.deleteSectionMsg'), () =>
        api('/api/sections/delete', { sectionId: sec.id }).then(() => showToast(t('toast.sectionDeleted')))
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
      label: t('dlg.topic.renameTitle'),
      icon: 'edit',
      fn: () => openSubthreadDlg({ botId: resolved.bot.id, subthreadId: st.id })
    });
    items.push({
      label: t('chat.menu.clearMessages'),
      icon: 'refresh',
      fn: () => api('/api/messages/clear', { threadId: st.id }).then(() => showToast(t('toast.messagesCleared')))
    });
    items.push({ sep: true });
    items.push({
      label: t('chat.menu.deleteTopic'),
      icon: 'trash',
      danger: true,
      fn: () =>
        confirmAction(t('confirm.deleteNamed', { name: st.title }), t('confirm.deleteTopicMsg'), () =>
          api('/api/subthreads/delete', { subthreadId: st.id }).then(() => {
            if (ui.selectedId === st.id) selectThread(resolved.bot.id);
            showToast(t('toast.topicDeleted'));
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
      items.push({ label: t('ctx.watchComputer'), icon: 'monitor', fn: () => openComputerWindow(b.id) });
    }
    items.push({
      label: b.pinned ? t('common.unpin') : t('chat.menu.pinToTop'),
      icon: b.pinned ? 'pinFilled' : 'pin',
      fn: () => api('/api/bots/upsert', { id: b.id, pinned: !b.pinned })
    });
    items.push({ label: t('ctx.newTopicDots'), icon: 'plus', fn: () => openSubthreadDlg({ botId: b.id }) });
    items.push({ label: t('ctx.editBot'), icon: 'edit', fn: () => openEditBotDlg(b.id) });
    items.push({
      label: t('common.rename'),
      icon: 'edit',
      fn: () => {
        ui.renamingId = b.id;
        renderSidebar(true);
      }
    });
    items.push({
      label: b.unreadCount > 0 ? t('ctx.markRead') : t('ctx.markUnread'),
      icon: 'check',
      fn: () => api(b.unreadCount > 0 ? '/api/threads/mark-read' : '/api/threads/mark-unread', { threadId: b.id })
    });
    items.push({ sep: true });
    items.push({ heading: t('ctx.moveToSection') });
    if (b.sectionId) {
      items.push({
        label: t('ctx.noSection'),
        icon: 'close',
        fn: () =>
          api('/api/bots/upsert', { id: b.id, sectionId: null }).then(() => showToast(t('toast.removedFromSection')))
      });
    }
    for (const sec of sections) {
      items.push({
        label: sec.name,
        icon: b.sectionId === sec.id ? 'check' : 'folder',
        fn: () =>
          api('/api/bots/upsert', { id: b.id, sectionId: sec.id }).then(() =>
            showToast(t('toast.movedToSection', { name: sec.name }))
          )
      });
    }
    items.push({
      label: t('ctx.newSectionDots'),
      icon: 'plus',
      fn: () =>
        openSectionDlg({
          onSaved: (sec) =>
            api('/api/bots/upsert', { id: b.id, sectionId: sec.id }).then(() =>
              showToast(t('toast.movedToSection', { name: sec.name }))
            )
        })
    });
    items.push({ sep: true });
    items.push({
      label: b.hidden ? t('ctx.showInList') : t('common.hide'),
      icon: 'eyeOff',
      fn: () => api('/api/bots/upsert', { id: b.id, hidden: !b.hidden })
    });
    items.push({
      label: t('common.delete'),
      icon: 'trash',
      danger: true,
      fn: () =>
        confirmAction(t('confirm.deleteBotTitle', { name: b.name }), t('confirm.deleteBotMsg'), () =>
          api('/api/bots/delete', { botId: b.id })
        )
    });
  } else {
    const g = getGroup(id);
    if (!g) return;
    const sections = getSections();
    items.push({
      label: g.pinned ? t('common.unpin') : t('chat.menu.pinToTop'),
      icon: g.pinned ? 'pinFilled' : 'pin',
      fn: () => api('/api/groups/upsert', { id: g.id, pinned: !g.pinned })
    });
    items.push({
      label: t('common.rename'),
      icon: 'edit',
      fn: () => {
        ui.renamingId = g.id;
        renderSidebar(true);
      }
    });
    if (sections.length) {
      items.push({ sep: true });
      items.push({ heading: t('ctx.moveToSection') });
      if (g.sectionId) {
        items.push({
          label: t('ctx.noSection'),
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
      label: t('ctx.deleteGroup'),
      icon: 'trash',
      danger: true,
      fn: () =>
        confirmAction(t('confirm.deleteNamed', { name: g.name }), t('confirm.deleteGroupMsg'), () =>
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
    ? t('status.signInNeeded')
    : bot.status === 'working'
      ? bot.statusText || t('status.working')
      : st?.running
        ? t('common.active')
        : comp.mode === 'off'
          ? t('common.off')
          : t('common.ready');

  const browserStageHtml =
    frameSrc || st?.running
      ? `<div class="gb-cwin-app-frame">
        <div class="gb-cwin-browser-bar">
          <div class="gb-cwin-nav-btns">
            <button type="button" class="gb-mini-btn" data-cwin-act="back" title="${esc(t('common.back'))}" aria-label="${esc(t('common.back'))}">←</button>
            <button type="button" class="gb-mini-btn" data-cwin-act="forward" title="${esc(t('common.forward'))}" aria-label="${esc(t('common.forward'))}">→</button>
            <button type="button" class="gb-mini-btn" data-cwin-act="reload" title="${esc(t('common.reload'))}" aria-label="${esc(t('common.reload'))}">${iconSvg('refresh', 12)}</button>
          </div>
          <form id="formCompWinUrl" class="gb-cwin-urlbar">
            <label for="compWinUrlInput" class="visually-hidden">${esc(t('cwin.addressLabel'))}</label>
            <input
              type="text"
              id="compWinUrlInput"
              class="gb-cwin-url-input gb-mono"
              value="${esc(currentUrl)}"
              placeholder="${esc(t('cwin.urlPlaceholder'))}"
            />
          </form>
        </div>
        ${
          tabs.length > 1
            ? `<div class="gb-cwin-tabs" role="tablist" aria-label="${esc(t('cwin.browserTabsAria'))}">
                ${tabs
                  .map(
                    (
                      tabItem
                    ) => `<button type="button" class="gb-cwin-tab ${tabItem.active ? 'active' : ''}" data-cwin-tab="${esc(tabItem.id)}" role="tab" aria-selected="${Boolean(tabItem.active)}">
                      ${iconSvg('globe', 11)}
                      <span>${esc((tabItem.title || tabItem.url || t('cwin.tabFallback')).slice(0, 30))}</span>
                    </button>`
                  )
                  .join('')}
              </div>`
            : ''
        }
        <div class="gb-cwin-canvas-wrap" id="compWinCanvasWrap">
          ${
            frameSrc
              ? `<img id="compWinImg" src="${esc(frameSrc)}" alt="${esc(t('cwin.liveScreenAlt', { name: bot.name }))}" draggable="false" />`
              : `<div class="gb-cwin-loading">${esc(t('cwin.loadingPage'))}</div>`
          }
          <span class="gb-cwin-ripple" id="compWinRipple" hidden></span>
        </div>
      </div>`
      : `<div class="gb-cwin-empty" id="compWinEmpty">
        ${mascotSvg(bot.mascot, bot.color, 44)}
        <h3>${esc(comp.mode === 'off' ? t('cwin.computerOffTitle', { name: bot.name }) : t('cwin.browserTitle', { name: bot.name }))}</h3>
        <p>${esc(comp.mode === 'off' ? t('cwin.computerOffHint') : t('cwin.noBrowserPage'))}</p>
        ${
          comp.mode !== 'off'
            ? `<button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-cwin-launch="https://duckduckgo.com">${iconSvg('globe', 13)}<span>${esc(t('cwin.openBrowser'))}</span></button>`
            : ''
        }
      </div>`;

  const shellStageHtml = `
    <div class="gb-cwin-term" aria-label="${esc(t('cwin.shellOutputAria', { name: bot.name }))}">
      <div class="gb-cwin-term-bar">
        <span class="gb-cwin-term-dots" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="gb-cwin-term-title gb-mono">${esc(bot.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'))} — shell</span>
        ${hasRunningCmd ? `<span class="gb-cwin-term-live"><span class="gb-comp-live-dot"></span>${esc(t('cwin.running'))}</span>` : ''}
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
                            ? `<span class="gb-term-exit">${esc(t('cwin.exitCode', { code: c.exitCode }))}</span>`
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
                <div class="gb-term-muted">${esc(t('cwin.shellEmpty', { name: bot.name }))}</div>
              </div>`
        }
      </div>
    </div>
  `;

  body.innerHTML = `
    <header class="gb-cwin-head">
      <div class="gb-cwin-title-wrap">
        ${mascotSvg(bot.mascot, bot.color, 22)}
        <h2 id="dlgComputerTitle" class="gb-cwin-title">${esc(t('cwin.title', { name: bot.name }))}</h2>
        <span class="gb-cwin-status-dot ${pendingTko ? 'attention' : bot.status === 'working' || hasRunningCmd ? 'working' : ''}">${esc(statusText)}</span>
      </div>

      ${
        comp.mode !== 'off'
          ? `<div class="gb-cwin-switcher" role="tablist" aria-label="${esc(t('cwin.viewAria'))}">
              <button type="button" class="gb-cwin-switch-btn ${activeView === 'browser' ? 'active' : ''}" data-cwin-view="browser" role="tab" aria-selected="${activeView === 'browser'}">
                ${iconSvg('globe', 12)}<span>${esc(t('cwin.viewBrowser'))}</span>
              </button>
              <button type="button" class="gb-cwin-switch-btn ${activeView === 'shell' ? 'active' : ''}" data-cwin-view="shell" role="tab" aria-selected="${activeView === 'shell'}">
                ${iconSvg('terminal', 12)}<span>${esc(t('cwin.viewShell'))}</span>
                ${hasRunningCmd ? `<span class="gb-comp-live-dot"></span>` : ''}
              </button>
            </div>`
          : ''
      }

      <div class="gb-cwin-actions">
        ${
          pendingTko
            ? `<button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-resolve-tko="${esc(pendingTko.id)}" data-tko-status="completed">${esc(t('card.takeover.doneContinue'))}</button>`
            : ''
        }
        ${
          !isStandalone
            ? `<button type="button" class="gb-icon-btn" id="btnExpandComputerWin" aria-label="${esc(t('cwin.maximizeAria'))}" aria-pressed="${Boolean(ui.compWinExpanded)}" title="${esc(ui.compWinExpanded ? t('cwin.restoreSize') : t('cwin.makeBigger'))}">${iconSvg(ui.compWinExpanded ? 'collapse' : 'expand', 14)}</button>`
            : ''
        }
        ${
          !isStandalone
            ? `<button type="button" class="gb-icon-btn" id="btnCloseComputerWin" aria-label="${esc(t('cwin.closeAria'))}">${iconSvg('close', 15)}</button>`
            : ''
        }
      </div>
    </header>

    <div class="gb-cwin-stage" id="compWinStage" tabindex="0" aria-label="${esc(t('cwin.stageAria', { name: bot.name }))}">
      ${activeView === 'shell' ? shellStageHtml : browserStageHtml}
    </div>

    ${
      pendingTko && activeView === 'browser'
        ? `<footer class="gb-cwin-foot">
            <form id="formCompWinType" class="gb-cwin-typebar">
              <label for="compWinTypeInput" class="visually-hidden">${esc(t('cwin.typeLabel'))}</label>
              <input
                type="${ui.compWinMaskInput ? 'password' : 'text'}"
                id="compWinTypeInput"
                class="gb-input"
                ${ui.compWinMaskInput ? 'autocomplete="current-password"' : ''}
                placeholder="${esc(t('cwin.typePlaceholder'))}"
              />
              <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnToggleMaskCompInput">${esc(ui.compWinMaskInput ? t('common.show') : t('cwin.mask'))}</button>
              <button type="submit" class="gb-btn gb-btn-primary gb-btn-sm">${esc(t('common.send'))}</button>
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
      fp.error = err?.message || t('preview.couldNotOpen');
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
  const langInfo = typeof detectCodeLang === 'function' ? detectCodeLang(file.ext, file.name) : { label: t('common.code') };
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
  const lineCountLabel = `${tPlural('plural.line', rendered.lineCount)}${file.truncated ? t('preview.truncated') : ''}`;
  return {
    highlightStart: rendered.highlightStart,
    html: `
      <div class="gb-preview-subbar">
        <div class="gb-preview-subbar-left">
          <span class="gb-preview-meta-pill">${esc(langInfo.label)}</span>
          <span class="gb-preview-meta-txt">${esc(lineCountLabel)}</span>
        </div>
        <div class="gb-preview-subbar-right">
          <div class="gb-preview-find">
            <input type="search" id="previewCodeFind" class="gb-preview-find-input" value="${esc(fp.codeQuery)}" placeholder="${esc(t('preview.findPlaceholder'))}" aria-label="${esc(t('preview.findAria'))}" />
            <span class="gb-preview-find-count" id="previewCodeFindCount">${fp.codeQuery ? esc(tPlural('plural.match', rendered.matchCount)) : ''}</span>
          </div>
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm ${fp.wrap ? 'active' : ''}" id="btnPreviewWrap" aria-pressed="${Boolean(fp.wrap)}" title="${esc(t('preview.wrapTitle'))}">${esc(t('preview.wrap'))}</button>
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnPreviewCopy">${iconSvg('copy', 13)}<span>${esc(t('common.copy'))}</span></button>
          <a class="gb-btn gb-btn-ghost gb-btn-sm" href="${esc(dlUrl)}" download="${esc(file.name)}" title="${esc(t('preview.downloadTitle'))}">${iconSvg('download', 13)}<span>${esc(t('common.download'))}</span></a>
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
    countEl.textContent = fp.codeQuery ? tPlural('plural.match', rendered.matchCount) : '';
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
    : `<tr><td colspan="${header.length + 1}" class="gb-csv-empty">${esc(t('preview.noMatchingRows'))}</td></tr>`;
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
      ? t('preview.rowsOfTotal', { shown: shownRows, total: totalRows })
      : t('preview.rowsAndCols', {
          rows: tPlural('plural.row', totalRows),
          cols: tPlural('plural.col', (rows[0] || []).length)
        });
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
        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-json-toggle="expand">${esc(t('preview.expandAll'))}</button>
        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-json-toggle="collapse">${esc(t('preview.collapse'))}</button>
        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnPreviewCopyJson">${iconSvg('copy', 13)}<span>${esc(t('preview.copyFormatted'))}</span></button>
        <a class="gb-btn gb-btn-ghost gb-btn-sm" href="${esc(dlUrl)}" download="${esc(file.name)}">${iconSvg('download', 13)}<span>${esc(t('common.download'))}</span></a>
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
    t('common.preview');
  const absPath = file?.absPath || fp.rawPath || '';
  const canBack = fp.index > 0;
  const hasSourceToggle = file && ['html', 'svg', 'markdown', 'csv', 'json'].includes(file.kind);
  const dlUrl = file?.absPath ? buildDownloadArtifactUrl(file.absPath) : '';

  let stageHtml = '';
  let scrollLineTarget = 0;

  if (fp.loading) {
    stageHtml = `<div class="gb-preview-empty"><span class="gb-spinner" aria-hidden="true"></span><span>${esc(t('preview.opening', { name: title }))}</span></div>`;
  } else if (fp.error) {
    stageHtml = `
      <div class="gb-preview-empty">
        <p class="gb-preview-err">${esc(fp.error)}</p>
        <p class="gb-muted-copy gb-mono" style="word-break:break-all;margin:0">${esc(absPath)}</p>
      </div>
    `;
  } else if (!file) {
    stageHtml = `<div class="gb-preview-empty"><span>${esc(t('preview.noFileSelected'))}</span></div>`;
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
          <div class="gb-cwin-switcher" role="group" aria-label="${esc(t('preview.viewportAria'))}">
            <button type="button" class="gb-cwin-switch-btn ${vp === 'full' ? 'active' : ''}" data-html-vp="full">${esc(t('preview.vpFull'))}</button>
            <button type="button" class="gb-cwin-switch-btn ${vp === 'tablet' ? 'active' : ''}" data-html-vp="tablet">${esc(t('preview.vpTablet'))}</button>
            <button type="button" class="gb-cwin-switch-btn ${vp === 'mobile' ? 'active' : ''}" data-html-vp="mobile">${esc(t('preview.vpMobile'))}</button>
          </div>
        </div>
        <div class="gb-preview-subbar-right">
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnPreviewReload" title="${esc(t('preview.reloadTitle'))}">${esc(t('common.reload'))}</button>
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnPreviewCopy">${iconSvg('copy', 13)}<span>${esc(t('preview.copyCode'))}</span></button>
          <a class="gb-btn gb-btn-ghost gb-btn-sm" href="${esc(dlUrl)}" download="${esc(file.name)}">${iconSvg('download', 13)}<span>${esc(t('common.download'))}</span></a>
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
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-img-zoom="-25" aria-label="${esc(t('preview.zoomOutAria'))}">−</button>
          <span class="gb-preview-meta-txt" style="min-width:40px;text-align:center">${zoom}%</span>
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-img-zoom="25" aria-label="${esc(t('preview.zoomInAria'))}">+</button>
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-img-zoom="fit">${esc(t('preview.fit'))}</button>
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm ${fp.imgGrid ? 'active' : ''}" id="btnPreviewImgGrid" aria-pressed="${Boolean(fp.imgGrid)}">${esc(t('preview.grid'))}</button>
          ${file.kind === 'svg' ? `<button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnPreviewCopy">${iconSvg('copy', 13)}<span>${esc(t('preview.copySvg'))}</span></button>` : ''}
          <a class="gb-btn gb-btn-ghost gb-btn-sm" href="${esc(dlUrl)}" download="${esc(file.name)}">${iconSvg('download', 13)}<span>${esc(t('common.download'))}</span></a>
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
          <a class="gb-btn gb-btn-ghost gb-btn-sm" href="${esc(dlUrl)}" download="${esc(file.name)}">${iconSvg('download', 13)}<span>${esc(t('common.download'))}</span></a>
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
          <a class="gb-btn gb-btn-ghost gb-btn-sm" href="${esc(dlUrl)}" download="${esc(file.name)}">${iconSvg('download', 13)}<span>${esc(t('common.download'))}</span></a>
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
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnPreviewCopy">${iconSvg('copy', 13)}<span>${esc(t('common.copy'))}</span></button>
          <a class="gb-btn gb-btn-ghost gb-btn-sm" href="${esc(dlUrl)}" download="${esc(file.name)}">${iconSvg('download', 13)}<span>${esc(t('common.download'))}</span></a>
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
          <span class="gb-preview-meta-txt" id="previewCsvMeta">${esc(
            fp.csvQuery
              ? t('preview.rowsOfTotal', { shown: shownRows, total: totalRows })
              : t('preview.rowsAndCols', {
                  rows: tPlural('plural.row', totalRows),
                  cols: tPlural('plural.col', header.length)
                })
          )}</span>
        </div>
        <div class="gb-preview-subbar-right">
          <div class="gb-preview-find">
            <input type="search" id="previewCsvFilter" class="gb-preview-find-input" value="${esc(fp.csvQuery)}" placeholder="${esc(t('preview.filterRowsPlaceholder'))}" aria-label="${esc(t('preview.filterRowsAria'))}" />
          </div>
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnPreviewCopy">${iconSvg('copy', 13)}<span>${esc(t('common.copy'))}</span></button>
          <a class="gb-btn gb-btn-ghost gb-btn-sm" href="${esc(dlUrl)}" download="${esc(file.name)}">${iconSvg('download', 13)}<span>${esc(t('common.download'))}</span></a>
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
        <a class="gb-btn gb-btn-primary gb-btn-sm" href="${esc(dlUrl)}" download="${esc(file.name)}">${iconSvg('download', 13)}<span>${esc(t('preview.downloadFile'))}</span></a>
      </div>
    `;
  }

  body.innerHTML = `
    <header class="gb-preview-head">
      <div class="gb-preview-head-left">
        ${
          canBack
            ? `<button type="button" class="gb-icon-btn" id="btnPreviewBack" aria-label="${esc(t('common.back'))}" title="${esc(t('common.back'))}">${iconSvg('chevronLeft', 15)}</button>`
            : ''
        }
        <h2 id="dlgFilePreviewTitle" class="gb-preview-title" title="${esc(absPath)}">${esc(title)}</h2>
      </div>
      <div class="gb-preview-actions">
        ${
          hasSourceToggle
            ? `<div class="gb-cwin-switcher" role="tablist" aria-label="${esc(t('preview.modeAria'))}">
                <button type="button" class="gb-cwin-switch-btn ${fp.viewMode !== 'source' ? 'active' : ''}" data-preview-view="demo" role="tab" aria-selected="${fp.viewMode !== 'source'}">${esc(t('common.preview'))}</button>
                <button type="button" class="gb-cwin-switch-btn ${fp.viewMode === 'source' ? 'active' : ''}" data-preview-view="source" role="tab" aria-selected="${fp.viewMode === 'source'}">${esc(t('common.code'))}</button>
              </div>`
            : ''
        }
        <button type="button" class="gb-icon-btn" id="btnCloseFilePreview" aria-label="${esc(t('preview.closeAria'))}" title="${esc(t('common.close'))}">${iconSvg('close', 15)}</button>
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
