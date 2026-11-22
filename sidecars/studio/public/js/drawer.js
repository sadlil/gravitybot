// Slim on-demand Workspace & Details drawer (pinning, section assignment, quick edit, live workspace, routines, library, memory).

function renderDrawer(force = false) {
  if (!ui.drawerOpen) return;
  const cur = getSelected();
  if (!cur) return;
  if (!force && $('gbDrawer')?.contains(document.activeElement)) return;

  if (cur.type === 'group') {
    const g = cur.item;
    const members = (g.memberIds || []).map(getBot).filter(Boolean);
    const available = getBots().filter((b) => !g.memberIds.includes(b.id));
    $('drawerTitle').textContent = 'Group';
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
      <div>
        <div class="gb-sec-title">Members (${members.length})</div>
        <div class="gb-list-stack">
          ${members
            .map(
              (m) => `<div class="gb-item-row">
                <span style="display:flex;align-items:center;gap:8px">${mascotSvg(m.mascot, m.color, 20)} <span>${esc(m.name)}</span></span>
                ${members.length > 2 ? `<button type="button" class="gb-btn-danger-link" data-grp-rem="${esc(m.id)}">Remove</button>` : ''}
              </div>`
            )
            .join('')}
        </div>
        ${
          available.length && members.length < 6
            ? `<div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:5px">${available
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

  const bot = cur.item;
  const routines = (snapshot.routines || []).filter((r) => r.botId === bot.id);
  const sections = getSections();
  const botSkills = (snapshot.skills || []).filter((s) => (bot.skills || []).includes(s.slug) || !(s.assignedBots || []).length);
  const liveConv = bot.activeConversationId && !String(bot.activeConversationId).startsWith('dry_') ? bot.activeConversationId : null;
  const sortedLib = [...(bot.library || [])].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  const shownLib = ui.showAllLib ? sortedLib : sortedLib.slice(0, 6);
  const sortedMem = [...(bot.memories || [])].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  const shownMem = ui.showAllMem ? sortedMem : sortedMem.slice(0, 5);
  const modelLabel = !bot.model || bot.model === 'auto' ? 'Auto (Pro)' : bot.model;
  $('drawerTitle').textContent = `${bot.name}'s workspace`;

  $('drawerBody').innerHTML = `
    <div class="gb-drawer-hero" style="--av-color:${esc(bot.color || '#3B82F6')}">
      <button type="button" class="gb-hero-mascot-btn" id="btnToggleAvatarPick" title="Change icon" aria-label="Change ${esc(bot.name)} icon" aria-expanded="${Boolean(ui.avatarPickerOpen)}">
        ${renderAvatar(bot, 'bot', 54)}
      </button>
      <input type="text" class="gb-hero-name" id="drawerBotName" value="${esc(bot.name)}" aria-label="Bot name" />
      ${bot.label ? `<div class="gb-hero-job">${esc(bot.label)} · ${esc(modelLabel)}</div>` : `<div class="gb-hero-job">Model: ${esc(modelLabel)}</div>`}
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
          <span>Duplicate</span>
        </button>
      </div>
      ${
        ui.avatarPickerOpen
          ? `<div class="gb-style-pickers" style="margin-top:6px">
              <div class="gb-mascot-row">${MASCOTS.map((m) => `<button type="button" class="gb-mascot-choice ${bot.mascot === m ? 'active' : ''}" data-set-mascot="${m}" title="${MASCOT_LABELS[m] || m}" aria-label="${MASCOT_LABELS[m] || m}" aria-pressed="${bot.mascot === m}">${mascotSvg(m, bot.color, 24)}</button>`).join('')}</div>
              <div class="gb-color-row">${COLORS.map((c) => `<button type="button" class="gb-swatch ${bot.color === c ? 'active' : ''}" style="background:${c}" data-set-color="${c}" aria-label="${esc(COLOR_NAMES[c] || c)} color" aria-pressed="${bot.color === c}"></button>`).join('')}</div>
            </div>`
          : ''
      }
    </div>

    <div class="gb-field-row">
      <label for="drawerBotSection" class="gb-sec-title" style="margin-bottom:4px">Section</label>
      <div class="gb-select-row">
        <select id="drawerBotSection" class="gb-select">
          <option value="">No section</option>
          ${sections.map((s) => `<option value="${esc(s.id)}" ${bot.sectionId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
        </select>
        <button type="button" class="gb-btn gb-btn-sm" id="btnDrawerNewSection" title="New section">New</button>
      </div>
    </div>

    <div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px">
        <span class="gb-sec-title" style="margin-bottom:0">Job &amp; boundaries</span>
        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnDrawerEditInstructions" style="height:22px;padding:0 6px">Edit</button>
      </div>
      <div class="gb-item-row" style="flex-direction:column;align-items:flex-start;gap:5px">
        <div class="gb-item-sub" style="white-space:normal;color:var(--text-1)">${bot.instructions ? esc(bot.instructions.slice(0, 220)) + (bot.instructions.length > 220 ? '…' : '') : `Tell ${esc(bot.name)} its job in chat or click Edit.`}</div>
        ${
          (bot.antiJobs?.length || 0) + (bot.approvalBoundaries?.length || 0) > 0
            ? `<div class="gb-item-sub">${bot.antiJobs?.length ? `${bot.antiJobs.length} Never-do` : ''}${bot.antiJobs?.length && bot.approvalBoundaries?.length ? ' · ' : ''}${bot.approvalBoundaries?.length ? `${bot.approvalBoundaries.length} Ask-first` : ''}</div>`
            : ''
        }
      </div>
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
        ${liveConv ? `<button type="button" class="gb-comp-btn" id="btnWatchConv" data-conv="${esc(liveConv)}">Watch live</button>` : `<span style="opacity:.6">Standby</span>`}
      </div>
    </div>

    <div>
      <div class="gb-sec-title">Routines (${routines.length})</div>
      ${
        routines.length
          ? `<div class="gb-list-stack">${routines
              .map(
                (r) => `<div class="gb-item-row click" data-open-rt="${esc(r.id)}">
                  <div style="min-width:0;flex:1">
                    <div class="gb-item-title">${esc(r.name)}</div>
                    <div class="gb-item-sub">${esc(r.scheduleText)}</div>
                  </div>
                  <label class="gb-switch" data-stop="1"><input type="checkbox" aria-label="Enable ${esc(r.name)}" ${r.enabled ? 'checked' : ''} data-rt-toggle="${esc(r.id)}" data-on="${r.enabled ? '1' : '0'}" /><span class="gb-switch-track"></span></label>
                </div>`
              )
              .join('')}</div>`
          : `<p class="gb-muted-copy">Ask ${esc(bot.name)} in chat to schedule any recurring task.</p>`
      }
    </div>

    ${
      botSkills.length
        ? `<div>
            <div class="gb-sec-title">Skills (${botSkills.length})</div>
            <div class="gb-list-stack">${botSkills
              .map(
                (sk) => `<div class="gb-item-row">
                  <div style="min-width:0;flex:1">
                    <div class="gb-item-title">${esc(sk.title)}</div>
                    <div class="gb-item-sub">/${esc(sk.slug)}</div>
                  </div>
                  <button type="button" class="gb-btn gb-btn-sm" data-use-skill="${esc(sk.slug)}">Use</button>
                </div>`
              )
              .join('')}</div>
          </div>`
        : ''
    }

    ${
      sortedLib.length
        ? `<div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
              <span class="gb-sec-title" style="margin-bottom:0">Files &amp; links (${sortedLib.length})</span>
              ${sortedLib.length > 6 ? `<button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnToggleAllLib" style="height:22px;padding:0 6px">${ui.showAllLib ? 'Show less' : 'Show all'}</button>` : ''}
            </div>
            <div class="gb-list-stack">${shownLib
              .map((it) =>
                it.url
                  ? `<div class="gb-item-row"><a class="gb-item-title" style="flex:1" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">${esc(it.title)}</a><button type="button" class="gb-mini-btn ${it.pinned ? 'active' : ''}" data-pin-lib="${esc(it.id)}" data-pinned="${it.pinned ? '1' : '0'}" aria-label="${it.pinned ? 'Unpin' : 'Pin'} ${esc(it.title)}">${iconSvg(it.pinned ? 'pinFilled' : 'pin', 12)}</button></div>`
                  : `<div class="gb-item-row"><button type="button" class="gb-btn-ghost" style="border:none;padding:0;text-align:start;flex:1;min-width:0" data-open-file="${esc(it.path || '')}" title="${esc(it.path || '')}"><span class="gb-item-title" style="display:block">${esc(it.title)}</span></button><button type="button" class="gb-mini-btn ${it.pinned ? 'active' : ''}" data-pin-lib="${esc(it.id)}" data-pinned="${it.pinned ? '1' : '0'}" aria-label="${it.pinned ? 'Unpin' : 'Pin'} ${esc(it.title)}">${iconSvg(it.pinned ? 'pinFilled' : 'pin', 12)}</button></div>`
              )
              .join('')}</div>
          </div>`
        : ''
    }

    <div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
        <span class="gb-sec-title" style="margin-bottom:0">Memory (${sortedMem.length})</span>
        ${sortedMem.length > 5 ? `<button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnToggleAllMem" style="height:22px;padding:0 6px">${ui.showAllMem ? 'Show less' : 'Show all'}</button>` : ''}
      </div>
      ${
        shownMem.length
          ? `<div class="gb-list-stack" style="margin-bottom:8px">${shownMem
              .map(
                (m) => `<div class="gb-item-row" style="align-items:flex-start">
                  <span class="gb-item-sub" style="white-space:normal;color:var(--text-1);flex:1">${m.pinned ? '📌 ' : ''}${esc(m.content)}</span>
                  <div style="display:flex;gap:2px;flex-shrink:0">
                    <button type="button" class="gb-mini-btn ${m.pinned ? 'active' : ''}" data-pin-mem="${esc(m.id)}" data-pinned="${m.pinned ? '1' : '0'}" aria-label="${m.pinned ? 'Unpin' : 'Pin'} memory">${iconSvg(m.pinned ? 'pinFilled' : 'pin', 12)}</button>
                    <button type="button" class="gb-mini-btn danger" data-del-mem="${esc(m.id)}" aria-label="Delete memory">${iconSvg('trash', 12)}</button>
                  </div>
                </div>`
              )
              .join('')}</div>`
          : `<p class="gb-muted-copy" style="margin-bottom:8px">Tell ${esc(bot.name)} your preferences in chat — or add one below.</p>`
      }
      <form id="formAddBotMem" style="display:flex;gap:6px">
        <label for="newBotMemInput" class="visually-hidden">Add memory for ${esc(bot.name)}</label>
        <input type="text" id="newBotMemInput" class="gb-input" placeholder="Remember a rule or fact…" />
        <button type="submit" class="gb-btn gb-btn-sm">Save</button>
      </form>
    </div>

    ${
      bot.worklog?.length
        ? `<details class="gb-details">
            <summary>Recent work log (${bot.worklog.length})</summary>
            <div class="gb-list-stack" style="margin-top:8px">${bot.worklog
              .slice(0, 8)
              .map(
                (w) => `<div class="gb-item-row">
                  <span class="gb-run-pill ${w.status === 'completed' ? 'succeeded' : w.status === 'blocked' ? 'failed' : 'running'}">${esc(w.status)}</span>
                  <span class="gb-item-sub" style="flex:1">${esc(w.summary || w.title)}</span>
                </div>`
              )
              .join('')}</div>
          </details>`
        : ''
    }

    <div class="gb-drawer-foot">
      <div style="display:flex;gap:6px">
        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnClearBot">Clear</button>
        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnResetBot">Reset chat</button>
      </div>
      <button type="button" class="gb-btn-danger-link" id="btnDeleteBot">Delete Bot</button>
    </div>
  `;
}
