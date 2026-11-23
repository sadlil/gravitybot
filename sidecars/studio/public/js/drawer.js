// 3-tab Bot Workspace Inspector (Overview, Memory & Files, Work & Skills) with Simple/Advanced prompt gauge, revisions, and dry-run reset preview.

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
    $('drawerTitle').textContent = 'Group room';
    $('drawerBody').innerHTML = `
      <div class="gb-drawer-hero">
        ${renderAvatar(g, 'group', 44)}
        <input type="text" class="gb-hero-name" id="drawerGroupName" value="${esc(g.name)}" aria-label="Group name" />
        <div class="gb-hero-pills">
          <button type="button" class="gb-pill-btn ${g.pinned ? 'active' : ''}" id="btnDrawerPinGroup">
            ${iconSvg(g.pinned ? 'pinFilled' : 'pin', 12)}
            <span>${g.pinned ? 'Pinned' : 'Pin'}</span>
          </button>
        </div>
      </div>

      <div class="gb-inspector-cards">
        <div class="gb-ins-card">
          <div class="gb-ins-head"><span class="gb-ins-tag">Routing &amp; Section</span></div>
          <div class="gb-stack" style="gap:8px;margin-top:4px">
            <div class="gb-field-row">
              <label for="drawerGroupSection" class="gb-field-label">Section</label>
              <select id="drawerGroupSection" class="gb-select">
                <option value="">No section</option>
                ${sections.map((s) => `<option value="${esc(s.id)}" ${g.sectionId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
              </select>
            </div>
            <div class="gb-field-row">
              <label for="drawerGroupMode" class="gb-field-label">Who responds by default</label>
              <select id="drawerGroupMode" class="gb-select">
                <option value="smart" ${mode === 'smart' ? 'selected' : ''}>Smart (best expertise match)</option>
                <option value="lead" ${mode === 'lead' ? 'selected' : ''}>Lead Bot only</option>
                <option value="mentions" ${mode === 'mentions' ? 'selected' : ''}>@Mentions only</option>
                <option value="everyone" ${mode === 'everyone' ? 'selected' : ''}>Everyone</option>
              </select>
            </div>
            <div class="gb-field-row">
              <label for="drawerGroupLead" class="gb-field-label">Room Lead</label>
              <select id="drawerGroupLead" class="gb-select">
                ${members.map((m) => `<option value="${esc(m.id)}" ${(g.leadBotId || members[0]?.id) === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>

        <div class="gb-ins-card">
          <div class="gb-ins-head"><span class="gb-ins-tag">Shared Room Bulletin</span></div>
          <form id="formGroupBulletin" class="gb-stack" style="gap:6px">
            <label for="drawerGroupBulletin" class="visually-hidden">Shared room bulletin</label>
            <textarea id="drawerGroupBulletin" class="gb-textarea" rows="2" placeholder="Shared goals, context, or rules for every Bot in this room…">${esc(g.instructions || '')}</textarea>
            <div style="display:flex;justify-content:flex-end">
              <button type="submit" class="gb-btn gb-btn-sm">Save bulletin</button>
            </div>
          </form>
        </div>
      </div>

      <div>
        <div class="gb-sec-title">Members (${members.length})</div>
        <div class="gb-list-stack">
          ${members
            .map((m) => {
              const onHold = pausedSet.has(m.id);
              const isLead = (g.leadBotId || members[0]?.id) === m.id;
              return `<div class="gb-item-row ${onHold ? 'gb-mem-row-muted' : ''}">
                <span class="gb-menu-label">
                  ${mascotSvg(m.mascot, m.color, 20)}
                  <span>${esc(m.name)}${isLead ? ' · Lead' : ''}${onHold ? ' (On hold)' : ''}</span>
                </span>
                <div class="gb-receipt-actions">
                  <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-grp-hold="${esc(m.id)}">${onHold ? 'Resume' : 'Hold'}</button>
                  ${members.length > 2 ? `<button type="button" class="gb-btn-danger-link" data-grp-rem="${esc(m.id)}">Remove</button>` : ''}
                </div>
              </div>`;
            })
            .join('')}
        </div>
        ${
          available.length && members.length < 6
            ? `<div class="gb-hero-pills" style="margin-top:8px">${available
                .map((b) => `<button type="button" class="gb-btn gb-btn-sm" data-grp-add="${esc(b.id)}">+ ${esc(b.name)}</button>`)
                .join('')}</div>`
            : ''
        }
      </div>
      <div class="gb-drawer-foot">
        <button type="button" class="gb-btn-danger-link" id="btnDelGroup">Delete group</button>
      </div>
    `;
    return;
  }

  const bot = cur.bot || cur.item;
  const tab = ui.drawerTab || 'overview';
  const isAdvanced = snapshot?.settings?.interfaceMode === 'advanced';
  const routines = (snapshot.routines || []).filter((r) => r.botId === bot.id);
  const activeRoutines = routines.filter((r) => r.enabled);
  const sections = getSections();
  const section = bot.sectionId ? getSection(bot.sectionId) : null;
  const isLead = Boolean(section && section.leadBotId === bot.id);
  const allSkills = snapshot.skills || [];
  const assignedSlugs = new Set(bot.skills || []);
  const liveConv = bot.activeConversationId && !String(bot.activeConversationId).startsWith('dry_') ? bot.activeConversationId : null;
  const memories = bot.memories || [];
  const unreviewedMems = memories.filter((m) => m.reviewState === 'unreviewed');
  const confirmedMems = [...memories.filter((m) => m.reviewState !== 'unreviewed')].sort(
    (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
  );
  const ideas = (bot.suggestedIdeas || []).filter((i) => !i.dismissed);
  const MODEL_LABELS = {
    auto: 'Auto (Hydrogen Med)',
    'gemini-4-hydrogen-medium': 'Hydrogen Med',
    'gemini-4-hydrogen-high': 'Hydrogen High',
    'gemini-4-hydrogen-xhigh': 'Hydrogen XHigh',
    'gemini-4-hydrogen-low': 'Hydrogen Low',
    flash_lite: 'Flash Lite',
    flash: 'Flash',
    pro: 'Pro'
  };
  const modelLabel = MODEL_LABELS[bot.model || 'auto'] || bot.model;

  if (tab === 'overview' && isAdvanced) ensurePromptPreviewLoaded(bot);

  $('drawerTitle').textContent = `${bot.name}'s workspace`;

  const heroHtml = `
    <div class="gb-drawer-hero" style="--av-color:${esc(bot.color || '#3B82F6')}">
      <button type="button" class="gb-hero-mascot-btn" id="btnToggleAvatarPick" title="Change icon" aria-label="Change ${esc(bot.name)} icon" aria-expanded="${Boolean(ui.avatarPickerOpen)}">
        ${renderAvatar(bot, 'bot', 52)}
      </button>
      <input type="text" class="gb-hero-name" id="drawerBotName" value="${esc(bot.name)}" aria-label="Bot name" />
      <div class="gb-hero-job">${bot.label ? `${esc(bot.label)} · ` : ''}${esc(modelLabel)}${isLead ? ' · Lead' : ''}</div>
      <div class="gb-hero-pills">
        <button type="button" class="gb-pill-btn ${bot.pinned ? 'active' : ''}" id="btnDrawerPinBot" aria-pressed="${Boolean(bot.pinned)}">
          ${iconSvg(bot.pinned ? 'pinFilled' : 'pin', 12)}
          <span>${bot.pinned ? 'Pinned' : 'Pin'}</span>
        </button>
        <button type="button" class="gb-pill-btn" id="btnDrawerEditBot">
          ${iconSvg('edit', 12)}
          <span>Edit</span>
        </button>
        <button type="button" class="gb-pill-btn" id="btnCloneBot" title="Duplicate Bot">
          ${iconSvg('copy', 12)}
          <span>Clone</span>
        </button>
        <button type="button" class="gb-pill-btn" id="btnDrawerExportBot" title="Export portable .md package">
          ${iconSvg('download', 12)}
          <span>.md</span>
        </button>
      </div>
      ${
        ui.avatarPickerOpen
          ? `<div class="gb-style-pickers">
              <div class="gb-mascot-row">${MASCOTS.map((m) => `<button type="button" class="gb-mascot-choice ${bot.mascot === m ? 'active' : ''}" data-set-mascot="${m}" title="${MASCOT_LABELS[m] || m}" aria-label="${MASCOT_LABELS[m] || m}" aria-pressed="${bot.mascot === m}">${mascotSvg(m, bot.color, 24)}</button>`).join('')}</div>
              <div class="gb-color-row">${COLORS.map((c) => `<button type="button" class="gb-swatch ${bot.color === c ? 'active' : ''}" style="background:${c}" data-set-color="${c}" aria-label="${esc(COLOR_NAMES[c] || c)} color" aria-pressed="${bot.color === c}"></button>`).join('')}</div>
            </div>`
          : ''
      }
    </div>

    <div class="gb-drawer-tabs" role="tablist" aria-label="Bot workspace sections">
      <button type="button" class="gb-drawer-tab ${tab === 'overview' ? 'active' : ''}" data-drawer-tab="overview" role="tab" aria-selected="${tab === 'overview'}">Overview</button>
      <button type="button" class="gb-drawer-tab ${tab === 'memory' ? 'active' : ''}" data-drawer-tab="memory" role="tab" aria-selected="${tab === 'memory'}">
        <span>Memory</span>
        ${unreviewedMems.length ? `<span class="gb-unread">${unreviewedMems.length}</span>` : memories.length ? `<span class="gb-tpl-tag">${memories.length}</span>` : ''}
      </button>
      <button type="button" class="gb-drawer-tab ${tab === 'work' ? 'active' : ''}" data-drawer-tab="work" role="tab" aria-selected="${tab === 'work'}">
        <span>Work</span>
        ${routines.length + (bot.skills?.length || 0) > 0 ? `<span class="gb-tpl-tag">${routines.length + (bot.skills?.length || 0)}</span>` : ''}
      </button>
    </div>
  `;

  let tabBodyHtml = '';

  if (tab === 'overview') {
    const doesSummary = [
      activeRoutines.length ? `${activeRoutines.length} active routine${activeRoutines.length === 1 ? '' : 's'}` : '',
      routines.length - activeRoutines.length > 0 ? `${routines.length - activeRoutines.length} paused` : '',
      (bot.skills || []).length ? `${bot.skills.length} skill${bot.skills.length === 1 ? '' : 's'}` : ''
    ].filter(Boolean).join(' · ') || 'Ad-hoc chat tasks';

    const wontParts = [
      ...(bot.antiJobs || []).map((x) => `Never: ${x}`),
      ...(bot.approvalBoundaries || []).map((x) => `Ask first: ${x}`)
    ];
    const wontSummary = wontParts.length
      ? wontParts.slice(0, 3).join(' · ') + (wontParts.length > 3 ? ` (+${wontParts.length - 3})` : '')
      : snapshot?.settings?.autoReview !== false
        ? 'Asks before risky pushes, deletes, deploys & external sends'
        : 'Standard workspace access';

    const pp = ui.promptPreviewKey === `${bot.id}:${snapshot?.version || 0}` ? ui.promptPreview : null;
    const stablePct = pp && pp.totalBytes ? Math.round((pp.stableBytes / pp.totalBytes) * 100) : 70;

    tabBodyHtml = `
      <div class="gb-overview-card">
        <div class="gb-ov-row">
          <span class="gb-ov-k">Who</span>
          <span class="gb-ov-v">${bot.instructions ? esc(bot.instructions.slice(0, 180)) + (bot.instructions.length > 180 ? '…' : '') : `No standing instructions yet — <a href="#" id="btnDrawerEditInstructions">add role</a> or tell ${esc(bot.name)} in chat.`}</span>
        </div>
        <div class="gb-ov-row">
          <span class="gb-ov-k">Does</span>
          <span class="gb-ov-v">${esc(doesSummary)}</span>
        </div>
        <div class="gb-ov-row">
          <span class="gb-ov-k">Reaches</span>
          <span class="gb-ov-v">${esc(snapshot.studioProject?.name || 'gravitybot/studio')}${section ? ` · Section: ${esc(section.name)}` : ''}</span>
        </div>
        <div class="gb-ov-row">
          <span class="gb-ov-k">Guards</span>
          <span class="gb-ov-v">${esc(wontSummary)}</span>
        </div>
      </div>

      ${
        ideas.length
          ? `<div class="gb-stack">
              ${ideas
                .slice(0, 2)
                .map(
                  (idea) => `<div class="gb-idea-card">
                    <div class="gb-item-title">${iconSvg('sparkles', 12)} Suggested ${esc(idea.kind)}: ${esc(idea.title)}</div>
                    <div class="gb-muted-copy">Requested ${idea.evidenceCount}× in chat.</div>
                    <div class="gb-receipt-actions">
                      <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-apply-idea="${esc(idea.id)}" data-idea-prompt="${esc(idea.prompt)}">Set up in chat</button>
                      <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-dismiss-idea="${esc(idea.id)}">Dismiss</button>
                    </div>
                  </div>`
                )
                .join('')}
            </div>`
          : ''
      }

      <div class="gb-field-row">
        <label for="drawerBotSection" class="gb-sec-title">Section &amp; Model</label>
        <div class="gb-select-row">
          <select id="drawerBotSection" class="gb-select" aria-label="Section">
            <option value="">No section</option>
            ${sections.map((s) => `<option value="${esc(s.id)}" ${bot.sectionId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
          </select>
          <button type="button" class="gb-btn gb-btn-sm" id="btnDrawerNewSection" title="New section">New</button>
        </div>
        <select id="drawerBotModel" class="gb-select" aria-label="Default model tier">
          <option value="auto" ${!bot.model || bot.model === 'auto' ? 'selected' : ''}>Model: Auto (Hydrogen Medium — Fast)</option>
          <option value="gemini-4-hydrogen-medium" ${bot.model === 'gemini-4-hydrogen-medium' ? 'selected' : ''}>Model: Hydrogen Medium</option>
          <option value="gemini-4-hydrogen-high" ${bot.model === 'gemini-4-hydrogen-high' ? 'selected' : ''}>Model: Hydrogen High</option>
          <option value="gemini-4-hydrogen-low" ${bot.model === 'gemini-4-hydrogen-low' ? 'selected' : ''}>Model: Hydrogen Low</option>
          <option value="flash_lite" ${bot.model === 'flash_lite' ? 'selected' : ''}>Model: Flash Lite</option>
          <option value="flash" ${bot.model === 'flash' ? 'selected' : ''}>Model: Flash</option>
          <option value="pro" ${bot.model === 'pro' ? 'selected' : ''}>Model: Pro</option>
        </select>
      </div>

      <div class="gb-computer-card">
        <div class="gb-comp-screen">
          <div class="gb-comp-dots"><i></i><i></i><i></i></div>
          <div>
            <div class="gb-comp-status">${bot.status === 'working' ? esc(bot.statusText || 'Working…') : bot.status === 'waiting' ? 'Waiting for your OK' : 'Ready in workspace'}</div>
            <div class="gb-comp-project">${esc(snapshot.studioProject?.name || 'gravitybot/studio')}</div>
          </div>
        </div>
        <div class="gb-comp-bar">
          <span>${liveConv ? 'Session active' : 'Computer control ready'}</span>
          ${liveConv ? `<button type="button" class="gb-comp-btn" id="btnWatchConv" data-conv="${esc(liveConv)}">Watch live</button>` : `<span>Standby</span>`}
        </div>
      </div>

      ${
        isAdvanced && pp
          ? `<div class="gb-gauge-wrap ${pp.heavyPrompt ? 'heavy' : ''}">
              <div class="gb-row-top">
                <span class="gb-item-title">What the model sees</span>
                <span class="gb-mono gb-item-sub">${(pp.totalBytes / 1024).toFixed(1)} KB · ~${pp.estimatedTokens} tok</span>
              </div>
              <div class="gb-gauge-bar" title="Stable prefix (${stablePct}%) vs Volatile turn context (${100 - stablePct}%)">
                <div class="gb-gauge-seg-stable" style="width:${stablePct}%"></div>
                <div class="gb-gauge-seg-vol" style="width:${100 - stablePct}%"></div>
              </div>
              ${pp.heavyPrompt ? `<div class="gb-apr-warn">Heavy prompt (&gt;24 KB) — consider running Tidy in Memory.</div>` : ''}
              <details class="gb-details">
                <summary>XML sections (${pp.sections.length})</summary>
                <div class="gb-list-stack">
                  ${pp.sections
                    .map(
                      (s) => `<div class="gb-item-row">
                        <span class="gb-mono gb-item-sub">&lt;${esc(s.id)}&gt;</span>
                        <span class="gb-item-sub">${s.bytes} B${s.volatile ? ' · vol' : ''}</span>
                      </div>`
                    )
                    .join('')}
                </div>
              </details>
            </div>`
          : ''
      }

      ${
        bot.revisions?.length
          ? `<details class="gb-details">
              <summary>Profile history (${bot.revisions.length})</summary>
              <div class="gb-list-stack">
                ${bot.revisions
                  .slice(0, 6)
                  .map(
                    (rev) => `<div class="gb-item-row">
                      <div>
                        <div class="gb-item-title">${esc(rev.summary || 'Saved version')}</div>
                        <div class="gb-item-sub">${esc(relTime(rev.timestamp))}</div>
                      </div>
                      <button type="button" class="gb-btn gb-btn-sm" data-restore-rev="${esc(rev.id)}">Restore</button>
                    </div>`
                  )
                  .join('')}
              </div>
            </details>`
          : ''
      }
    `;
  } else if (tab === 'memory') {
    const shownMem = ui.showAllMem ? confirmedMems : confirmedMems.slice(0, 8);
    const sortedLib = [...(bot.library || [])].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
    const shownLib = ui.showAllLib ? sortedLib : sortedLib.slice(0, 6);
    const secMems = section?.memories || [];

    tabBodyHtml = `
      ${
        unreviewedMems.length
          ? `<div>
              <div class="gb-sec-title">Noticed in chat — Confirm to activate (${unreviewedMems.length})</div>
              <div class="gb-list-stack">
                ${unreviewedMems
                  .map(
                    (m) => `<div class="gb-idea-card">
                      <div class="gb-item-sub">${esc(m.content)}</div>
                      <div class="gb-receipt-actions">
                        <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-confirm-mem="${esc(m.id)}">Confirm</button>
                        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-del-mem="${esc(m.id)}">Discard</button>
                      </div>
                    </div>`
                  )
                  .join('')}
              </div>
            </div>`
          : ''
      }

      <div>
        <div class="gb-row-top">
          <span class="gb-sec-title">Private memory (${confirmedMems.length})</span>
          <div class="gb-receipt-actions">
            <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnRunDream" title="Scan chats for preferences &amp; routine ideas">${iconSvg('sparkles', 12)}<span>Dream</span></button>
            <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnTidyMem" title="Archive expired &amp; duplicate notes">Tidy</button>
          </div>
        </div>
        ${
          shownMem.length
            ? `<div class="gb-list-stack">
                ${shownMem
                  .map(
                    (m) => `<div class="gb-item-row ${m.enabled === false ? 'gb-mem-row-muted' : ''}">
                      <div style="flex:1;min-width:0">
                        <div class="gb-item-sub" style="white-space:normal;color:var(--text-1)">${m.pinned ? '📌 ' : ''}${esc(m.content)}</div>
                        <div class="gb-mem-badges">
                          <span class="gb-tpl-tag">${esc(m.category || 'fact')}</span>
                          ${m.topic ? `<span class="gb-tpl-tag">#${esc(m.topic)}</span>` : ''}
                          ${m.expiresAt ? `<span class="gb-tpl-tag">until ${esc(m.expiresAt)}</span>` : ''}
                        </div>
                      </div>
                      <div class="gb-receipt-actions">
                        <label class="gb-switch" title="${m.enabled === false ? 'Muted' : 'Active'}">
                          <input type="checkbox" ${m.enabled !== false ? 'checked' : ''} data-mute-mem="${esc(m.id)}" data-enabled="${m.enabled !== false ? '1' : '0'}" aria-label="Toggle memory" />
                          <span class="gb-switch-track"></span>
                        </label>
                        <button type="button" class="gb-mini-btn ${m.pinned ? 'active' : ''}" data-pin-mem="${esc(m.id)}" data-pinned="${m.pinned ? '1' : '0'}" aria-label="${m.pinned ? 'Unpin' : 'Pin'} memory">${iconSvg(m.pinned ? 'pinFilled' : 'pin', 12)}</button>
                        <button type="button" class="gb-mini-btn danger" data-del-mem="${esc(m.id)}" aria-label="Delete memory">${iconSvg('trash', 12)}</button>
                      </div>
                    </div>`
                  )
                  .join('')}
              </div>`
            : `<p class="gb-muted-copy">Tell ${esc(bot.name)} preferences in chat, click Dream to extract, or add a note below.</p>`
        }
        ${confirmedMems.length > 8 ? `<button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnToggleAllMem">${ui.showAllMem ? 'Show less' : `Show all (${confirmedMems.length})`}</button>` : ''}
        <form id="formAddBotMem" class="gb-select-row">
          <label for="newBotMemInput" class="visually-hidden">Add memory for ${esc(bot.name)}</label>
          <input type="text" id="newBotMemInput" class="gb-input" placeholder="Remember a rule or fact… (optional: until YYYY-MM-DD)" />
          <button type="submit" class="gb-btn gb-btn-sm">Save</button>
        </form>
      </div>

      ${
        section
          ? `<div>
              <div class="gb-sec-title">Shared in ${esc(section.name)} (${secMems.length})</div>
              ${
                secMems.length
                  ? `<div class="gb-list-stack">
                      ${secMems
                        .map(
                          (sm) => `<div class="gb-item-row">
                            <span class="gb-item-sub" style="white-space:normal;color:var(--text-1);flex:1">${esc(sm.content)}</span>
                            <button type="button" class="gb-mini-btn danger" data-del-secmem="${esc(sm.id)}" data-sec-id="${esc(section.id)}" aria-label="Remove section memory">${iconSvg('trash', 12)}</button>
                          </div>`
                        )
                        .join('')}
                    </div>`
                  : `<p class="gb-muted-copy">Shared across every Bot in ${esc(section.name)}.</p>`
              }
              <form id="formAddSecMem" class="gb-select-row" data-sec-id="${esc(section.id)}">
                <label for="newSecMemInput" class="visually-hidden">Add ${esc(section.name)} memory</label>
                <input type="text" id="newSecMemInput" class="gb-input" placeholder="Add ${esc(section.name)} convention or decision…" />
                <button type="submit" class="gb-btn gb-btn-sm">Add</button>
              </form>
            </div>`
          : ''
      }

      ${
        bot.memoryJournal?.filter((j) => !j.reverted).length
          ? `<details class="gb-details">
              <summary>Memory journal (${bot.memoryJournal.filter((j) => !j.reverted).length})</summary>
              <div class="gb-list-stack">
                ${bot.memoryJournal
                  .filter((j) => !j.reverted)
                  .slice(0, 6)
                  .map(
                    (j) => `<div class="gb-item-row">
                      <span class="gb-item-sub" style="flex:1">${esc(j.summary)}</span>
                      <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-revert-mj="${esc(j.id)}">Undo</button>
                    </div>`
                  )
                  .join('')}
              </div>
            </details>`
          : ''
      }

      ${
        sortedLib.length
          ? `<div>
              <div class="gb-row-top">
                <span class="gb-sec-title">Files &amp; links (${sortedLib.length})</span>
                ${sortedLib.length > 6 ? `<button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnToggleAllLib">${ui.showAllLib ? 'Show less' : 'Show all'}</button>` : ''}
              </div>
              <div class="gb-list-stack">${shownLib
                .map((it) =>
                  it.url
                    ? `<div class="gb-item-row"><a class="gb-item-title" style="flex:1" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">${esc(it.title)}</a><button type="button" class="gb-mini-btn ${it.pinned ? 'active' : ''}" data-pin-lib="${esc(it.id)}" data-pinned="${it.pinned ? '1' : '0'}" aria-label="${it.pinned ? 'Unpin' : 'Pin'} ${esc(it.title)}">${iconSvg(it.pinned ? 'pinFilled' : 'pin', 12)}</button></div>`
                    : `<div class="gb-item-row"><button type="button" class="gb-btn-ghost" style="border:none;padding:0;text-align:start;flex:1;min-width:0" data-open-file="${esc(it.path || '')}" title="${esc(it.path || '')}"><span class="gb-item-title">${esc(it.title)}</span></button><button type="button" class="gb-mini-btn ${it.pinned ? 'active' : ''}" data-pin-lib="${esc(it.id)}" data-pinned="${it.pinned ? '1' : '0'}" aria-label="${it.pinned ? 'Unpin' : 'Pin'} ${esc(it.title)}">${iconSvg(it.pinned ? 'pinFilled' : 'pin', 12)}</button></div>`
                )
                .join('')}</div>
            </div>`
          : ''
      }
    `;
  } else {
    tabBodyHtml = `
      <div>
        <div class="gb-row-top">
          <span class="gb-sec-title">Routines (${routines.length})</span>
          <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnDrawerAskRoutine">+ Schedule</button>
        </div>
        ${
          routines.length
            ? `<div class="gb-list-stack">${routines
                .map((r) => {
                  const healthBadge =
                    r.health === 'needs_input'
                      ? `<span class="gb-run-pill running">Needs input</span>`
                      : r.health === 'auto_paused'
                        ? `<span class="gb-run-pill failed">Auto-paused</span>`
                        : r.accessMode === 'read_only'
                          ? `<span class="gb-tpl-tag">read-only</span>`
                          : '';
                  return `<div class="gb-item-row click" data-open-rt="${esc(r.id)}">
                    <div style="min-width:0;flex:1">
                      <div class="gb-row-top" style="margin-bottom:2px">
                        <span class="gb-item-title">${esc(r.name)}</span>
                        ${healthBadge}
                      </div>
                      <div class="gb-item-sub">${esc(r.scheduleText)}${r.quietWhenIdle ? ' · quiet' : ''}</div>
                    </div>
                    <label class="gb-switch" data-stop="1"><input type="checkbox" aria-label="Enable ${esc(r.name)}" ${r.enabled ? 'checked' : ''} data-rt-toggle="${esc(r.id)}" data-on="${r.enabled ? '1' : '0'}" /><span class="gb-switch-track"></span></label>
                  </div>`;
                })
                .join('')}</div>`
            : `<p class="gb-muted-copy">No routines yet — click + Schedule or ask ${esc(bot.name)} in chat.</p>`
        }
      </div>

      <div>
        <div class="gb-sec-title">Skills (${allSkills.length})</div>
        ${
          allSkills.length
            ? `<div class="gb-list-stack">${allSkills
                .map((sk) => {
                  const assigned = assignedSlugs.has(sk.slug);
                  return `<div class="gb-item-row">
                    <div style="min-width:0;flex:1">
                      <div class="gb-item-title">${esc(sk.title)}</div>
                      <div class="gb-item-sub">/${esc(sk.slug)}</div>
                    </div>
                    <div class="gb-receipt-actions">
                      <label class="gb-switch" title="${assigned ? 'Assigned to this Bot' : 'Assign skill'}">
                        <input type="checkbox" ${assigned ? 'checked' : ''} data-toggle-bot-skill="${esc(sk.slug)}" aria-label="Assign ${esc(sk.title)}" />
                        <span class="gb-switch-track"></span>
                      </label>
                      <button type="button" class="gb-btn gb-btn-sm" data-use-skill="${esc(sk.slug)}">Use</button>
                    </div>
                  </div>`;
                })
                .join('')}</div>`
            : `<p class="gb-muted-copy">Ask ${esc(bot.name)} to save any repeatable workflow as a <code>/skill</code>.</p>`
        }
      </div>

      ${
        bot.worklog?.length
          ? `<div>
              <div class="gb-sec-title">Recent work log (${bot.worklog.length})</div>
              <div class="gb-list-stack">${bot.worklog
                .slice(0, 10)
                .map(
                  (w) => `<div class="gb-item-row">
                    <span class="gb-run-pill ${w.status === 'completed' ? 'succeeded' : w.status === 'blocked' ? 'failed' : 'running'}">${esc(w.status)}</span>
                    <span class="gb-item-sub" style="flex:1">${esc(w.summary || w.title)}</span>
                  </div>`
                )
                .join('')}</div>
            </div>`
          : ''
      }
    `;
  }

  $('drawerBody').innerHTML = `
    ${heroHtml}
    ${tabBodyHtml}
    <div class="gb-drawer-foot">
      <div class="gb-receipt-actions">
        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnClearBot">Clear</button>
        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnResetBot">Reset chat</button>
      </div>
      <button type="button" class="gb-btn-danger-link" id="btnDeleteBot">Delete Bot</button>
    </div>
  `;
}
