// Sidebar roster: Highlighted Pinned Tiles/Rows, Unified Sections (Bots + Groups + Drag-Drop), Sub-threads, and Attention Badges.

function threadNeedsAttention(type, item) {
  if (type === 'bot') {
    if (pendingApprovalsForBot(item.id).length > 0) return true;
    if ((snapshot?.questions || []).some((q) => q.botId === item.id && q.status === 'pending')) return true;
    if ((snapshot?.routines || []).some((r) => r.botId === item.id && r.health === 'needs_input')) return true;
    return false;
  }
  if (type === 'subthread') {
    return (snapshot?.questions || []).some((q) => q.threadId === item.id && q.status === 'pending');
  }
  if (type === 'group') {
    if ((snapshot?.approvals || []).some((a) => a.threadId === item.id && a.status === 'pending')) return true;
    if ((snapshot?.questions || []).some((q) => q.threadId === item.id && q.status === 'pending')) return true;
  }
  return false;
}

function previewText(type, item) {
  const draftText = ui.drafts?.[item.id]?.text?.trim();
  if (type === 'bot') {
    if (pendingApprovalsForBot(item.id).length) return { text: 'Needs your OK', cls: 'attention' };
    if ((snapshot?.questions || []).some((q) => q.botId === item.id && q.status === 'pending')) {
      return { text: 'Asked a question', cls: 'attention' };
    }
    if ((snapshot?.routines || []).some((r) => r.botId === item.id && r.health === 'needs_input')) {
      return { text: 'Routine needs input', cls: 'attention' };
    }
    if (item.status === 'working') return { text: item.statusText || 'Working…', cls: 'working' };
  }
  if (draftText && ui.selectedId !== item.id) {
    return { text: `Draft: ${draftText}`, cls: 'draft' };
  }
  const msgs = item.messages || [];
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (m.role === 'activity') continue;
    if (m.role === 'approval') {
      const apr = (snapshot?.approvals || []).find((a) => a.id === m.approvalId);
      return { text: apr ? apr.title : 'Approval needed', cls: apr?.status === 'pending' ? 'attention' : '' };
    }
    if (m.role === 'question') {
      return { text: m.text || 'Question', cls: 'attention' };
    }
    if (m.role === 'task_link') {
      return { text: `Task: ${m.subthreadTitle || m.text}`, cls: '' };
    }
    if (m.text) return { text: stripMd(m.text), cls: '' };
  }
  return { text: item.label || 'New Bot', cls: '' };
}

function sortByRecent(items) {
  return [...items].sort((a, b) => Date.parse(b.lastMessageAt || 0) - Date.parse(a.lastMessageAt || 0));
}

function renderSubthreadRows(bot) {
  const subs = bot.subthreads || [];
  if (!subs.length) return '';
  const botSelected = ui.selectedId === bot.id;
  const subSelected = subs.some((st) => st.id === ui.selectedId);
  const hasUnreadSub = subs.some((st) => (Number(st.unreadCount) || 0) > 0);
  if (!botSelected && !subSelected && !hasUnreadSub) return '';

  return `
    <div class="gb-subthread-list">
      ${subs
        .slice(0, 8)
        .map((st) => {
          ui.sidebarOrder.push(st.id);
          const active = ui.selectedId === st.id;
          const unread = Number(st.unreadCount) || 0;
          return `
            <div class="gb-row gb-subthread-row ${active ? 'active' : ''}" data-thread-id="${esc(st.id)}" data-thread-type="subthread">
              <button type="button" class="gb-row-main" aria-current="${active ? 'true' : 'false'}" data-select-thread="${esc(st.id)}">
                <span class="gb-subthread-branch" aria-hidden="true">↳</span>
                <span class="gb-subthread-title">${esc(st.title)}</span>
                ${st.kind === 'task' ? `<span class="gb-tpl-tag">task</span>` : ''}
                ${unread > 0 ? `<span class="gb-unread">${unread}</span>` : ''}
              </button>
              <div class="gb-row-quick" data-stop="1">
                <button type="button" class="gb-mini-btn" data-quick-more="${esc(st.id)}" data-quick-type="subthread" title="Thread options" aria-label="Options for ${esc(st.title)}">${iconSvg('more', 12)}</button>
              </div>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderPinnedTile({ type, item }) {
  ui.sidebarOrder.push(item.id);
  const active = ui.selectedId === item.id;
  const unread = Number(item.unreadCount) || 0;
  const attn = threadNeedsAttention(type, item);
  const accent = type === 'bot' ? item.color || '#3B82F6' : '#6366F1';
  return `
    <div class="gb-row gb-pin-tile ${active ? 'active' : ''}" style="--av-color:${esc(accent)}" draggable="true" data-thread-id="${esc(item.id)}" data-thread-type="${type}">
      <button type="button" class="gb-row-main gb-pin-tile-main" aria-current="${active ? 'true' : 'false'}" data-select-thread="${esc(item.id)}">
        <div class="gb-pin-tile-top">
          ${renderAvatar(item, type, 28)}
          ${attn ? `<span class="gb-attn-badge" title="Needs your attention">!</span>` : unread > 0 ? `<span class="gb-unread">${unread}</span>` : ''}
        </div>
        <div class="gb-pin-tile-name">${esc(item.name)}</div>
      </button>
    </div>
  `;
}

function renderRosterRow({ type, item, highlighted = false, isSectionLead = false }) {
  ui.sidebarOrder.push(item.id);
  const active = ui.selectedId === item.id;
  const pv = previewText(type, item);
  const unread = Number(item.unreadCount) || 0;
  const attn = threadNeedsAttention(type, item);
  const renaming = ui.renamingId === item.id;
  const accent = type === 'bot' ? item.color || '#3B82F6' : '#6366F1';
  const section = item.sectionId ? getSection(item.sectionId) : null;

  const quickActions =
    type === 'bot'
      ? `<div class="gb-row-quick" data-stop="1">
          <button type="button" class="gb-mini-btn ${item.pinned ? 'active' : ''}" data-quick-pin="${esc(item.id)}" title="${item.pinned ? 'Unpin' : 'Pin & highlight'}" aria-label="${item.pinned ? 'Unpin' : 'Pin'} ${esc(item.name)}">${iconSvg(item.pinned ? 'pinFilled' : 'pin', 13)}</button>
          <button type="button" class="gb-mini-btn" data-quick-edit="${esc(item.id)}" title="Edit Bot" aria-label="Edit ${esc(item.name)}">${iconSvg('edit', 13)}</button>
          <button type="button" class="gb-mini-btn" data-quick-more="${esc(item.id)}" data-quick-type="bot" title="More" aria-label="More options for ${esc(item.name)}">${iconSvg('more', 13)}</button>
        </div>`
      : `<div class="gb-row-quick" data-stop="1">
          <button type="button" class="gb-mini-btn ${item.pinned ? 'active' : ''}" data-quick-pin-grp="${esc(item.id)}" title="${item.pinned ? 'Unpin' : 'Pin & highlight'}" aria-label="${item.pinned ? 'Unpin' : 'Pin'} ${esc(item.name)}">${iconSvg(item.pinned ? 'pinFilled' : 'pin', 13)}</button>
          <button type="button" class="gb-mini-btn" data-quick-more="${esc(item.id)}" data-quick-type="group" title="More" aria-label="More options for ${esc(item.name)}">${iconSvg('more', 13)}</button>
        </div>`;

  if (renaming) {
    return `
      <div class="gb-row ${highlighted ? 'gb-row-pinned' : ''} ${active ? 'active' : ''}" style="--av-color:${esc(accent)}" data-thread-id="${esc(item.id)}" data-thread-type="${type}">
        <div class="gb-row-main">
          ${renderAvatar(item, type, highlighted ? 36 : 32)}
          <div class="gb-row-body">
            <input type="text" class="gb-rename-input" aria-label="Rename ${esc(item.name)}" data-rename-id="${esc(item.id)}" data-rename-type="${type}" value="${esc(item.name)}" />
          </div>
        </div>
      </div>
    `;
  }

  return `
    <div class="gb-row ${highlighted ? 'gb-row-pinned' : ''} ${active ? 'active' : ''}" style="--av-color:${esc(accent)}" draggable="true" data-thread-id="${esc(item.id)}" data-thread-type="${type}">
      <button type="button" class="gb-row-main" aria-current="${active ? 'true' : 'false'}" data-select-thread="${esc(item.id)}">
        ${renderAvatar(item, type, highlighted ? 36 : 32)}
        <div class="gb-row-body">
          <div class="gb-row-top">
            <div class="gb-row-name-wrap">
              <span class="gb-row-name">${esc(item.name)}</span>
              ${isSectionLead ? `<span class="gb-lead-crown" title="Section Lead">${iconSvg('crown', 11)}</span>` : ''}
              ${highlighted ? `<span class="gb-pin-badge" title="Pinned">${iconSvg('pinFilled', 11)}</span>` : ''}
            </div>
            <span class="gb-row-time">${esc(relTime(item.lastMessageAt))}</span>
          </div>
          <div class="gb-row-sub">
            <span class="gb-row-preview ${pv.cls}">${esc(pv.text)}</span>
            ${highlighted && section ? `<span class="gb-sec-tag">${esc(section.name)}</span>` : ''}
            ${attn ? `<span class="gb-attn-badge" title="Needs your attention">!</span>` : ''}
            ${unread > 0 ? `<span class="gb-unread">${unread}</span>` : ''}
          </div>
        </div>
      </button>
      ${quickActions}
    </div>
    ${type === 'bot' ? renderSubthreadRows(item) : ''}
  `;
}

function renderSidebar(force = false) {
  const rosterEl = $('rosterList');
  if (!force && ui.renamingId && rosterEl?.querySelector('.gb-rename-input') === document.activeElement) {
    return;
  }
  ui.sidebarOrder = [];
  const visibleBots = getBots().filter((b) => !b.hidden);
  const hiddenBots = getBots().filter((b) => b.hidden);
  const groups = getGroups();
  const sections = getSections();

  const pinnedEntries = [
    ...visibleBots.filter((b) => b.pinned).map((item) => ({ type: 'bot', item })),
    ...groups.filter((g) => g.pinned).map((item) => ({ type: 'group', item }))
  ].sort((a, b) => Date.parse(b.item.lastMessageAt || 0) - Date.parse(a.item.lastMessageAt || 0));

  const unpinnedBots = sortByRecent(visibleBots.filter((b) => !b.pinned));
  const unpinnedGroups = sortByRecent(groups.filter((g) => !g.pinned));

  const chunks = [];

  // 1. Highlighted Pinned Section (supports compact 2-col tile grid or full rows)
  if (pinnedEntries.length) {
    const useGrid = pinnedEntries.length >= 2 && ui.pinnedLayout !== 'list';
    chunks.push(`
      <div class="gb-sec-group gb-sec-pinned">
        <div class="gb-sec-head">
          <span class="gb-sec-toggle gb-sec-toggle-pinned">
            ${iconSvg('pinFilled', 12)}
            <span class="gb-sec-name">Pinned</span>
            <span class="gb-sec-count">${pinnedEntries.length}</span>
          </span>
          ${
            pinnedEntries.length >= 2
              ? `<div class="gb-sec-actions">
                  <button type="button" class="gb-mini-btn" data-toggle-pin-layout="1" title="Switch pinned layout">${useGrid ? 'List' : 'Tiles'}</button>
                </div>`
              : ''
          }
        </div>
        ${
          useGrid
            ? `<div class="gb-pinned-grid">${pinnedEntries.map((e) => renderPinnedTile(e)).join('')}</div>`
            : `<div>${pinnedEntries.map((e) => renderRosterRow({ ...e, highlighted: true })).join('')}</div>`
        }
      </div>
    `);
  }

  // 2. Unified User-Defined Collapsible Sections (Bots + Group Rooms + Drag-and-Drop)
  sections.forEach((sec, secIdx) => {
    const secItems = [
      ...unpinnedBots.filter((b) => b.sectionId === sec.id).map((item) => ({ type: 'bot', item })),
      ...unpinnedGroups.filter((g) => g.sectionId === sec.id).map((item) => ({ type: 'group', item }))
    ].sort((a, b) => Date.parse(b.item.lastMessageAt || 0) - Date.parse(a.item.lastMessageAt || 0));

    const totalInSec =
      visibleBots.filter((b) => b.sectionId === sec.id).length +
      groups.filter((g) => g.sectionId === sec.id).length;

    chunks.push(`
      <div class="gb-sec-group" data-section-id="${esc(sec.id)}" data-drop-section="${esc(sec.id)}">
        <div class="gb-sec-head">
          <button type="button" class="gb-sec-toggle" data-toggle-section="${esc(sec.id)}" aria-expanded="${!sec.collapsed}">
            ${iconSvg(sec.collapsed ? 'chevronRight' : 'chevronDown', 13)}
            <span class="gb-sec-name">${esc(sec.name)}</span>
            <span class="gb-sec-count">${totalInSec}</span>
          </button>
          <div class="gb-sec-actions">
            ${secIdx > 0 ? `<button type="button" class="gb-mini-btn" data-sec-move="up" data-sec-id="${esc(sec.id)}" title="Move section up" aria-label="Move ${esc(sec.name)} up">${iconSvg('arrowUp', 12)}</button>` : ''}
            ${secIdx < sections.length - 1 ? `<button type="button" class="gb-mini-btn" data-sec-move="down" data-sec-id="${esc(sec.id)}" title="Move section down" aria-label="Move ${esc(sec.name)} down">${iconSvg('arrowDown', 12)}</button>` : ''}
            <button type="button" class="gb-mini-btn" data-sec-add-bot="${esc(sec.id)}" title="New Bot in ${esc(sec.name)}" aria-label="New Bot in ${esc(sec.name)}">${iconSvg('plus', 13)}</button>
            <button type="button" class="gb-mini-btn" data-sec-rename="${esc(sec.id)}" title="Edit section" aria-label="Edit ${esc(sec.name)}">${iconSvg('edit', 12)}</button>
            <button type="button" class="gb-mini-btn danger" data-sec-delete="${esc(sec.id)}" title="Delete section" aria-label="Delete ${esc(sec.name)}">${iconSvg('trash', 12)}</button>
          </div>
        </div>
        ${
          sec.collapsed
            ? ''
            : secItems.length
              ? `<div>${secItems
                  .map((entry) =>
                    renderRosterRow({
                      ...entry,
                      isSectionLead: entry.type === 'bot' && sec.leadBotId === entry.item.id
                    })
                  )
                  .join('')}</div>`
              : `<div class="gb-sec-empty">${totalInSec > 0 ? 'Pinned above' : 'Drop Bots or groups here'}</div>`
        }
      </div>
    `);
  });

  // 3. Unsectioned Bots
  const looseBots = unpinnedBots.filter((b) => !b.sectionId);
  if (looseBots.length) {
    const showBotsHeader = sections.length > 0 || pinnedEntries.length > 0;
    chunks.push(`
      <div class="gb-sec-group" data-drop-section="__none__">
        ${
          showBotsHeader
            ? `<div class="gb-sec-head"><span class="gb-sec-toggle"><span class="gb-sec-name">Bots</span><span class="gb-sec-count">${looseBots.length}</span></span></div>`
            : ''
        }
        <div>${looseBots.map((item) => renderRosterRow({ type: 'bot', item })).join('')}</div>
      </div>
    `);
  }

  // 4. Unsectioned Groups
  const looseGroups = unpinnedGroups.filter((g) => !g.sectionId);
  if (looseGroups.length) {
    chunks.push(`
      <div class="gb-sec-group" data-drop-section="__none__">
        <div class="gb-sec-head"><span class="gb-sec-toggle"><span class="gb-sec-name">Groups</span><span class="gb-sec-count">${looseGroups.length}</span></span></div>
        <div>${looseGroups.map((item) => renderRosterRow({ type: 'group', item })).join('')}</div>
      </div>
    `);
  }

  if (!chunks.length) {
    $('rosterList').innerHTML = `<div class="gb-sidebar-empty">No Bots yet</div>`;
  } else {
    $('rosterList').innerHTML = chunks.join('');
  }

  if (ui.renamingId) {
    const inp = $('rosterList').querySelector('.gb-rename-input');
    if (inp) { inp.focus(); inp.select(); }
  }

  $('hiddenWrap').hidden = hiddenBots.length === 0;
  $('hiddenCount').textContent = String(hiddenBots.length);
  $('hiddenList').hidden = !ui.hiddenOpen;
  if (ui.hiddenOpen) {
    $('hiddenList').innerHTML = hiddenBots
      .map((b) => `<div class="gb-hidden-row"><span>${esc(b.name)}</span><button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-unhide="${esc(b.id)}">Show</button></div>`)
      .join('');
  }
}
