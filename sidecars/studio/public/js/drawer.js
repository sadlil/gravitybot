// Clean, Resizable Bot Details Panel (Overview · Computer · Memory · Library — matching calm grouped card aesthetic).

function formatFileSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function ensureComputerFilesLoaded(bot, forceReload = false) {
  if (!bot) return;
  const scope = ui.compScope === 'shared' ? 'shared' : 'bot';
  const subpath = ui.compSubpath || '';
  const cacheKey = `${bot.id}:${scope}:${subpath}:${snapshot?.version || 0}`;
  if (!forceReload && (ui.compFilesKey === cacheKey || ui.compFilesFetching === cacheKey)) return;
  ui.compFilesFetching = cacheKey;
  api(
    `/api/computer/files?botId=${encodeURIComponent(bot.id)}&scope=${encodeURIComponent(scope)}&subpath=${encodeURIComponent(subpath)}`
  )
    .then((res) => {
      ui.compFiles = res;
      ui.compFilesKey = cacheKey;
      renderDrawer(true);
    })
    .catch(() => {})
    .finally(() => {
      if (ui.compFilesFetching === cacheKey) ui.compFilesFetching = '';
    });
}

function ensurePromptPreviewLoaded(bot) {
  if (!bot) return;
  const isAdvanced = snapshot?.settings?.interfaceMode === 'advanced';
  if (!isAdvanced) return;
  const cacheKey = `${bot.id}:${snapshot?.version || 0}`;
  if (ui.promptPreviewKey === cacheKey || ui.promptPreviewFetching === cacheKey) return;
  ui.promptPreviewFetching = cacheKey;
  api(`/api/bots/prompt-preview?botId=${encodeURIComponent(bot.id)}`)
    .then((res) => {
      ui.promptPreview = res.preview || null;
      ui.promptPreviewKey = cacheKey;
      renderDrawer(true);
    })
    .catch(() => {})
    .finally(() => {
      if (ui.promptPreviewFetching === cacheKey) ui.promptPreviewFetching = '';
    });
}

function renderGroupDrawer(g) {
  const members = (g.memberIds || []).map(getBot).filter(Boolean);
  const available = getBots().filter((b) => !g.memberIds.includes(b.id));
  const sections = getSections();
  const pausedSet = new Set(g.pausedBotIds || []);
  const mode = g.responderMode || 'everyone';

  return `
    <div class="gb-drawer-hero">
      ${renderAvatar(g, 'group', 56)}
      <input type="text" class="gb-hero-name" id="drawerGroupName" dir="auto" value="${esc(g.name)}" aria-label="${esc(t('dlg.group.nameLabel'))}" />
      <div class="gb-hero-role">${esc(tPlural('plural.bot', members.length))}</div>
    </div>

    <div class="gb-panel-section">
      <span class="gb-sec-title">${esc(t('drawer.groupSettings'))}</span>
      <div class="gb-nav-group">
        <div class="gb-nav-row">
          <span>${esc(t('drawer.pinned'))}</span>
          <label class="gb-switch">
            <input type="checkbox" id="chkDrawerPinGroup" ${g.pinned ? 'checked' : ''} aria-label="${esc(t('drawer.pinGroupAria'))}" />
            <span class="gb-switch-track"></span>
          </label>
        </div>
        <div class="gb-nav-row">
          <label for="drawerGroupMode">${esc(t('drawer.whoReplies'))}</label>
          <select id="drawerGroupMode" class="gb-nav-select">
            <option value="everyone" ${mode === 'everyone' ? 'selected' : ''}>${esc(t('drawer.mode.everyone'))}</option>
            <option value="smart" ${mode === 'smart' ? 'selected' : ''}>${esc(t('drawer.mode.smart'))}</option>
            <option value="lead" ${mode === 'lead' ? 'selected' : ''}>${esc(t('drawer.mode.lead'))}</option>
            <option value="mentions" ${mode === 'mentions' ? 'selected' : ''}>${esc(t('drawer.mode.mentions'))}</option>
          </select>
        </div>
        <div class="gb-nav-row">
          <label for="drawerGroupLead">${esc(t('drawer.lead'))}</label>
          <select id="drawerGroupLead" class="gb-nav-select">
            ${members.map((m) => `<option value="${esc(m.id)}" ${(g.leadBotId || members[0]?.id) === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
          </select>
        </div>
        <div class="gb-nav-row">
          <label for="drawerGroupSection">${esc(t('drawer.section'))}</label>
          <select id="drawerGroupSection" class="gb-nav-select">
            <option value="">${esc(t('common.none'))}</option>
            ${sections.map((s) => `<option value="${esc(s.id)}" ${g.sectionId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
          </select>
        </div>
      </div>
    </div>

    <div class="gb-panel-section">
      <span class="gb-sec-title">${esc(t('drawer.members'))}</span>
      <div class="gb-list-stack">
        ${members
          .map((m) => {
            const onHold = pausedSet.has(m.id);
            const isLead = (g.leadBotId || members[0]?.id) === m.id;
            return `<div class="gb-item-row ${onHold ? 'gb-mem-row-muted' : ''}">
              <span class="gb-menu-label">
                ${mascotSvg(m.mascot, m.color, 24)}
                <span>${esc(m.name)}${isLead ? esc(t('drawer.leadSuffix')) : ''}${onHold ? esc(t('drawer.pausedSuffix')) : ''}</span>
              </span>
              <div class="gb-receipt-actions">
                <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-grp-hold="${esc(m.id)}">${esc(onHold ? t('common.resume') : t('common.pause'))}</button>
                ${members.length > 2 ? `<button type="button" class="gb-btn-danger-link" data-grp-rem="${esc(m.id)}">${esc(t('common.remove'))}</button>` : ''}
              </div>
            </div>`;
          })
          .join('')}
      </div>
      ${
        available.length && members.length < 6
          ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px">${available
              .map(
                (b) =>
                  `<button type="button" class="gb-btn gb-btn-sm" data-grp-add="${esc(b.id)}">+ ${esc(b.name)}</button>`
              )
              .join('')}</div>`
          : ''
      }
    </div>

    <form id="formGroupBulletin" class="gb-panel-section">
      <label for="drawerGroupBulletin" class="gb-sec-title">${esc(t('drawer.groupNotes'))}</label>
      <textarea id="drawerGroupBulletin" class="gb-textarea" dir="auto" rows="2" placeholder="${esc(t('drawer.groupNotesPlaceholder'))}">${esc(g.instructions || '')}</textarea>
      <div style="display:flex;justify-content:flex-end">
        <button type="submit" class="gb-btn gb-btn-sm">${esc(t('drawer.saveNotes'))}</button>
      </div>
    </form>

    <div class="gb-panel-foot-links">
      <button type="button" class="gb-btn-danger-link" id="btnDelGroup">${esc(t('ctx.deleteGroup'))}</button>
    </div>
  `;
}

function renderDrawerHero(bot, tab, comp, pendingTakeovers, unreviewedMems) {
  return `
    <div class="gb-drawer-hero" style="--av-color:${safeCssColor(bot.color)}">
      <button type="button" class="gb-hero-mascot-btn" id="btnToggleAvatarPick" title="${esc(t('drawer.changeIconColor'))}" aria-label="${esc(t('drawer.changeIconColorAria', { name: bot.name }))}" aria-expanded="${Boolean(ui.avatarPickerOpen)}">
        ${renderAvatar(bot, 'bot', 66)}
      </button>
      <div class="gb-hero-title-row">
        <input type="text" class="gb-hero-name" id="drawerBotName" dir="auto" value="${esc(bot.name)}" aria-label="${esc(t('dlg.bot.nameLabel'))}" />
        ${bot.label ? `<span class="gb-hero-role" dir="auto">· ${esc(bot.label)}</span>` : ''}
      </div>
      ${
        ui.avatarPickerOpen
          ? `<div class="gb-style-pickers" style="width:100%;margin-top:4px">
              <div class="gb-mascot-row">${MASCOTS.map((m) => `<button type="button" class="gb-mascot-choice ${bot.mascot === m ? 'active' : ''}" data-set-mascot="${m}" title="${MASCOT_LABELS[m] || m}" aria-label="${MASCOT_LABELS[m] || m}" aria-pressed="${bot.mascot === m}">${mascotSvg(m, bot.color, 26)}</button>`).join('')}</div>
              <div class="gb-color-row">${COLORS.map((c) => `<button type="button" class="gb-swatch ${bot.color === c ? 'active' : ''}" style="background:${c}" data-set-color="${c}" aria-label="${esc(t('dlg.bot.colorChoiceAria', { color: COLOR_NAMES[c] || c }))}" aria-pressed="${bot.color === c}"></button>`).join('')}</div>
            </div>`
          : ''
      }
    </div>

    <div class="gb-drawer-tabs" role="tablist" aria-label="${esc(t('chat.botDetailsAria'))}">
      <button type="button" class="gb-drawer-tab ${tab === 'overview' ? 'active' : ''}" data-drawer-tab="overview" role="tab" aria-selected="${tab === 'overview'}">${esc(t('drawer.tab.overview'))}</button>
      <button type="button" class="gb-drawer-tab ${tab === 'computer' ? 'active' : ''}" data-drawer-tab="computer" role="tab" aria-selected="${tab === 'computer'}">
        <span>${esc(t('drawer.tab.computer'))}</span>
        ${
          pendingTakeovers.length
            ? `<span class="gb-unread">${pendingTakeovers.length}</span>`
            : comp.status === 'working'
              ? `<span class="gb-comp-live-dot" aria-label="${esc(t('drawer.workingAria'))}"></span>`
              : ''
        }
      </button>
      <button type="button" class="gb-drawer-tab ${tab === 'memory' ? 'active' : ''}" data-drawer-tab="memory" role="tab" aria-selected="${tab === 'memory'}">
        <span>${esc(t('drawer.tab.memory'))}</span>
        ${unreviewedMems.length ? `<span class="gb-unread">${unreviewedMems.length}</span>` : ''}
      </button>
      <button type="button" class="gb-drawer-tab ${tab === 'library' ? 'active' : ''}" data-drawer-tab="library" role="tab" aria-selected="${tab === 'library'}">${esc(t('drawer.tab.library'))}</button>
    </div>
  `;
}

function renderDrawerOverviewTab(bot, { routines, ideas, sections }) {
  return `
    <div class="gb-panel-section">
      <div class="gb-panel-section-head">
        <span class="gb-sec-title">${esc(t('common.schedules'))}</span>
        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnDrawerAskRoutine">${esc(t('drawer.addSchedule'))}</button>
      </div>
      ${
        routines.length
          ? `<div class="gb-nav-group">${routines
              .map(
                (r) => `<div class="gb-nav-row" data-open-rt="${esc(r.id)}" style="cursor:pointer">
                  <div class="gb-nav-row-left">
                    <span style="color:var(--text-3);display:inline-flex">${iconSvg('clock', 15)}</span>
                    <div class="gb-nav-row-meta">
                      <span class="gb-nav-row-title">${esc(r.name)}</span>
                      <span class="gb-nav-row-sub">${esc(r.scheduleText)}</span>
                    </div>
                  </div>
                  <label class="gb-switch" data-stop="1"><input type="checkbox" aria-label="${esc(t('drawer.enableItemAria', { name: r.name }))}" ${r.enabled ? 'checked' : ''} data-rt-toggle="${esc(r.id)}" data-on="${r.enabled ? '1' : '0'}" /><span class="gb-switch-track"></span></label>
                </div>`
              )
              .join('')}</div>`
          : `<div class="gb-nav-group"><div class="gb-nav-row"><span class="gb-nav-row-sub">${esc(t('drawer.noSchedulesYet'))}</span></div></div>`
      }
    </div>

    ${
      ideas.length
        ? `<div class="gb-stack">
            ${ideas
              .slice(0, 2)
              .map(
                (idea) => `<div class="gb-idea-card">
                  <div class="gb-item-title">${iconSvg('sparkles', 12)} ${esc(t('drawer.makeAutomatic'))}</div>
                  <div class="gb-muted-copy">${esc(idea.title)}</div>
                  <div class="gb-receipt-actions">
                    <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-apply-idea="${esc(idea.id)}" data-idea-prompt="${esc(idea.prompt)}">${esc(t('drawer.setUp'))}</button>
                    <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-dismiss-idea="${esc(idea.id)}">${esc(t('drawer.notNow'))}</button>
                  </div>
                </div>`
              )
              .join('')}
          </div>`
        : ''
    }

    ${
      isBotActivelyUsingComputer(bot)
        ? `<div class="gb-panel-section">
            <span class="gb-sec-title">${esc(t('drawer.tab.computer'))}</span>
            ${renderComputerRunChip(bot)}
          </div>`
        : ''
    }

    <div class="gb-panel-section">
      <span class="gb-sec-title">${esc(t('drawer.instructions'))}</span>
      <button type="button" class="gb-inline-role-text ${bot.instructions ? '' : 'empty'}" id="btnDrawerEditBot" dir="auto">
        ${
          bot.instructions
            ? esc(bot.instructions.slice(0, 220)) + (bot.instructions.length > 220 ? '…' : '')
            : esc(t('drawer.instructionsEmpty', { name: bot.name }))
        }
      </button>
    </div>

    <div class="gb-panel-section">
      <span class="gb-sec-title">${esc(t('drawer.preferences'))}</span>
      <div class="gb-nav-group">
        <div class="gb-nav-row">
          <span>${esc(t('drawer.pinned'))}</span>
          <label class="gb-switch">
            <input type="checkbox" id="chkDrawerPinBot" ${bot.pinned ? 'checked' : ''} aria-label="${esc(t('drawer.pinBotAria'))}" />
            <span class="gb-switch-track"></span>
          </label>
        </div>
        <div class="gb-nav-row">
          <label for="btnDrawerBotModel">${esc(t('chat.modelTitle'))}</label>
          <button type="button" id="btnDrawerBotModel" class="gb-nav-select gb-model-trigger" title="${esc(friendlyModelLabel(bot.model))}" aria-haspopup="dialog">
            <span class="gb-model-trigger-label">${esc(friendlyModelLabel(bot.model))}</span>
          </button>
        </div>
        <div class="gb-nav-row">
          <label for="drawerBotSection">${esc(t('drawer.section'))}</label>
          <select id="drawerBotSection" class="gb-nav-select">
            <option value="">${esc(t('common.none'))}</option>
            ${sections.map((s) => `<option value="${esc(s.id)}" ${bot.sectionId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
          </select>
        </div>
        <div class="gb-nav-row">
          <span>${esc(t('drawer.notifications'))}</span>
          <label class="gb-switch">
            <input type="checkbox" id="chkDrawerBotNotif" ${bot.notifications !== false ? 'checked' : ''} aria-label="${esc(t('drawer.notifications'))}" />
            <span class="gb-switch-track"></span>
          </label>
        </div>
      </div>
    </div>

    <div class="gb-panel-foot-links">
      <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnCloneBot">${esc(t('drawer.duplicate'))}</button>
      <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnDrawerExportBot">${esc(t('drawer.share'))}</button>
      <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnResetBot">${esc(t('drawer.reset'))}</button>
      <button type="button" class="gb-btn-danger-link" id="btnDeleteBot">${esc(t('common.delete'))}</button>
    </div>
  `;
}

function renderDrawerComputerTab(bot, cur, comp, { isAdvanced }) {
  const showLiveChip = isBotActivelyUsingComputer(bot);
  const scope = ui.compScope === 'shared' ? 'shared' : 'bot';
  const subpath = ui.compSubpath || '';
  const fileList = ui.compFiles && ui.compFiles.scope === scope ? ui.compFiles : null;
  const entries = (fileList?.entries || []).filter(
    (ent) => ent && ent.name !== 'browser-profile' && !String(ent.name || '').startsWith('.')
  );
  const recentCmds = (comp.recentCommands || []).slice(-5).reverse();
  const visitedUrls = (comp.visitedOrigins || []).slice(-5).reverse();
  const mountedDirs = Array.isArray(comp.mountedDirs) ? comp.mountedDirs : [];

  const normalizedChoice = comp.mode === 'off' ? 'off' : 'workspace';

  const radioChoices = [
    { id: 'off', label: t('computer.mode.off') },
    { id: 'workspace', label: t('computer.mode.botComputer') }
  ];

  const modeHint =
    normalizedChoice === 'off' ? t('computer.mode.offHint') : t('computer.mode.workspaceHint');

  return `
    ${
      showLiveChip
        ? `<div class="gb-panel-section">
            <span class="gb-sec-title">${esc(t('drawer.runningTask'))}</span>
            ${renderComputerRunChip(bot)}
          </div>`
        : ''
    }

    <div class="gb-panel-section">
      <fieldset class="gb-comp-fieldset" id="drawerCompMode" aria-describedby="compModeHint">
        <div class="gb-panel-section-head">
          <legend class="gb-sec-title">${esc(t('drawer.tab.computer'))}</legend>
          ${
            comp.mode !== 'off'
              ? `<button type="button" class="gb-btn gb-btn-ghost gb-btn-xs" data-watch-comp="${esc(bot.id)}"><span>${esc(t('common.open'))}</span>${iconSvg('expand', 10)}</button>`
              : ''
          }
        </div>
        <div class="gb-comp-card">
          <div class="gb-comp-seg-group">
            ${radioChoices
              .map(
                (
                  m
                ) => `<label class="gb-comp-seg-opt ${normalizedChoice === m.id ? 'active' : ''}" for="compRadio_${esc(m.id)}">
                  <input type="radio" id="compRadio_${esc(m.id)}" name="compMode" value="${esc(m.id)}" ${normalizedChoice === m.id ? 'checked' : ''} />
                  <span>${esc(m.label)}</span>
                </label>`
              )
              .join('')}
          </div>
          <p class="gb-comp-hint" id="compModeHint">${esc(modeHint)}</p>

          ${
            cur.type !== 'group' && cur.item.computerOverride
              ? `<div class="gb-comp-card-row">
                  <div class="gb-nav-row-meta">
                    <span class="gb-nav-row-title">${esc(t('drawer.thisChat'))}</span>
                    <span class="gb-nav-row-sub">${esc(friendlyComputerMode(cur.item.computerOverride))}</span>
                  </div>
                  <button type="button" class="gb-btn gb-btn-ghost gb-btn-xs" data-clear-comp-override="1">${esc(t('drawer.reset'))}</button>
                </div>`
              : ''
          }
        </div>
      </fieldset>
    </div>

    ${
      comp.mode !== 'off'
        ? `<div class="gb-panel-section">
            <div class="gb-panel-section-head">
              <span class="gb-sec-title">${esc(mountedDirs.length ? t('drawer.mountDirsCount', { count: mountedDirs.length }) : t('drawer.mountDirs'))}</span>
            </div>
            ${
              mountedDirs.length
                ? `<div class="gb-list-stack">
                    ${mountedDirs
                      .map((m) => {
                        const isRo = m.access === 'ro';
                        const folderName =
                          String(m.path || '')
                            .split(/[\\/]/)
                            .filter(Boolean)
                            .pop() || m.path;
                        return `<div class="gb-item-row gb-mount-item">
                          <div class="gb-mount-item-meta">
                            <div class="gb-mount-item-name">${iconSvg('folder', 13)}<span>${esc(folderName)}</span></div>
                            <div class="gb-mount-item-path gb-mono" title="${esc(m.path)}">${esc(m.path)}</div>
                          </div>
                          <div class="gb-receipt-actions">
                            <button type="button" class="gb-mount-badge ${isRo ? 'ro' : 'rw'}" data-toggle-mount-access="${esc(m.path)}" title="${esc(t('drawer.switchMountAccessTitle'))}">${isRo ? 'RO' : 'RW'}</button>
                            <button type="button" class="gb-mini-btn danger" data-rm-mount-path="${esc(m.path)}" title="${esc(t('drawer.unmountTitle'))}" aria-label="${esc(t('drawer.unmountAria', { path: m.path }))}">${iconSvg('trash', 12)}</button>
                          </div>
                        </div>`;
                      })
                      .join('')}
                  </div>`
                : `<p class="gb-muted-copy">${esc(t('drawer.mountEmpty', { name: bot.name }))}</p>`
            }
            <form id="formCompMountDir" class="gb-mount-card">
              <label for="compMountPathInput" class="visually-hidden">${esc(t('drawer.mountPathLabel'))}</label>
              <input type="text" id="compMountPathInput" class="gb-input gb-mono gb-mount-input" placeholder="${esc(t('drawer.mountPathPlaceholder'))}" autocomplete="off" required />
              <div class="gb-mount-actions-row">
                <div class="gb-comp-seg-group gb-mount-seg" role="radiogroup" aria-label="${esc(t('drawer.mountAccessAria'))}">
                  <label class="gb-comp-seg-opt" for="mountAccessRw">
                    <input type="radio" id="mountAccessRw" name="compMountAccess" value="rw" checked />
                    <span>${esc(t('drawer.readWrite'))}</span>
                  </label>
                  <label class="gb-comp-seg-opt" for="mountAccessRo">
                    <input type="radio" id="mountAccessRo" name="compMountAccess" value="ro" />
                    <span>${esc(t('drawer.readOnly'))}</span>
                  </label>
                </div>
                <button type="submit" class="gb-btn gb-btn-primary gb-btn-sm">${esc(t('drawer.mountBtn'))}</button>
              </div>
            </form>
          </div>`
        : ''
    }

    ${
      comp.mode !== 'off'
        ? `<div class="gb-panel-section">
            <div class="gb-panel-section-head">
              <div class="gb-comp-scope-tabs" role="tablist" aria-label="${esc(t('drawer.files'))}">
                <button type="button" class="gb-comp-scope-btn ${scope === 'bot' ? 'active' : ''}" data-comp-scope="bot" role="tab" aria-selected="${scope === 'bot'}">${esc(bot.name)}</button>
                <button type="button" class="gb-comp-scope-btn ${scope === 'shared' ? 'active' : ''}" data-comp-scope="shared" role="tab" aria-selected="${scope === 'shared'}">${esc(t('drawer.sharedTab'))}</button>
              </div>
              <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnCompUpload">${esc(t('drawer.addSchedule'))}</button>
              <input type="file" id="compFileInput" hidden aria-label="${esc(t('drawer.addFileAria'))}" />
            </div>

            ${
              subpath
                ? `<div class="gb-comp-crumb">
                    <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-comp-dir="">${esc(t('drawer.backBtn'))}</button>
                    <span class="gb-item-sub">${esc(subpath)}</span>
                  </div>`
                : ''
            }

            ${
              entries.length
                ? `<div class="gb-list-stack">
                    ${entries
                      .slice(0, 20)
                      .map((ent) => {
                        if (ent.kind === 'dir') {
                          return `<div class="gb-item-row click" data-comp-dir="${esc(ent.relPath)}">
                            <span class="gb-menu-label">${iconSvg('folder', 14)}<span class="gb-item-title">${esc(ent.name)}</span></span>
                            <span class="gb-item-sub">${iconSvg('chevronRight', 12)}</span>
                          </div>`;
                        }
                        const dlHref = withTokenUrl(
                          `/api/computer/download?botId=${encodeURIComponent(bot.id)}&scope=${encodeURIComponent(scope)}&path=${encodeURIComponent(ent.relPath)}`
                        );
                        return `<div class="gb-item-row">
                          <button type="button" class="gb-btn-ghost" style="border:none;padding:0;text-align:start;flex:1;min-width:0;display:flex;align-items:center;gap:7px" data-comp-preview="${esc(ent.relPath)}">
                            ${iconSvg('file', 13)}
                            <span class="gb-item-title">${esc(ent.name)}</span>
                          </button>
                          <div class="gb-receipt-actions">
                            ${
                              scope === 'bot'
                                ? `<button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-comp-share="${esc(ent.relPath)}" title="${esc(t('drawer.shareWithAllTitle'))}">${esc(t('drawer.share'))}</button>`
                                : ''
                            }
                            <a class="gb-mini-btn" href="${esc(dlHref)}" download="${esc(ent.name)}" title="${esc(t('common.download'))}" aria-label="${esc(t('drawer.downloadItemAria', { name: ent.name }))}">${iconSvg('download', 12)}</a>
                            <button type="button" class="gb-mini-btn danger" data-comp-del="${esc(ent.relPath)}" title="${esc(t('common.delete'))}" aria-label="${esc(t('drawer.deleteItemAria', { name: ent.name }))}">${iconSvg('trash', 12)}</button>
                          </div>
                        </div>`;
                      })
                      .join('')}
                  </div>`
                : `<p class="gb-muted-copy">${esc(scope === 'shared' ? t('drawer.sharedFilesEmpty') : t('drawer.botFilesEmpty', { name: bot.name }))}</p>`
            }

            ${
              ui.compPreview && ui.compPreview.scope === scope
                ? (() => {
                    const isHtmlPreview = /\.(html|htm)$/i.test(ui.compPreview.name || '');
                    return `<div class="gb-comp-preview-box">
                    <div class="gb-row-top">
                      <span class="gb-item-title">${esc(ui.compPreview.name)}</span>
                      <div class="gb-receipt-actions">
                        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-open-file="${esc(ui.compPreview.absPath)}">${esc(isHtmlPreview ? t('drawer.openDemo') : t('common.open'))}</button>
                        <button type="button" class="gb-mini-btn" id="btnCloseCompPreview" aria-label="${esc(t('preview.closeAria'))}">${iconSvg('close', 12)}</button>
                      </div>
                    </div>
                    ${
                      ui.compPreview.isImage
                        ? `<img class="gb-comp-preview-img" src="${esc(withEmbedTokenUrl(`/api/artifact-embed?path=${encodeURIComponent(ui.compPreview.absPath)}`))}" alt="${esc(ui.compPreview.name)}" />`
                        : isHtmlPreview
                          ? `<iframe class="gb-comp-preview-frame" src="${esc(buildArtifactEmbedUrl(ui.compPreview.absPath, 'comp_preview'))}" sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox" title="${esc(ui.compPreview.name)}"></iframe>`
                          : ui.compPreview.content !== null
                            ? `<pre class="gb-comp-preview-pre" tabindex="0"><code>${esc(ui.compPreview.content.slice(0, 4000))}${ui.compPreview.truncated || ui.compPreview.content.length > 4000 ? '\n…' : ''}</code></pre>`
                            : `<div class="gb-item-sub">${esc(t('drawer.clickDownloadHint', { size: formatFileSize(ui.compPreview.size) }))}</div>`
                    }
                  </div>`;
                  })()
                : ''
            }
          </div>`
        : ''
    }

    ${
      isAdvanced && (recentCmds.length || visitedUrls.length)
        ? `<details class="gb-details">
            <summary>${esc(t('drawer.recentActivity', { count: recentCmds.length + visitedUrls.length }))}</summary>
            <div class="gb-list-stack" style="margin-top:8px">
              ${visitedUrls
                .map(
                  (u) =>
                    `<div class="gb-item-row"><span class="gb-menu-label" style="min-width:0">${iconSvg('globe', 12)}<span class="gb-item-sub gb-mono" style="color:var(--text-1)">${esc(u)}</span></span></div>`
                )
                .join('')}
              ${recentCmds
                .map(
                  (c) =>
                    `<div class="gb-item-row"><span class="gb-menu-label" style="min-width:0">${iconSvg('terminal', 12)}<span class="gb-item-sub gb-mono" style="color:var(--text-1)">${esc(c.command)}</span></span></div>`
                )
                .join('')}
            </div>
          </details>`
        : ''
    }
  `;
}

function renderDrawerMemoryTab(bot, { section, unreviewedMems, confirmedMems }) {
  const shownMem = ui.showAllMem ? confirmedMems : confirmedMems.slice(0, 8);
  const secMems = section?.memories || [];
  const journalItems = (bot.memoryJournal || []).filter((j) => !j.reverted);

  return `
    ${
      unreviewedMems.length
        ? `<div class="gb-panel-section">
            <span class="gb-sec-title">${esc(t('drawer.noticed', { name: bot.name, count: unreviewedMems.length }))}</span>
            <div class="gb-list-stack">
              ${unreviewedMems
                .map(
                  (m) => `<div class="gb-idea-card">
                    <div class="gb-item-sub" style="white-space:normal;color:var(--text-1)" dir="auto">${esc(m.content)}</div>
                    <div class="gb-receipt-actions">
                      <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-confirm-mem="${esc(m.id)}">${esc(t('drawer.rememberBtn'))}</button>
                      <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-del-mem="${esc(m.id)}">${esc(t('drawer.skipBtn'))}</button>
                    </div>
                  </div>`
                )
                .join('')}
            </div>
          </div>`
        : ''
    }

    <div class="gb-panel-section">
      <span class="gb-sec-title">${esc(t('drawer.remembered', { count: confirmedMems.length }))}</span>
      ${
        shownMem.length
          ? `<div class="gb-list-stack">
              ${shownMem
                .map(
                  (m) => `<div class="gb-item-row ${m.enabled === false ? 'gb-mem-row-muted' : ''}">
                    <div style="flex:1;min-width:0">
                      <div class="gb-item-sub" style="white-space:normal;color:var(--text-1)" dir="auto">${esc(m.content)}</div>
                    </div>
                    <div class="gb-receipt-actions">
                      <button type="button" class="gb-mini-btn ${m.pinned ? 'active' : ''}" data-pin-mem="${esc(m.id)}" data-pinned="${m.pinned ? '1' : '0'}" title="${esc(m.pinned ? t('common.unpin') : t('common.pin'))}" aria-label="${esc(m.pinned ? t('drawer.unpinNoteAria') : t('drawer.pinNoteAria'))}">${iconSvg(m.pinned ? 'pinFilled' : 'pin', 12)}</button>
                      <button type="button" class="gb-mini-btn danger" data-del-mem="${esc(m.id)}" title="${esc(t('drawer.forget'))}" aria-label="${esc(t('drawer.forgetNoteAria'))}">${iconSvg('trash', 12)}</button>
                    </div>
                  </div>`
                )
                .join('')}
            </div>`
          : `<p class="gb-muted-copy">${esc(t('drawer.memoryEmpty', { name: bot.name }))}</p>`
      }
      ${confirmedMems.length > 8 ? `<button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnToggleAllMem">${esc(ui.showAllMem ? t('drawer.showLess') : t('drawer.showAll', { count: confirmedMems.length }))}</button>` : ''}
      <form id="formAddBotMem" class="gb-select-row" style="margin-top:4px">
        <label for="newBotMemInput" class="visually-hidden">${esc(t('drawer.addNoteForAria', { name: bot.name }))}</label>
        <input type="text" id="newBotMemInput" class="gb-input" dir="auto" placeholder="${esc(t('drawer.addNotePlaceholder'))}" />
        <button type="submit" class="gb-btn gb-btn-sm">${esc(t('common.save'))}</button>
      </form>
    </div>

    ${
      section
        ? `<div class="gb-panel-section">
            <span class="gb-sec-title">${esc(t('drawer.sharedInSection', { name: section.name }))}</span>
            ${
              secMems.length
                ? `<div class="gb-list-stack">${secMems
                    .map(
                      (sm) => `<div class="gb-item-row">
                        <span class="gb-item-sub" style="white-space:normal;color:var(--text-1);flex:1" dir="auto">${esc(sm.content)}</span>
                        <button type="button" class="gb-mini-btn danger" data-del-secmem="${esc(sm.id)}" data-sec-id="${esc(section.id)}" aria-label="${esc(t('drawer.removeSecNoteAria'))}">${iconSvg('trash', 12)}</button>
                      </div>`
                    )
                    .join('')}</div>`
                : `<p class="gb-muted-copy">${esc(t('drawer.sharedInSectionEmpty', { name: section.name }))}</p>`
            }
            <form id="formAddSecMem" class="gb-select-row" data-sec-id="${esc(section.id)}" style="margin-top:4px">
              <label for="newSecMemInput" class="visually-hidden">${esc(t('drawer.addSecNoteAria', { name: section.name }))}</label>
              <input type="text" id="newSecMemInput" class="gb-input" dir="auto" placeholder="${esc(t('drawer.addSecNotePlaceholder', { name: section.name }))}" />
              <button type="submit" class="gb-btn gb-btn-sm">${esc(t('common.add'))}</button>
            </form>
          </div>`
        : ''
    }

    <details class="gb-details">
      <summary>${esc(t('drawer.organizeMemory'))}</summary>
      <div class="gb-stack" style="margin-top:10px">
        <div style="display:flex;flex-wrap:wrap;gap:6px">
          <button type="button" class="gb-btn gb-btn-sm" id="btnRunDream">${iconSvg('sparkles', 12)}<span>${esc(t('drawer.findPreferences'))}</span></button>
          <button type="button" class="gb-btn gb-btn-sm" id="btnTidyMem">${esc(t('drawer.cleanUp'))}</button>
        </div>
        ${
          journalItems.length
            ? `<div class="gb-list-stack">${journalItems
                .slice(0, 5)
                .map(
                  (j) =>
                    `<div class="gb-item-row"><span class="gb-item-sub" style="flex:1">${esc(j.summary)}</span><button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-revert-mj="${esc(j.id)}">${esc(t('card.receipt.undo'))}</button></div>`
                )
                .join('')}</div>`
            : ''
        }
      </div>
    </details>
  `;
}

function renderDrawerLibraryTab(bot, { sortedLib, shownLib, allSkills, assignedSlugs, isAdvanced }) {
  const pp = ui.promptPreviewKey === `${bot.id}:${snapshot?.version || 0}` ? ui.promptPreview : null;
  const stablePct = pp && pp.totalBytes ? Math.round((pp.stableBytes / pp.totalBytes) * 100) : 70;

  return `
    <div class="gb-panel-section">
      <div class="gb-panel-section-head">
        <span class="gb-sec-title">${esc(t('drawer.files'))}</span>
        ${sortedLib.length > 8 ? `<button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnToggleAllLib">${esc(ui.showAllLib ? t('common.less') : t('common.all'))}</button>` : ''}
      </div>
      ${
        shownLib.length
          ? `<div class="gb-list-stack">${shownLib
              .map(
                (it) =>
                  `<div class="gb-item-row"><button type="button" class="gb-btn-ghost gb-lib-file-btn" data-open-file="${esc(it.path || '')}" title="${esc(it.path || '')}">${iconSvg('file', 13)}<span class="gb-item-title">${esc(it.title)}</span></button><button type="button" class="gb-mini-btn ${it.pinned ? 'active' : ''}" data-pin-lib="${esc(it.id)}" data-pinned="${it.pinned ? '1' : '0'}" aria-label="${esc(it.pinned ? t('common.unpin') : t('common.pin'))} ${esc(it.title)}">${iconSvg(it.pinned ? 'pinFilled' : 'pin', 12)}</button></div>`
              )
              .join('')}</div>`
          : `<p class="gb-muted-copy">${esc(t('drawer.libraryFilesEmpty', { name: bot.name }))}</p>`
      }
    </div>

    ${
      allSkills.length
        ? `<div class="gb-panel-section">
            <span class="gb-sec-title">${esc(t('drawer.skills'))}</span>
            <div class="gb-nav-group">${allSkills
              .map((sk) => {
                const assigned = assignedSlugs.has(sk.slug);
                return `<div class="gb-nav-row">
                  <span class="gb-nav-row-title">${esc(sk.title)}</span>
                  <div class="gb-receipt-actions">
                    <label class="gb-switch">
                      <input type="checkbox" ${assigned ? 'checked' : ''} data-toggle-bot-skill="${esc(sk.slug)}" aria-label="${esc(t('drawer.enableItemAria', { name: sk.title }))}" />
                      <span class="gb-switch-track"></span>
                    </label>
                    <button type="button" class="gb-btn gb-btn-sm" data-use-skill="${esc(sk.slug)}">${esc(t('common.run'))}</button>
                  </div>
                </div>`;
              })
              .join('')}</div>
          </div>`
        : ''
    }

    ${
      isAdvanced && pp
        ? `<div class="gb-gauge-wrap">
            <div class="gb-row-top">
              <span class="gb-item-title">${esc(t('drawer.promptSize'))}</span>
              <span class="gb-mono gb-item-sub">${esc(t('drawer.promptStats', { kb: (pp.totalBytes / 1024).toFixed(1), tokens: pp.estimatedTokens }))}</span>
            </div>
            <div class="gb-gauge-bar">
              <div class="gb-gauge-seg-stable" style="width:${stablePct}%"></div>
              <div class="gb-gauge-seg-vol" style="width:${100 - stablePct}%"></div>
            </div>
          </div>`
        : ''
    }

    ${
      isAdvanced && bot.revisions?.length
        ? `<details class="gb-details">
            <summary>${esc(t('drawer.previousVersions', { count: bot.revisions.length }))}</summary>
            <div class="gb-list-stack" style="margin-top:8px">${bot.revisions
              .slice(0, 5)
              .map(
                (rev) =>
                  `<div class="gb-item-row"><div><div class="gb-item-title">${esc(rev.summary || t('drawer.savedVersion'))}</div><div class="gb-item-sub">${esc(relTime(rev.timestamp))}</div></div><button type="button" class="gb-btn gb-btn-sm" data-restore-rev="${esc(rev.id)}">${esc(t('common.restore'))}</button></div>`
              )
              .join('')}</div>
          </details>`
        : ''
    }
  `;
}

function renderDrawer(force = false) {
  if (!ui.drawerOpen) return;
  const cur = getSelected();
  if (!cur) return;
  if (!force && ($('gbDrawer')?.contains(document.activeElement) || hasActiveSelectMenuInside($('gbDrawer')))) return;

  if (cur.type === 'group') {
    $('drawerBody').innerHTML = renderGroupDrawer(cur.item);
    return;
  }

  const bot = cur.bot || cur.item;
  const tab = ['overview', 'computer', 'memory', 'library'].includes(ui.drawerTab) ? ui.drawerTab : 'overview';
  const isAdvanced = snapshot?.settings?.interfaceMode === 'advanced';
  const routines = (snapshot.routines || []).filter((r) => r.botId === bot.id);
  const sections = getSections();
  const section = bot.sectionId ? getSection(bot.sectionId) : null;
  const allSkills = snapshot.skills || [];
  const assignedSlugs = new Set(bot.skills || []);
  const comp = bot.computer || { mode: 'workspace', status: 'idle' };
  const pendingTakeovers = (snapshot?.takeovers || []).filter((tk) => tk.botId === bot.id && tk.status === 'pending');
  const memories = bot.memories || [];
  const unreviewedMems = memories.filter((m) => m.reviewState === 'unreviewed');
  const confirmedMems = [...memories.filter((m) => m.reviewState !== 'unreviewed')].sort(
    (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
  );
  const ideas = (bot.suggestedIdeas || []).filter((i) => !i.dismissed);
  const fileLib = (bot.library || []).filter(
    (it) => it && it.kind !== 'link' && Boolean(it.path) && !/^https?:\/\//i.test(String(it.path))
  );
  const sortedLib = [...fileLib].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  const shownLib = ui.showAllLib ? sortedLib : sortedLib.slice(0, 8);

  if (tab === 'library' && isAdvanced) ensurePromptPreviewLoaded(bot);
  if (tab === 'computer') ensureComputerFilesLoaded(bot);

  const heroHtml = renderDrawerHero(bot, tab, comp, pendingTakeovers, unreviewedMems);

  let tabBodyHtml = '';
  if (tab === 'overview') {
    tabBodyHtml = renderDrawerOverviewTab(bot, { routines, ideas, sections });
  } else if (tab === 'computer') {
    tabBodyHtml = renderDrawerComputerTab(bot, cur, comp, { isAdvanced });
  } else if (tab === 'memory') {
    tabBodyHtml = renderDrawerMemoryTab(bot, { section, unreviewedMems, confirmedMems });
  } else {
    tabBodyHtml = renderDrawerLibraryTab(bot, { sortedLib, shownLib, allSkills, assignedSlugs, isAdvanced });
  }

  $('drawerBody').innerHTML = `${heroHtml}${tabBodyHtml}`;
}
