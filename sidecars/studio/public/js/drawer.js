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
  const liveConv = bot.activeConversationId && !String(bot.activeConversationId).startsWith('dry_') ? bot.activeConversationId : null;
  $('drawerTitle').textContent = `${bot.name}'s workspace`;

  $('drawerBody').innerHTML = `
    <div class="gb-drawer-hero" style="--av-color:${esc(bot.color || '#3B82F6')}">
      <button type="button" class="gb-hero-mascot-btn" id="btnToggleAvatarPick" title="Change icon">
        ${renderAvatar(bot, 'bot', 54)}
      </button>
      <input type="text" class="gb-hero-name" id="drawerBotName" value="${esc(bot.name)}" aria-label="Bot name" />
      ${bot.label ? `<div class="gb-hero-job">${esc(bot.label)}</div>` : ''}
      <div class="gb-hero-pills">
        <button type="button" class="gb-pill-btn ${bot.pinned ? 'active' : ''}" id="btnDrawerPinBot">
          ${iconSvg(bot.pinned ? 'pinFilled' : 'pin', 12)}
          <span>${bot.pinned ? 'Pinned' : 'Pin'}</span>
        </button>
        <button type="button" class="gb-pill-btn" id="btnDrawerEditBot">
          ${iconSvg('edit', 12)}
          <span>Edit</span>
        </button>
      </div>
      ${
        ui.avatarPickerOpen
          ? `<div class="gb-style-pickers" style="margin-top:6px">
              <div class="gb-mascot-row">${MASCOTS.map((m) => `<button type="button" class="gb-mascot-choice ${bot.mascot === m ? 'active' : ''}" data-set-mascot="${m}" title="${MASCOT_LABELS[m] || m}" aria-label="${MASCOT_LABELS[m] || m}">${mascotSvg(m, bot.color, 24)}</button>`).join('')}</div>
              <div class="gb-color-row">${COLORS.map((c) => `<button type="button" class="gb-swatch ${bot.color === c ? 'active' : ''}" style="background:${c}" data-set-color="${c}"></button>`).join('')}</div>
            </div>`
          : ''
      }
    </div>

    <div class="gb-field-row">
      <div class="gb-sec-title" style="margin-bottom:4px">Section</div>
      <div class="gb-select-row">
        <select id="drawerBotSection" class="gb-select" aria-label="Bot section">
          <option value="">No section</option>
          ${sections.map((s) => `<option value="${esc(s.id)}" ${bot.sectionId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
        </select>
        <button type="button" class="gb-btn gb-btn-sm" id="btnDrawerNewSection" title="New section">New</button>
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
                  <label class="gb-switch" data-stop="1"><input type="checkbox" ${r.enabled ? 'checked' : ''} data-rt-toggle="${esc(r.id)}" data-on="${r.enabled ? '1' : '0'}" /><span class="gb-switch-track"></span></label>
                </div>`
              )
              .join('')}</div>`
          : `<p class="gb-muted-copy">Ask ${esc(bot.name)} in chat to schedule any recurring task.</p>`
      }
    </div>

    ${
      bot.library?.length
        ? `<div>
            <div class="gb-sec-title">Files &amp; links (${bot.library.length})</div>
            <div class="gb-list-stack">${bot.library
              .slice(0, 6)
              .map((it) =>
                it.url
                  ? `<a class="gb-item-row click" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer"><span class="gb-item-title">${esc(it.title)}</span></a>`
                  : `<div class="gb-item-row"><span class="gb-item-title">${esc(it.title)}</span></div>`
              )
              .join('')}</div>
          </div>`
        : ''
    }

    <div>
      <div class="gb-sec-title">Memory (${bot.memories?.length || 0})</div>
      ${
        bot.memories?.length
          ? `<div class="gb-list-stack">${bot.memories
              .slice(0, 5)
              .map((m) => `<div class="gb-item-row"><span class="gb-item-sub" style="white-space:normal;color:var(--text-1)">${esc(m.content)}</span></div>`)
              .join('')}</div>`
          : `<p class="gb-muted-copy">Tell ${esc(bot.name)} your preferences in chat — it remembers automatically.</p>`
      }
    </div>

    <div class="gb-drawer-foot">
      <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" id="btnResetBot">Reset chat</button>
      <button type="button" class="gb-btn-danger-link" id="btnDeleteBot">Delete Bot</button>
    </div>
  `;
}
