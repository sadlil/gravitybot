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
  api(`/api/computer/files?botId=${encodeURIComponent(bot.id)}&scope=${encodeURIComponent(scope)}&subpath=${encodeURIComponent(subpath)}`)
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

function renderDrawer(force = false) {
  if (!ui.drawerOpen) return;
  const cur = getSelected();
  if (!cur) return;
  if (!force && $('gbDrawer')?.contains(document.activeElement)) return;

  if (cur.type === 'group') {
    const g = cur.item;
    const members = (g.memberIds || []).map(getBot).filter(Boolean);
    const available = getBots().filter((b) => !g.memberIds.includes(b.id));
    const sections = getSections();
    const pausedSet = new Set(g.pausedBotIds || []);
    const mode = g.responderMode || 'smart';

    $('drawerBody').innerHTML = `
      <div class="gb-drawer-hero">
        ${renderAvatar(g, 'group', 56)}
        <input type="text" class="gb-hero-name" id="drawerGroupName" dir="auto" value="${esc(g.name)}" aria-label="Group name" />
        <div class="gb-hero-role">${members.length} Bots</div>
      </div>

      <div class="gb-panel-section">
        <span class="gb-sec-title">Group settings</span>
        <div class="gb-nav-group">
          <div class="gb-nav-row">
            <span>Pinned</span>
            <label class="gb-switch">
              <input type="checkbox" id="chkDrawerPinGroup" ${g.pinned ? 'checked' : ''} aria-label="Pin group" />
              <span class="gb-switch-track"></span>
            </label>
          </div>
          <div class="gb-nav-row">
            <label for="drawerGroupMode">Who replies</label>
            <select id="drawerGroupMode" class="gb-nav-select">
              <option value="smart" ${mode === 'smart' ? 'selected' : ''}>Best match</option>
              <option value="lead" ${mode === 'lead' ? 'selected' : ''}>Lead only</option>
              <option value="mentions" ${mode === 'mentions' ? 'selected' : ''}>@Mentions</option>
              <option value="everyone" ${mode === 'everyone' ? 'selected' : ''}>Everyone</option>
            </select>
          </div>
          <div class="gb-nav-row">
            <label for="drawerGroupLead">Lead</label>
            <select id="drawerGroupLead" class="gb-nav-select">
              ${members.map((m) => `<option value="${esc(m.id)}" ${(g.leadBotId || members[0]?.id) === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
            </select>
          </div>
          <div class="gb-nav-row">
            <label for="drawerGroupSection">Section</label>
            <select id="drawerGroupSection" class="gb-nav-select">
              <option value="">None</option>
              ${sections.map((s) => `<option value="${esc(s.id)}" ${g.sectionId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
            </select>
          </div>
        </div>
      </div>

      <div class="gb-panel-section">
        <span class="gb-sec-title">Members</span>
        <div class="gb-list-stack">
          ${members
            .map((m) => {
              const onHold = pausedSet.has(m.id);
              const isLead = (g.leadBotId || members[0]?.id) === m.id;
              return `<div class="gb-item-row ${onHold ? 'gb-mem-row-muted' : ''}">
                <span class="gb-menu-label">
                  ${mascotSvg(m.mascot, m.color, 24)}
                  <span>${esc(m.name)}${isLead ? ' · Lead' : ''}${onHold ? ' (Paused)' : ''}</span>
                </span>
                <div class="gb-receipt-actions">
                  <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-grp-hold="${esc(m.id)}">${onHold ? 'Resume' : 'Pause'}</button>
                  ${members.length > 2 ? `<button type="button" class="gb-btn-danger-link" data-grp-rem="${esc(m.id)}">Remove</button>` : ''}
                </div>
              </div>`;
            })
            .join('')}
        </div>
        ${
          available.length && members.length < 6
            ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px">${available
                .map((b) => `<button type="button" class="gb-btn gb-btn-sm" data-grp-add="${esc(b.id)}">+ ${esc(b.name)}</button>`)
                .join('')}</div>`
            : ''
        }
      </div>

      <form id="formGroupBulletin" class="gb-panel-section">
        <label for="drawerGroupBulletin" class="gb-sec-title">Shared group notes</label>
        <textarea id="drawerGroupBulletin" class="gb-textarea" dir="auto" rows="2" placeholder="Goals or context for everyone in this group…">${esc(g.instructions || '')}</textarea>
        <div style="display:flex;justify-content:flex-end">
          <button type="submit" class="gb-btn gb-btn-sm">Save notes</button>
        </div>
      </form>

      <div class="gb-panel-foot-links">
        <button type="button" class="gb-btn-danger-link" id="btnDelGroup">Delete group</button>
      </div>
    `;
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
  const liveConv = bot.activeConversationId && !String(bot.activeConversationId).startsWith('dry_') ? bot.activeConversationId : null;
  const comp = bot.computer || { mode: 'workspace', status: 'idle' };
  const compModes = snapshot?.computerModes || [
    { id: 'off', label: 'Chat only', summary: 'Conversation and memory only.' },
    { id: 'browser', label: 'Browser & Drive', summary: 'Built-in browser and Bot Drive files.' },
    { id: 'workspace', label: 'Bot Computer', summary: 'Private Bot Drive, Shared Team Drive, browser, and sandboxed shell.' },
    { id: 'host', label: 'This Mac', summary: 'Approved local folders and tools under Auto-Review.' },
    { id: 'container', label: 'Container / SSH', summary: 'Isolated Docker, Podman, or SSH target.' }
  ];
  const activeCompMeta = compModes.find((m) => m.id === (comp.mode || 'workspace')) || compModes[2];
  const pendingTakeovers = (snapshot?.takeovers || []).filter((tk) => tk.botId === bot.id && tk.status === 'pending');
  const memories = bot.memories || [];
  const unreviewedMems = memories.filter((m) => m.reviewState === 'unreviewed');
  const confirmedMems = [...memories.filter((m) => m.reviewState !== 'unreviewed')].sort(
    (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
  );
  const ideas = (bot.suggestedIdeas || []).filter((i) => !i.dismissed);
  const sortedLib = [...(bot.library || [])].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  const shownLib = ui.showAllLib ? sortedLib : sortedLib.slice(0, 8);

  if (tab === 'library' && isAdvanced) ensurePromptPreviewLoaded(bot);
  if (tab === 'computer') ensureComputerFilesLoaded(bot);

  const heroHtml = `
    <div class="gb-drawer-hero" style="--av-color:${esc(bot.color || '#3B82F6')}">
      <button type="button" class="gb-hero-mascot-btn" id="btnToggleAvatarPick" title="Change icon &amp; color" aria-label="Change ${esc(bot.name)}'s icon and color" aria-expanded="${Boolean(ui.avatarPickerOpen)}">
        ${renderAvatar(bot, 'bot', 66)}
      </button>
      <div class="gb-hero-title-row">
        <input type="text" class="gb-hero-name" id="drawerBotName" dir="auto" value="${esc(bot.name)}" aria-label="Bot name" />
        ${bot.label ? `<span class="gb-hero-role" dir="auto">· ${esc(bot.label)}</span>` : ''}
      </div>
      ${
        ui.avatarPickerOpen
          ? `<div class="gb-style-pickers" style="width:100%;margin-top:4px">
              <div class="gb-mascot-row">${MASCOTS.map((m) => `<button type="button" class="gb-mascot-choice ${bot.mascot === m ? 'active' : ''}" data-set-mascot="${m}" title="${MASCOT_LABELS[m] || m}" aria-label="${MASCOT_LABELS[m] || m}" aria-pressed="${bot.mascot === m}">${mascotSvg(m, bot.color, 26)}</button>`).join('')}</div>
              <div class="gb-color-row">${COLORS.map((c) => `<button type="button" class="gb-swatch ${bot.color === c ? 'active' : ''}" style="background:${c}" data-set-color="${c}" aria-label="${esc(COLOR_NAMES[c] || c)} color" aria-pressed="${bot.color === c}"></button>`).join('')}</div>
            </div>`
          : ''
      }
    </div>

    <div class="gb-drawer-tabs" role="tablist" aria-label="Bot details">
      <button type="button" class="gb-drawer-tab ${tab === 'overview' ? 'active' : ''}" data-drawer-tab="overview" role="tab" aria-selected="${tab === 'overview'}">Overview</button>
      <button type="button" class="gb-drawer-tab ${tab === 'computer' ? 'active' : ''}" data-drawer-tab="computer" role="tab" aria-selected="${tab === 'computer'}">
        <span>Computer</span>
        ${
          pendingTakeovers.length
            ? `<span class="gb-unread">${pendingTakeovers.length}</span>`
            : comp.status === 'working'
              ? `<span class="gb-comp-live-dot" aria-label="Working"></span>`
              : ''
        }
      </button>
      <button type="button" class="gb-drawer-tab ${tab === 'memory' ? 'active' : ''}" data-drawer-tab="memory" role="tab" aria-selected="${tab === 'memory'}">
        <span>Memory</span>
        ${unreviewedMems.length ? `<span class="gb-unread">${unreviewedMems.length}</span>` : ''}
      </button>
      <button type="button" class="gb-drawer-tab ${tab === 'library' ? 'active' : ''}" data-drawer-tab="library" role="tab" aria-selected="${tab === 'library'}">Library</button>
    </div>
  `;

  let tabBodyHtml = '';

  if (tab === 'overview') {
    tabBodyHtml = `
      <div class="gb-panel-section">
        <div class="gb-panel-section-head">
          <span class="gb-sec-title">Upcoming</span>
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnDrawerAskRoutine">+ Add</button>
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
                    <label class="gb-switch" data-stop="1"><input type="checkbox" aria-label="Enable ${esc(r.name)}" ${r.enabled ? 'checked' : ''} data-rt-toggle="${esc(r.id)}" data-on="${r.enabled ? '1' : '0'}" /><span class="gb-switch-track"></span></label>
                  </div>`
                )
                .join('')}</div>`
            : `<div class="gb-nav-group"><div class="gb-nav-row"><span class="gb-nav-row-sub">No scheduled check-ins yet</span></div></div>`
        }
      </div>

      ${
        ideas.length
          ? `<div class="gb-stack">
              ${ideas
                .slice(0, 2)
                .map(
                  (idea) => `<div class="gb-idea-card">
                    <div class="gb-item-title">${iconSvg('sparkles', 12)} Make this automatic?</div>
                    <div class="gb-muted-copy">${esc(idea.title)}</div>
                    <div class="gb-receipt-actions">
                      <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-apply-idea="${esc(idea.id)}" data-idea-prompt="${esc(idea.prompt)}">Set up</button>
                      <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-dismiss-idea="${esc(idea.id)}">Not now</button>
                    </div>
                  </div>`
                )
                .join('')}
            </div>`
          : ''
      }

      ${
        pendingTakeovers.length || (comp.mode !== 'off' && bot.status === 'working' && (comp.currentUrl || comp.lastScreenPath))
          ? `<div class="gb-panel-section">
              <div class="gb-nav-group">
                <div class="gb-nav-row">
                  <div class="gb-nav-row-left">
                    <span style="color:var(--text-3);display:inline-flex">${iconSvg('globe', 15)}</span>
                    <div class="gb-nav-row-meta">
                      <span class="gb-nav-row-title">${esc(pendingTakeovers.length ? pendingTakeovers[0].title || 'Sign in needed' : 'Using browser')}</span>
                      <span class="gb-nav-row-sub">${esc(comp.currentUrl || bot.statusText || 'Active now')}</span>
                    </div>
                  </div>
                  <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" id="btnWatchConv" data-watch-comp="${esc(bot.id)}">${pendingTakeovers.length ? 'Sign in' : 'Watch'}</button>
                </div>
              </div>
            </div>`
          : ''
      }

      <div class="gb-panel-section">
        <span class="gb-sec-title">Instructions</span>
        <button type="button" class="gb-inline-role-text ${bot.instructions ? '' : 'empty'}" id="btnDrawerEditBot" dir="auto">
          ${
            bot.instructions
              ? esc(bot.instructions.slice(0, 220)) + (bot.instructions.length > 220 ? '…' : '')
              : `Tell ${esc(bot.name)} what to do in chat, or tap here to edit.`
          }
        </button>
      </div>

      <div class="gb-panel-section">
        <span class="gb-sec-title">Preferences</span>
        <div class="gb-nav-group">
          <div class="gb-nav-row">
            <span>Pinned</span>
            <label class="gb-switch">
              <input type="checkbox" id="chkDrawerPinBot" ${bot.pinned ? 'checked' : ''} aria-label="Pin Bot" />
              <span class="gb-switch-track"></span>
            </label>
          </div>
          <div class="gb-nav-row">
            <label for="drawerBotModel">Response style</label>
            <select id="drawerBotModel" class="gb-nav-select">
              <option value="default" ${!bot.model || bot.model === 'default' || bot.model === 'auto' ? 'selected' : ''}>Default</option>
              <option value="flash" ${bot.model === 'flash' ? 'selected' : ''}>Fast</option>
              <option value="gemini-4-hydrogen-medium" ${bot.model === 'gemini-4-hydrogen-medium' ? 'selected' : ''}>Balanced</option>
              <option value="gemini-4-hydrogen-high" ${bot.model === 'gemini-4-hydrogen-high' ? 'selected' : ''}>Deep</option>
              <option value="pro" ${bot.model === 'pro' ? 'selected' : ''}>Pro</option>
              <option value="gemini-4-hydrogen-low" ${bot.model === 'gemini-4-hydrogen-low' ? 'selected' : ''}>Light</option>
              <option value="flash_lite" ${bot.model === 'flash_lite' ? 'selected' : ''}>Ultra-light</option>
            </select>
          </div>
          <div class="gb-nav-row">
            <label for="drawerBotSection">Section</label>
            <select id="drawerBotSection" class="gb-nav-select">
              <option value="">None</option>
              ${sections.map((s) => `<option value="${esc(s.id)}" ${bot.sectionId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
            </select>
          </div>
          <div class="gb-nav-row">
            <span>Notifications</span>
            <label class="gb-switch">
              <input type="checkbox" id="chkDrawerBotNotif" ${bot.notifications !== false ? 'checked' : ''} aria-label="Notifications" />
              <span class="gb-switch-track"></span>
            </label>
          </div>
        </div>
      </div>

      <div class="gb-panel-foot-links">
        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnCloneBot">Duplicate</button>
        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnDrawerExportBot">Share</button>
        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnResetBot">Reset</button>
        <button type="button" class="gb-btn-danger-link" id="btnDeleteBot">Delete</button>
      </div>
    `;
  } else if (tab === 'computer') {
    const frames = Array.isArray(comp.screenHistory) ? comp.screenHistory : [];
    const activeFrame = frames.at(-1) || (comp.lastScreenPath ? { path: comp.lastScreenPath, url: comp.currentUrl } : null);
    const frameSrc = activeFrame?.path ? withTokenUrl(`/api/artifact-embed?path=${encodeURIComponent(activeFrame.path)}`) : '';
    const showLiveCard = Boolean(
      comp.mode !== 'off' && (bot.status === 'working' || pendingTakeovers.length > 0 || frameSrc)
    );
    const scope = ui.compScope === 'shared' ? 'shared' : 'bot';
    const subpath = ui.compSubpath || '';
    const fileList = ui.compFiles && ui.compFiles.scope === scope ? ui.compFiles : null;
    const entries = fileList?.entries || [];
    const recentCmds = (comp.recentCommands || []).slice(-5).reverse();
    const visitedUrls = (comp.visitedOrigins || []).slice(-5).reverse();

    const normalizedChoice =
      comp.mode === 'off'
        ? 'off'
        : comp.mode === 'host'
          ? 'host'
          : comp.mode === 'container' && (isAdvanced || comp.containerTarget)
            ? 'container'
            : 'workspace';

    const radioChoices = [
      { id: 'off', label: 'Off' },
      { id: 'workspace', label: 'Bot Computer' },
      { id: 'host', label: 'This Mac' },
      ...(isAdvanced || comp.mode === 'container' ? [{ id: 'container', label: 'Container' }] : [])
    ];

    const modeHint =
      normalizedChoice === 'off'
        ? 'Chat & memory only — browser, files, and commands are off.'
        : normalizedChoice === 'host'
          ? comp.hostConsentGrantedAt
            ? 'Dedicated browser, files, and approved folders on this Mac.'
            : 'Dedicated browser, files, and folders on this Mac (asks once).'
          : normalizedChoice === 'container'
            ? comp.containerTarget || 'Runs commands inside a Docker, Podman, or SSH target.'
            : 'Dedicated browser, isolated workspace, and files.';

    tabBodyHtml = `
      ${
        showLiveCard
          ? `<div class="gb-panel-section">
              <div class="gb-panel-section-head">
                <span class="gb-sec-title">Live view</span>
                <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-watch-comp="${esc(bot.id)}">${pendingTakeovers.length ? 'Sign in' : 'Watch'}</button>
              </div>
              <div class="gb-comp-screen-card" data-watch-comp="${esc(bot.id)}" style="cursor:pointer">
                <div class="gb-comp-chrome">
                  <span class="gb-comp-chrome-url">
                    ${iconSvg('globe', 12)}
                    <span class="gb-mono">${esc(activeFrame?.url || comp.currentUrl || bot.statusText || 'Active session')}</span>
                  </span>
                  <span class="gb-run-pill running">${esc(pendingTakeovers.length ? 'Waiting for you' : 'Working')}</span>
                </div>
                ${
                  frameSrc
                    ? `<div class="gb-comp-viewport">
                        <img src="${esc(frameSrc)}" alt="Live screen for ${esc(bot.name)}" loading="lazy" />
                      </div>`
                    : ''
                }
              </div>
            </div>`
          : ''
      }

      <div class="gb-panel-section">
        <fieldset class="gb-comp-fieldset" id="drawerCompMode" aria-describedby="compModeHint">
          <legend class="gb-sec-title">Computer</legend>
          <div class="gb-comp-seg-group">
            ${radioChoices
              .map(
                (m) => `<label class="gb-comp-seg-opt ${normalizedChoice === m.id ? 'active' : ''}" for="compRadio_${esc(m.id)}">
                  <input type="radio" id="compRadio_${esc(m.id)}" name="compMode" value="${esc(m.id)}" ${normalizedChoice === m.id ? 'checked' : ''} />
                  <span>${esc(m.label)}</span>
                </label>`
              )
              .join('')}
          </div>
          <p class="gb-muted-copy" id="compModeHint" style="margin:2px 0 0">${esc(modeHint)}</p>
        </fieldset>

        ${
          (cur.type !== 'group' && cur.item.computerOverride) || comp.mode === 'host'
            ? `<div class="gb-nav-group">
                ${
                  cur.type !== 'group' && cur.item.computerOverride
                    ? `<div class="gb-nav-row">
                        <div class="gb-nav-row-meta">
                          <span class="gb-nav-row-title">This chat</span>
                          <span class="gb-nav-row-sub">${esc(friendlyComputerMode(cur.item.computerOverride))}</span>
                        </div>
                        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-clear-comp-override="1">Reset</button>
                      </div>`
                    : ''
                }
                ${
                  comp.mode === 'host'
                    ? `<div class="gb-nav-row">
                        <div class="gb-nav-row-meta">
                          <span class="gb-nav-row-title">This Mac access</span>
                          <span class="gb-nav-row-sub">${comp.hostConsentGrantedAt ? 'Approved under Auto-Review' : 'Needs one-time approval'}</span>
                        </div>
                        ${
                          comp.hostConsentGrantedAt
                            ? `<button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnRevokeHostConsent">Revoke</button>`
                            : `<button type="button" class="gb-btn gb-btn-primary gb-btn-sm" id="btnGrantHostConsent">Allow</button>`
                        }
                      </div>`
                    : ''
                }
              </div>`
            : ''
        }

        ${
          comp.mode === 'host' && (isAdvanced || (comp.allowedPaths || []).length > 0)
            ? `<details class="gb-details" ${(comp.allowedPaths || []).length ? 'open' : ''}>
                <summary>Folder scope${(comp.allowedPaths || []).length ? ` (${comp.allowedPaths.length})` : ''}</summary>
                <div class="gb-stack" style="margin-top:8px">
                  ${
                    (comp.allowedPaths || []).length
                      ? `<div class="gb-mem-badges">${comp.allowedPaths
                          .map(
                            (p) => `<span class="gb-chip"><span class="gb-mono" style="font-size:11px">${esc(p)}</span><button type="button" data-rm-host-path="${esc(p)}" aria-label="Remove ${esc(p)}">${iconSvg('close', 11)}</button></span>`
                          )
                          .join('')}</div>`
                      : ''
                  }
                  <form id="formCompHostPath" class="gb-select-row">
                    <label for="compHostPathInput" class="visually-hidden">Approved folder path</label>
                    <input type="text" id="compHostPathInput" class="gb-input gb-mono" placeholder="/Users/you/Projects/app" />
                    <button type="submit" class="gb-btn gb-btn-sm">Add</button>
                  </form>
                </div>
              </details>`
            : ''
        }

        ${
          comp.mode === 'container'
            ? `<form id="formCompContainer" class="gb-select-row" style="margin-top:4px">
                <label for="compContainerInput" class="visually-hidden">Container or SSH target</label>
                <input type="text" id="compContainerInput" class="gb-input gb-mono" value="${esc(comp.containerTarget || '')}" placeholder="docker:sandbox or ssh:host" />
                <button type="submit" class="gb-btn gb-btn-sm">Save</button>
              </form>`
            : ''
        }
      </div>

      ${
        comp.mode !== 'off'
          ? `<div class="gb-panel-section">
              <div class="gb-panel-section-head">
                <div class="gb-comp-scope-tabs" role="tablist" aria-label="Files">
                  <button type="button" class="gb-comp-scope-btn ${scope === 'bot' ? 'active' : ''}" data-comp-scope="bot" role="tab" aria-selected="${scope === 'bot'}">${esc(bot.name)}</button>
                  <button type="button" class="gb-comp-scope-btn ${scope === 'shared' ? 'active' : ''}" data-comp-scope="shared" role="tab" aria-selected="${scope === 'shared'}">Shared</button>
                </div>
                <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnCompUpload">+ Add</button>
                <input type="file" id="compFileInput" hidden aria-label="Add file" />
              </div>

              ${
                subpath
                  ? `<div class="gb-comp-crumb">
                      <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-comp-dir="">← Back</button>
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
                                  ? `<button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-comp-share="${esc(ent.relPath)}" title="Share with all Bots">Share</button>`
                                  : ''
                              }
                              <a class="gb-mini-btn" href="${esc(dlHref)}" download="${esc(ent.name)}" title="Download" aria-label="Download ${esc(ent.name)}">${iconSvg('download', 12)}</a>
                              <button type="button" class="gb-mini-btn danger" data-comp-del="${esc(ent.relPath)}" title="Delete" aria-label="Delete ${esc(ent.name)}">${iconSvg('trash', 12)}</button>
                            </div>
                          </div>`;
                        })
                        .join('')}
                    </div>`
                  : `<p class="gb-muted-copy">${scope === 'shared' ? 'Shared files are available to every Bot.' : `Files ${esc(bot.name)} saves or downloads appear here.`}</p>`
              }

              ${
                ui.compPreview && ui.compPreview.scope === scope
                  ? `<div class="gb-comp-preview-box">
                      <div class="gb-row-top">
                        <span class="gb-item-title">${esc(ui.compPreview.name)}</span>
                        <button type="button" class="gb-mini-btn" id="btnCloseCompPreview" aria-label="Close preview">${iconSvg('close', 12)}</button>
                      </div>
                      ${
                        ui.compPreview.isImage
                          ? `<img class="gb-comp-preview-img" src="${esc(withTokenUrl(`/api/artifact-embed?path=${encodeURIComponent(ui.compPreview.absPath)}`))}" alt="${esc(ui.compPreview.name)}" />`
                          : ui.compPreview.content !== null
                            ? `<pre class="gb-comp-preview-pre" tabindex="0"><code>${esc(ui.compPreview.content.slice(0, 4000))}${ui.compPreview.truncated || ui.compPreview.content.length > 4000 ? '\n…' : ''}</code></pre>`
                            : `<div class="gb-item-sub">${esc(formatFileSize(ui.compPreview.size))} — click Download to open.</div>`
                      }
                    </div>`
                  : ''
              }
            </div>`
          : ''
      }

      ${
        isAdvanced && (recentCmds.length || visitedUrls.length)
          ? `<details class="gb-details">
              <summary>Recent activity (${recentCmds.length + visitedUrls.length})</summary>
              <div class="gb-list-stack" style="margin-top:8px">
                ${visitedUrls
                  .map((u) => `<div class="gb-item-row"><span class="gb-menu-label" style="min-width:0">${iconSvg('globe', 12)}<span class="gb-item-sub gb-mono" style="color:var(--text-1)">${esc(u)}</span></span></div>`)
                  .join('')}
                ${recentCmds
                  .map((c) => `<div class="gb-item-row"><span class="gb-menu-label" style="min-width:0">${iconSvg('terminal', 12)}<span class="gb-item-sub gb-mono" style="color:var(--text-1)">${esc(c.command)}</span></span></div>`)
                  .join('')}
              </div>
            </details>`
          : ''
      }
    `;
  } else if (tab === 'memory') {
    const shownMem = ui.showAllMem ? confirmedMems : confirmedMems.slice(0, 8);
    const secMems = section?.memories || [];
    const journalItems = (bot.memoryJournal || []).filter((j) => !j.reverted);

    tabBodyHtml = `
      ${
        unreviewedMems.length
          ? `<div class="gb-panel-section">
              <span class="gb-sec-title">${esc(bot.name)} noticed (${unreviewedMems.length})</span>
              <div class="gb-list-stack">
                ${unreviewedMems
                  .map(
                    (m) => `<div class="gb-idea-card">
                      <div class="gb-item-sub" style="white-space:normal;color:var(--text-1)" dir="auto">${esc(m.content)}</div>
                      <div class="gb-receipt-actions">
                        <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-confirm-mem="${esc(m.id)}">Remember</button>
                        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-del-mem="${esc(m.id)}">Skip</button>
                      </div>
                    </div>`
                  )
                  .join('')}
              </div>
            </div>`
          : ''
      }

      <div class="gb-panel-section">
        <span class="gb-sec-title">Remembered (${confirmedMems.length})</span>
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
                        <button type="button" class="gb-mini-btn ${m.pinned ? 'active' : ''}" data-pin-mem="${esc(m.id)}" data-pinned="${m.pinned ? '1' : '0'}" title="${m.pinned ? 'Unpin' : 'Pin'}" aria-label="${m.pinned ? 'Unpin' : 'Pin'} note">${iconSvg(m.pinned ? 'pinFilled' : 'pin', 12)}</button>
                        <button type="button" class="gb-mini-btn danger" data-del-mem="${esc(m.id)}" title="Forget" aria-label="Forget note">${iconSvg('trash', 12)}</button>
                      </div>
                    </div>`
                  )
                  .join('')}
              </div>`
            : `<p class="gb-muted-copy">Tell ${esc(bot.name)} your preferences in chat, or add a note below.</p>`
        }
        ${confirmedMems.length > 8 ? `<button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnToggleAllMem">${ui.showAllMem ? 'Show less' : `Show all (${confirmedMems.length})`}</button>` : ''}
        <form id="formAddBotMem" class="gb-select-row" style="margin-top:4px">
          <label for="newBotMemInput" class="visually-hidden">Add note for ${esc(bot.name)}</label>
          <input type="text" id="newBotMemInput" class="gb-input" dir="auto" placeholder="Add something to remember…" />
          <button type="submit" class="gb-btn gb-btn-sm">Save</button>
        </form>
      </div>

      ${
        section
          ? `<div class="gb-panel-section">
              <span class="gb-sec-title">Shared in ${esc(section.name)}</span>
              ${
                secMems.length
                  ? `<div class="gb-list-stack">${secMems
                      .map(
                        (sm) => `<div class="gb-item-row">
                          <span class="gb-item-sub" style="white-space:normal;color:var(--text-1);flex:1" dir="auto">${esc(sm.content)}</span>
                          <button type="button" class="gb-mini-btn danger" data-del-secmem="${esc(sm.id)}" data-sec-id="${esc(section.id)}" aria-label="Remove section note">${iconSvg('trash', 12)}</button>
                        </div>`
                      )
                      .join('')}</div>`
                  : `<p class="gb-muted-copy">Shared across every Bot in ${esc(section.name)}.</p>`
              }
              <form id="formAddSecMem" class="gb-select-row" data-sec-id="${esc(section.id)}" style="margin-top:4px">
                <label for="newSecMemInput" class="visually-hidden">Add ${esc(section.name)} note</label>
                <input type="text" id="newSecMemInput" class="gb-input" dir="auto" placeholder="Add a note for ${esc(section.name)}…" />
                <button type="submit" class="gb-btn gb-btn-sm">Add</button>
              </form>
            </div>`
          : ''
      }

      <details class="gb-details">
        <summary>Organize memory</summary>
        <div class="gb-stack" style="margin-top:10px">
          <div style="display:flex;flex-wrap:wrap;gap:6px">
            <button type="button" class="gb-btn gb-btn-sm" id="btnRunDream">${iconSvg('sparkles', 12)}<span>Find preferences</span></button>
            <button type="button" class="gb-btn gb-btn-sm" id="btnTidyMem">Clean up</button>
          </div>
          ${
            journalItems.length
              ? `<div class="gb-list-stack">${journalItems
                  .slice(0, 5)
                  .map((j) => `<div class="gb-item-row"><span class="gb-item-sub" style="flex:1">${esc(j.summary)}</span><button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-revert-mj="${esc(j.id)}">Undo</button></div>`)
                  .join('')}</div>`
              : ''
          }
        </div>
      </details>
    `;
  } else {
    const pp = ui.promptPreviewKey === `${bot.id}:${snapshot?.version || 0}` ? ui.promptPreview : null;
    const stablePct = pp && pp.totalBytes ? Math.round((pp.stableBytes / pp.totalBytes) * 100) : 70;

    tabBodyHtml = `
      <div class="gb-panel-section">
        <div class="gb-panel-section-head">
          <span class="gb-sec-title">Files &amp; links</span>
          ${sortedLib.length > 8 ? `<button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnToggleAllLib">${ui.showAllLib ? 'Less' : 'All'}</button>` : ''}
        </div>
        ${
          shownLib.length
            ? `<div class="gb-list-stack">${shownLib
                .map((it) =>
                  it.url
                    ? `<div class="gb-item-row"><a class="gb-item-title" style="flex:1" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">${esc(it.title)}</a><button type="button" class="gb-mini-btn ${it.pinned ? 'active' : ''}" data-pin-lib="${esc(it.id)}" data-pinned="${it.pinned ? '1' : '0'}" aria-label="${it.pinned ? 'Unpin' : 'Pin'} ${esc(it.title)}">${iconSvg(it.pinned ? 'pinFilled' : 'pin', 12)}</button></div>`
                    : `<div class="gb-item-row"><button type="button" class="gb-btn-ghost" style="border:none;padding:0;text-align:start;flex:1;min-width:0" data-open-file="${esc(it.path || '')}" title="${esc(it.path || '')}"><span class="gb-item-title">${esc(it.title)}</span></button><button type="button" class="gb-mini-btn ${it.pinned ? 'active' : ''}" data-pin-lib="${esc(it.id)}" data-pinned="${it.pinned ? '1' : '0'}" aria-label="${it.pinned ? 'Unpin' : 'Pin'} ${esc(it.title)}">${iconSvg(it.pinned ? 'pinFilled' : 'pin', 12)}</button></div>`
                )
                .join('')}</div>`
            : `<p class="gb-muted-copy">Files and links ${esc(bot.name)} creates or references appear here.</p>`
        }
      </div>

      ${
        allSkills.length
          ? `<div class="gb-panel-section">
              <span class="gb-sec-title">Skills</span>
              <div class="gb-nav-group">${allSkills
                .map((sk) => {
                  const assigned = assignedSlugs.has(sk.slug);
                  return `<div class="gb-nav-row">
                    <span class="gb-nav-row-title">${esc(sk.title)}</span>
                    <div class="gb-receipt-actions">
                      <label class="gb-switch">
                        <input type="checkbox" ${assigned ? 'checked' : ''} data-toggle-bot-skill="${esc(sk.slug)}" aria-label="Enable ${esc(sk.title)}" />
                        <span class="gb-switch-track"></span>
                      </label>
                      <button type="button" class="gb-btn gb-btn-sm" data-use-skill="${esc(sk.slug)}">Run</button>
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
                <span class="gb-item-title">Prompt size</span>
                <span class="gb-mono gb-item-sub">${(pp.totalBytes / 1024).toFixed(1)} KB · ~${pp.estimatedTokens} tok</span>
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
              <summary>Previous versions (${bot.revisions.length})</summary>
              <div class="gb-list-stack" style="margin-top:8px">${bot.revisions
                .slice(0, 5)
                .map((rev) => `<div class="gb-item-row"><div><div class="gb-item-title">${esc(rev.summary || 'Saved version')}</div><div class="gb-item-sub">${esc(relTime(rev.timestamp))}</div></div><button type="button" class="gb-btn gb-btn-sm" data-restore-rev="${esc(rev.id)}">Restore</button></div>`)
                .join('')}</div>
            </details>`
          : ''
      }
    `;
  }

  $('drawerBody').innerHTML = `${heroHtml}${tabBodyHtml}`;
}
