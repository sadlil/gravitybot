// Clean, Resizable Bot Details Panel (Overview · Memory · Library — matching calm grouped card aesthetic).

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
  const tab = ['overview', 'memory', 'library'].includes(ui.drawerTab) ? ui.drawerTab : 'overview';
  const isAdvanced = snapshot?.settings?.interfaceMode === 'advanced';
  const routines = (snapshot.routines || []).filter((r) => r.botId === bot.id);
  const sections = getSections();
  const section = bot.sectionId ? getSection(bot.sectionId) : null;
  const allSkills = snapshot.skills || [];
  const assignedSlugs = new Set(bot.skills || []);
  const liveConv = bot.activeConversationId && !String(bot.activeConversationId).startsWith('dry_') ? bot.activeConversationId : null;
  const memories = bot.memories || [];
  const unreviewedMems = memories.filter((m) => m.reviewState === 'unreviewed');
  const confirmedMems = [...memories.filter((m) => m.reviewState !== 'unreviewed')].sort(
    (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
  );
  const ideas = (bot.suggestedIdeas || []).filter((i) => !i.dismissed);
  const sortedLib = [...(bot.library || [])].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  const shownLib = ui.showAllLib ? sortedLib : sortedLib.slice(0, 8);

  if (tab === 'library' && isAdvanced) ensurePromptPreviewLoaded(bot);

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

      <div class="gb-panel-section">
        <span class="gb-sec-title">Workspace</span>
        <div class="gb-nav-group">
          <div class="gb-nav-row">
            <div class="gb-nav-row-meta">
              <span class="gb-nav-row-title">${esc(bot.name)}'s workspace</span>
              <span class="gb-nav-row-sub">${bot.status === 'working' ? esc(bot.statusText || 'Working…') : liveConv ? 'Active' : 'Ready'}</span>
            </div>
            ${
              liveConv
                ? `<button type="button" class="gb-btn gb-btn-sm" id="btnWatchConv" data-conv="${esc(liveConv)}">Watch</button>`
                : `<span class="gb-computer-mini" aria-hidden="true">${mascotSvg(bot.mascot, bot.color, 18)}</span>`
            }
          </div>
        </div>
      </div>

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
              <option value="auto" ${!bot.model || bot.model === 'auto' ? 'selected' : ''}>Auto</option>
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
