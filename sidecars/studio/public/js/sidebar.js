// Ultra-clean Sidebar: Pinned Tiles on Top, Sharp Bigger Bot Logos, Collapsible Sections.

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
    if (pendingApprovalsForBot(item.id).length) return { text: t('status.needsOk'), cls: 'attention' };
    if ((snapshot?.questions || []).some((q) => q.botId === item.id && q.status === 'pending')) {
      return { text: t('status.askedQuestion'), cls: 'attention' };
    }
    if ((snapshot?.routines || []).some((r) => r.botId === item.id && r.health === 'needs_input')) {
      return { text: t('status.scheduleNeedsInput'), cls: 'attention' };
    }
    if (item.status === 'working') return { text: item.statusText || t('status.working'), cls: 'working' };
  }
  if (type === 'group') {
    if ((snapshot?.approvals || []).some((a) => a.threadId === item.id && a.status === 'pending')) {
      return { text: t('status.needsOk'), cls: 'attention' };
    }
    if ((snapshot?.questions || []).some((q) => q.threadId === item.id && q.status === 'pending')) {
      return { text: t('status.askedQuestion'), cls: 'attention' };
    }
    if (hasWorkingActivity(item)) {
      return { text: t('status.working'), cls: 'working' };
    }
  }
  if (draftText && ui.selectedId !== item.id) {
    return { text: t('status.draft', { text: draftText }), cls: 'draft' };
  }
  const msgs = item.messages || [];
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (m.role === 'activity' || m.role === 'receipt') continue;
    if (m.role === 'approval') {
      const apr = (snapshot?.approvals || []).find((a) => a.id === m.approvalId);
      return { text: apr ? apr.title : t('status.needsOk'), cls: apr?.status === 'pending' ? 'attention' : '' };
    }
    if (m.role === 'question') {
      return { text: m.text || t('status.askedQuestion'), cls: 'attention' };
    }
    if (m.role === 'task_link') {
      return { text: m.subthreadTitle || m.text || t('status.taskUpdate'), cls: '' };
    }
    if (m.text) {
      if (type === 'group' && m.role === 'bot' && m.fromBotId) {
        const sender = getBot(m.fromBotId);
        if (sender) return { text: `${sender.name}: ${stripMd(m.text)}`, cls: '' };
      }
      return { text: stripMd(m.text), cls: '' };
    }
  }
  return { text: item.label || t('status.sayHi'), cls: '' };
}

function sortByStableOrder(items) {
  return [...items].sort((a, b) => {
    const ia = a?.item || a;
    const ib = b?.item || b;
    const oa = typeof ia?.order === 'number' && Number.isFinite(ia.order) ? ia.order : Number.MAX_SAFE_INTEGER;
    const ob = typeof ib?.order === 'number' && Number.isFinite(ib.order) ? ib.order : Number.MAX_SAFE_INTEGER;
    if (oa !== ob) return oa - ob;
    return Date.parse(ia?.createdAt || 0) - Date.parse(ib?.createdAt || 0);
  });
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
            <div class="gb-row gb-subthread-row ${active ? 'active' : ''} ${unread > 0 ? 'has-unread' : ''}" data-thread-id="${esc(st.id)}" data-thread-type="subthread">
              <button type="button" class="gb-row-main" aria-current="${active ? 'true' : 'false'}" data-select-thread="${esc(st.id)}">
                <span class="gb-subthread-branch" aria-hidden="true">#</span>
                <span class="gb-subthread-title" dir="auto">${esc(st.title)}</span>
                ${unread > 0 ? `<span class="gb-unread-dot-inline" title="${esc(t('sidebar.unreadAria', { count: unread }))}" aria-label="${esc(t('sidebar.unreadAria', { count: unread }))}"></span>` : ''}
              </button>
              <div class="gb-row-quick" data-stop="1">
                <button type="button" class="gb-mini-btn" data-quick-more="${esc(st.id)}" data-quick-type="subthread" title="${esc(t('sidebar.topicOptions'))}" aria-label="${esc(t('sidebar.optionsFor', { name: st.title }))}">${iconSvg('more', 13)}</button>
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
  const accent = type === 'bot' ? safeCssColor(item.color) : '#6366F1';
  const roleText = type === 'bot' ? item.label || '' : tPlural('plural.bot', (item.memberIds || []).length);
  const titleText = roleText ? `${item.name} · ${roleText}` : item.name;
  return `
    <div class="gb-row gb-pin-tile ${active ? 'active' : ''} ${unread > 0 ? 'has-unread' : ''}" style="--av-color:${esc(accent)}" draggable="true" data-thread-id="${esc(item.id)}" data-thread-type="${type}" data-reorder-scope="pinned">
      <button type="button" class="gb-row-main gb-pin-tile-main" aria-current="${active ? 'true' : 'false'}" data-select-thread="${esc(item.id)}" title="${esc(titleText)}">
        <div class="gb-pin-tile-top">
          ${renderAvatar(item, type, 50)}
          ${attn ? `<span class="gb-attn-badge" title="${esc(t('sidebar.needsAttention'))}">!</span>` : unread > 0 ? `<span class="gb-unread-dot" title="${esc(tPlural('plural.unread', unread))}" aria-label="${esc(t('sidebar.unreadAria', { count: unread }))}"></span>` : ''}
        </div>
        <div class="gb-pin-tile-text">
          <div class="gb-pin-tile-name" dir="auto">${esc(item.name)}</div>
          ${roleText ? `<div class="gb-pin-tile-role" dir="auto">${esc(roleText)}</div>` : ''}
        </div>
      </button>
    </div>
  `;
}

function renderRosterRow({ type, item }, scopeKey = '__none__') {
  ui.sidebarOrder.push(item.id);
  const active = ui.selectedId === item.id;
  const pv = previewText(type, item);
  const unread = Number(item.unreadCount) || 0;
  const attn = threadNeedsAttention(type, item);
  const renaming = ui.renamingId === item.id;
  const accent = type === 'bot' ? safeCssColor(item.color) : '#6366F1';

  if (renaming) {
    return `
      <div class="gb-row ${active ? 'active' : ''}" style="--av-color:${esc(accent)}" data-thread-id="${esc(item.id)}" data-thread-type="${type}">
        <div class="gb-row-main">
          ${renderAvatar(item, type, 40)}
          <div class="gb-row-body">
            <input type="text" class="gb-rename-input" dir="auto" aria-label="${esc(t('sidebar.renameAria', { name: item.name }))}" data-rename-id="${esc(item.id)}" data-rename-type="${type}" value="${esc(item.name)}" />
          </div>
        </div>
      </div>
    `;
  }

  return `
    <div class="gb-row ${active ? 'active' : ''} ${unread > 0 ? 'has-unread' : ''}" style="--av-color:${esc(accent)}" draggable="true" data-thread-id="${esc(item.id)}" data-thread-type="${type}" data-reorder-scope="${esc(scopeKey)}">
      <button type="button" class="gb-row-main" aria-current="${active ? 'true' : 'false'}" data-select-thread="${esc(item.id)}">
        <div class="gb-row-av-wrap">
          ${renderAvatar(item, type, 40)}
          ${attn ? `<span class="gb-attn-badge gb-row-float-badge" title="${esc(t('sidebar.needsAttention'))}">!</span>` : unread > 0 ? `<span class="gb-unread-dot" title="${esc(tPlural('plural.unread', unread))}" aria-label="${esc(t('sidebar.unreadAria', { count: unread }))}"></span>` : ''}
        </div>
        <div class="gb-row-body">
          <div class="gb-row-top">
            <div class="gb-row-name-wrap">
              <span class="gb-row-name" dir="auto">${esc(item.name)}</span>
              ${type === 'bot' && item.label ? `<span class="gb-row-role" dir="auto">· ${esc(item.label)}</span>` : ''}
            </div>
          </div>
          <div class="gb-row-sub">
            <span class="gb-row-preview ${pv.cls}" dir="auto">${esc(pv.text)}</span>
          </div>
        </div>
      </button>
      <div class="gb-row-quick" data-stop="1">
        <button type="button" class="gb-mini-btn" data-quick-more="${esc(item.id)}" data-quick-type="${type}" title="${esc(t('common.options'))}" aria-label="${esc(t('sidebar.optionsFor', { name: item.name }))}">${iconSvg('more', 14)}</button>
      </div>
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

  const pinnedEntries = sortByStableOrder([
    ...visibleBots.filter((b) => b.pinned).map((item) => ({ type: 'bot', item })),
    ...groups.filter((g) => g.pinned).map((item) => ({ type: 'group', item }))
  ]);

  const unpinnedBots = sortByStableOrder(visibleBots.filter((b) => !b.pinned));
  const unpinnedGroups = sortByStableOrder(groups.filter((g) => !g.pinned));
  const chunks = [];

  // 1. Pinned Bots right at the top (clean 2-col tiles, stable user order, drag-to-reorder)
  if (pinnedEntries.length) {
    chunks.push(
      `<div class="gb-pinned-grid" data-drop-pinned="1">${pinnedEntries.map((e) => renderPinnedTile(e)).join('')}</div>`
    );
  }

  // 2. Collapsible Sections (> chevron + section name + bot count indicator on side)
  sections.forEach((sec) => {
    const secItems = sortByStableOrder([
      ...unpinnedBots.filter((b) => b.sectionId === sec.id).map((item) => ({ type: 'bot', item })),
      ...unpinnedGroups.filter((g) => g.sectionId === sec.id).map((item) => ({ type: 'group', item }))
    ]);

    const totalInSec =
      visibleBots.filter((b) => b.sectionId === sec.id).length + groups.filter((g) => g.sectionId === sec.id).length;

    chunks.push(`
      <div class="gb-sec-group ${sec.collapsed ? 'is-collapsed' : ''}" data-section-id="${esc(sec.id)}" data-drop-section="${esc(sec.id)}">
        <div class="gb-sec-head">
          <button type="button" class="gb-sec-toggle" data-toggle-section="${esc(sec.id)}" aria-expanded="${!sec.collapsed}">
            <span class="gb-sec-toggle-left">
              <span class="gb-sec-chevron" aria-hidden="true">${iconSvg('chevronRight', 13)}</span>
              <span class="gb-sec-name">${esc(sec.name)}</span>
            </span>
            <span class="gb-sec-count" title="${esc(tPlural('plural.bot', totalInSec))}">${totalInSec}</span>
          </button>
          <div class="gb-sec-actions">
            <button type="button" class="gb-mini-btn" data-sec-add-bot="${esc(sec.id)}" title="${esc(t('sidebar.newBotInSection', { name: sec.name }))}" aria-label="${esc(t('sidebar.newBotInSection', { name: sec.name }))}">${iconSvg('plus', 13)}</button>
            <button type="button" class="gb-mini-btn" data-sec-menu="${esc(sec.id)}" title="${esc(t('sidebar.sectionOptions'))}" aria-label="${esc(t('sidebar.sectionOptionsFor', { name: sec.name }))}">${iconSvg('more', 13)}</button>
          </div>
        </div>
        ${
          sec.collapsed
            ? ''
            : secItems.length
              ? `<div>${secItems.map((entry) => renderRosterRow(entry, sec.id)).join('')}</div>`
              : `<div class="gb-sec-empty">${esc(totalInSec > 0 ? t('sidebar.pinnedAbove') : t('sidebar.dragBotsHere'))}</div>`
        }
      </div>
    `);
  });

  // 3. Regular Unsectioned Bots (always collapsible under "Bots" with > chevron & count)
  const looseBots = unpinnedBots.filter((b) => !b.sectionId);
  if (looseBots.length) {
    const collapsed = Boolean(ui.botsSectionCollapsed);
    chunks.push(`
      <div class="gb-sec-group ${collapsed ? 'is-collapsed' : ''}" data-drop-section="__none__">
        <div class="gb-sec-head">
          <button type="button" class="gb-sec-toggle" data-toggle-builtin-section="bots" aria-expanded="${!collapsed}">
            <span class="gb-sec-toggle-left">
              <span class="gb-sec-chevron" aria-hidden="true">${iconSvg('chevronRight', 13)}</span>
              <span class="gb-sec-name">${esc(t('common.bots'))}</span>
            </span>
            <span class="gb-sec-count" title="${esc(tPlural('plural.bot', looseBots.length))}">${looseBots.length}</span>
          </button>
          <div class="gb-sec-actions">
            <button type="button" class="gb-mini-btn" data-sec-add-bot="__none__" title="${esc(t('sidebar.createBot'))}" aria-label="${esc(t('sidebar.createBot'))}">${iconSvg('plus', 13)}</button>
          </div>
        </div>
        ${collapsed ? '' : `<div>${looseBots.map((item) => renderRosterRow({ type: 'bot', item }, '__none__')).join('')}</div>`}
      </div>
    `);
  }

  // 4. Unsectioned Groups (collapsible with > chevron & count)
  const looseGroups = unpinnedGroups.filter((g) => !g.sectionId);
  if (looseGroups.length) {
    const collapsed = Boolean(ui.groupsSectionCollapsed);
    chunks.push(`
      <div class="gb-sec-group ${collapsed ? 'is-collapsed' : ''}" data-drop-section="__none__">
        <div class="gb-sec-head">
          <button type="button" class="gb-sec-toggle" data-toggle-builtin-section="groups" aria-expanded="${!collapsed}">
            <span class="gb-sec-toggle-left">
              <span class="gb-sec-chevron" aria-hidden="true">${iconSvg('chevronRight', 13)}</span>
              <span class="gb-sec-name">${esc(t('common.groups'))}</span>
            </span>
            <span class="gb-sec-count">${looseGroups.length}</span>
          </button>
          ${
            getBots().length >= 2
              ? `<div class="gb-sec-actions">
                  <button type="button" class="gb-mini-btn" data-new-group="1" title="${esc(t('sidebar.newGroupTitle'))}" aria-label="${esc(t('sidebar.newGroup'))}">${iconSvg('plus', 13)}</button>
                </div>`
              : ''
          }
        </div>
        ${collapsed ? '' : `<div>${looseGroups.map((item) => renderRosterRow({ type: 'group', item }, '__groups__')).join('')}</div>`}
      </div>
    `);
  }

  $('rosterList').innerHTML = chunks.length
    ? chunks.join('')
    : `<div class="gb-sidebar-empty">${t('sidebar.empty')}</div>`;

  if (ui.renamingId) {
    const inp = $('rosterList').querySelector('.gb-rename-input');
    if (inp) {
      inp.focus();
      inp.select();
    }
  }

  $('hiddenWrap').hidden = hiddenBots.length === 0;
  $('hiddenCount').textContent = String(hiddenBots.length);
  $('hiddenList').hidden = !ui.hiddenOpen;
  if (ui.hiddenOpen) {
    $('hiddenList').innerHTML = hiddenBots
      .map(
        (b) =>
          `<div class="gb-hidden-row"><span>${esc(b.name)}</span><button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-unhide="${esc(b.id)}">${esc(t('common.show'))}</button></div>`
      )
      .join('');
  }
}
