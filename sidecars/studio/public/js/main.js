// Application state, live SSE sync, resizable Bot details panel, popover/dialog coordination, shortcuts, and bootstrap.

let snapshot = window.__INITIAL_BOOTSTRAP__ || null;

const ui = {
  selectedId: loadPref('selectedId', null),
  sidebarCollapsed: loadPref('sidebarCollapsed', false),
  botsSectionCollapsed: loadPref('botsSectionCollapsed', false),
  groupsSectionCollapsed: loadPref('groupsSectionCollapsed', false),
  drawerOpen: false,
  drawerTab: 'overview',
  drawerWidth: loadPref('drawerWidth', 340),
  settingsTab: 'general',
  sendWithMeta: loadPref('sendWithMeta', false),
  findOpen: false,
  findQuery: '',
  findMatches: [],
  findIdx: 0,
  promptPreview: null,
  promptPreviewKey: '',
  promptPreviewFetching: '',
  compScope: 'bot',
  compSubpath: '',
  compFiles: null,
  compFilesKey: '',
  compFilesFetching: '',
  compPreview: null,
  compFrameIdx: null,
  compWinBotId: null,
  compWinStatus: null,
  compWinHasFrame: false,
  compWinLastFrameSrc: '',
  compWinMaskInput: false,
  compWinExpanded: false,
  compWinView: null,
  miniCompFrames: {},
  chatQueue: {},
  threadModel: {},
  drafts: loadPref('drafts', {}),
  unreadAnchor: null,
  subthreadDlg: null,
  mobileView: window.location.pathname === '/sidebar' ? 'list' : 'chat',
  avatarPickerOpen: false,
  hiddenOpen: false,
  expandedAct: new Set(),
  lastTranscriptSig: '',
  lastTranscriptThreadId: null,
  transcriptStickToBottom: true,
  lastTranscriptScrollTop: 0,
  programmaticScroll: false,
  scrollBottomRaf: 0,
  replyToId: null,
  skillSlug: null,
  showAllLib: false,
  showAllMem: false,
  renamingId: null,
  activeRoutineId: null,
  routineEditor: null,
  routinesHubTab: 'list',
  routinesTimeline: null,
  sending: false,
  tplSectionId: '',
  botDlg: { id: null, mascot: 'gemini', color: COLORS[0], sectionId: '' },
  sectionDlg: { id: null, onSaved: null },
  pkgDlg: null,
  ngSelected: new Set(),
  mentionItems: [],
  mentionIdx: 0,
  paletteItems: [],
  paletteIdx: 0,
  sidebarOrder: [],
  connectorsLoading: false,
  liveStatus: 'connecting',
  runtimeRefreshing: false,
  runtimeBannerDismissed: false,
  connectorAuthHint: '',
  compFilesError: '',
  showAllCompFiles: false,
  compMountOpen: false,
  compMountBotId: null
};

const mediaDark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
let confirmCb = null;
let pollBusy = false;
let pollQueued = false;
let pollFailures = 0;
let liveEventSource = null;
let liveReconnectTimer = null;
let liveReconnectDelayMs = 1500;
let lsDegradedNotified = false;

// ---------------------------------------------------------------------------
// State selectors
// ---------------------------------------------------------------------------

function getBots() {
  return snapshot?.bots || [];
}
function getGroups() {
  return snapshot?.groups || [];
}
function getSections() {
  return snapshot?.sections || [];
}
function getBot(id) {
  return getBots().find((b) => b.id === id) || null;
}
function getGroup(id) {
  return getGroups().find((g) => g.id === id) || null;
}
function getSection(id) {
  return getSections().find((s) => s.id === id) || null;
}
function pendingApprovalsForBot(botId) {
  return (snapshot?.approvals || []).filter((a) => a.botId === botId && a.status === 'pending');
}

function resolveThreadById(id) {
  if (!id) return null;
  const g = getGroup(id);
  if (g) return { type: 'group', item: g, bot: null };
  const b = getBot(id);
  if (b) return { type: 'bot', item: b, bot: b };
  for (const bot of getBots()) {
    const st = (bot.subthreads || []).find((x) => x.id === id);
    if (st) return { type: 'subthread', item: st, bot };
  }
  return null;
}

function isEmbeddedInAntigravityApp() {
  return Boolean(
    window.parent && window.parent !== window && !window.sidecar?.standalone && snapshot?.runtime?.mode === 'sidecar'
  );
}

function getDefaultBot(bots = getBots()) {
  const visible = bots.filter((x) => !x.hidden);
  const byOrder = (a, b) => {
    const ao = typeof a.order === 'number' ? a.order : 1e9;
    const bo = typeof b.order === 'number' ? b.order : 1e9;
    if (ao !== bo) return ao - bo;
    return String(a.name || '').localeCompare(String(b.name || ''));
  };
  const pinned = visible.filter((x) => x.pinned).sort(byOrder);
  if (pinned.length) return pinned[0];
  const orderedVisible = [...visible].sort(byOrder);
  return orderedVisible[0] || bots[0] || null;
}

function getSelected() {
  const found = resolveThreadById(ui.selectedId);
  if (found) return found;
  const first = getDefaultBot() || getGroups()[0] || null;
  if (!first) return null;
  ui.selectedId = first.id;
  return getGroup(first.id) ? { type: 'group', item: first, bot: null } : { type: 'bot', item: first, bot: first };
}

function getActiveBot() {
  const cur = getSelected();
  return cur?.bot || (cur?.type === 'bot' ? cur.item : null);
}

function jumpToNamedThread(rawName) {
  const needle = String(rawName || '')
    .trim()
    .toLowerCase()
    .replace(/^#/, '');
  if (!needle) return;
  const norm = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-');
  for (const g of getGroups()) {
    if (g.name.toLowerCase() === needle || norm(g.name) === needle) {
      selectThread(g.id);
      return;
    }
  }
  for (const b of getBots()) {
    if (b.name.toLowerCase() === needle || norm(b.name) === needle || b.id.toLowerCase() === needle) {
      selectThread(b.id);
      return;
    }
    for (const st of b.subthreads || []) {
      if (st.title.toLowerCase() === needle || norm(st.title) === needle) {
        selectThread(st.id);
        return;
      }
    }
  }
  showToast(`No chat named #${rawName}`);
}

function applyTheme() {
  const pref = snapshot?.settings?.appearance || 'system';
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (pref === 'light' || pref === 'dark') {
    document.documentElement.dataset.theme = pref;
    if (meta) meta.content = pref;
    savePref('theme', pref);
  } else {
    delete document.documentElement.dataset.theme;
    if (meta) meta.content = 'light dark';
    savePref('theme', null);
  }
}

function applyDrawerWidth(width, persist = false) {
  const vpWidth = $('gbViewport')?.clientWidth || window.innerWidth || 1200;
  const maxW = Math.min(540, Math.max(300, Math.floor(vpWidth * 0.52)));
  const clamped = Math.max(270, Math.min(maxW, Math.round(Number(width) || 340)));
  ui.drawerWidth = clamped;
  document.documentElement.style.setProperty('--drawer-width', `${clamped}px`);
  const handle = $('drawerResizer');
  if (handle) {
    handle.setAttribute('aria-valuemin', '270');
    handle.setAttribute('aria-valuemax', String(maxW));
    handle.setAttribute('aria-valuenow', String(clamped));
  }
  if (persist) savePref('drawerWidth', clamped);
}

function hasActiveSelectMenuInside(root) {
  return Boolean(root && activeSelectMenu?.select && root.contains(activeSelectMenu.select));
}

function hasActiveInputInside(root) {
  if (hasActiveSelectMenuInside(root)) return true;
  const el = document.activeElement;
  return Boolean(root && el && root.contains(el) && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

function syncMobileBackBadge() {
  const badge = $('mobileBackBadge');
  if (!badge) return;
  const otherBots = getBots().filter((b) => !b.hidden && b.id !== ui.selectedId);
  const otherGroups = getGroups().filter((g) => g.id !== ui.selectedId);
  const otherPending = otherBots.reduce((acc, b) => acc + pendingApprovalsForBot(b.id).length, 0);
  const otherUnread =
    otherBots.reduce((acc, b) => acc + (Number(b.unreadCount) || 0), 0) +
    otherGroups.reduce((acc, g) => acc + (Number(g.unreadCount) || 0), 0);
  const show = otherPending > 0 || otherUnread > 0;
  badge.hidden = !show;
  badge.classList.toggle('attention', otherPending > 0);
}

function syncShell() {
  const app = $('gbApp');
  const vpWidth = $('gbViewport')?.clientWidth || window.innerWidth || 1024;
  const hasThreads = getBots().length > 0 || getGroups().length > 0;
  const showDrawer = Boolean(ui.drawerOpen && hasThreads);
  const overlayDrawer = showDrawer && vpWidth <= 920;
  const isAdvanced = snapshot?.settings?.interfaceMode === 'advanced';
  app.classList.toggle('drawer-open', showDrawer);
  app.classList.toggle('sidebar-collapsed', Boolean(ui.sidebarCollapsed && hasThreads && vpWidth > 680));
  app.classList.toggle('is-advanced', Boolean(isAdvanced));
  app.dataset.view = hasThreads ? ui.mobileView : 'chat';
  $('gbDrawer').hidden = !showDrawer;
  $('drawerScrim').hidden = !overlayDrawer;
  if ($('gbSidebar')) $('gbSidebar').inert = overlayDrawer;
  if ($('gbMain')) $('gbMain').inert = overlayDrawer;
  $('emptyScreen').hidden = hasThreads;
  $('chatShell').hidden = !hasThreads;
  applyDrawerWidth(ui.drawerWidth, false);
  syncMobileBackBadge();
}

function renderEmptyWelcome() {
  const grid = $('emptyQuickTemplates');
  if (!grid) return;
  const templates = (snapshot?.templates || []).slice(0, 4);
  grid.innerHTML = templates
    .map(
      (tpl) => `
        <button type="button" class="gb-quick-tpl-card" data-install-tpl="${esc(tpl.id)}">
          ${mascotSvg(tpl.mascot || 'gemini', tpl.color || '#3B82F6', 40)}
          <div class="gb-quick-tpl-body">
            <div class="gb-quick-tpl-name">${esc(tpl.name)}</div>
            <div class="gb-quick-tpl-role">${esc(tpl.label)}</div>
          </div>
        </button>
      `
    )
    .join('');
}

function saveCurrentComposerDraft(threadId) {
  if (!threadId || !$('composerInput')) return;
  const text = $('composerInput').value;
  ui.drafts = ui.drafts || {};
  if (text.trim() || ui.skillSlug || ui.replyToId) {
    ui.drafts[threadId] = { text, skillSlug: ui.skillSlug || null, replyToId: ui.replyToId || null };
  } else {
    delete ui.drafts[threadId];
  }
  savePref('drafts', ui.drafts);
}

function selectThread(id) {
  const prevId = ui.selectedId;
  if (prevId && prevId !== id) {
    saveCurrentComposerDraft(prevId);
    if (ui.findOpen) closeFindInChat();
  }
  ui.selectedId = id;
  const savedDraft = ui.drafts?.[id] || null;
  ui.replyToId = savedDraft?.replyToId || null;
  ui.skillSlug = savedDraft?.skillSlug || null;
  ui.showAllLib = false;
  ui.showAllMem = false;
  ui.avatarPickerOpen = false;
  ui.compSubpath = '';
  ui.compPreview = null;
  ui.compFrameIdx = null;
  ui.mobileView = 'chat';
  ui.transcriptStickToBottom = true;
  savePref('selectedId', id);
  const cur = getSelected();
  if (cur && Number(cur.item.unreadCount) > 0) {
    ui.unreadAnchor = {
      threadId: cur.item.id,
      afterMsgId: cur.item.lastReadMessageId || null,
      fallbackIndex: Math.max(0, (cur.item.messages || []).length - Number(cur.item.unreadCount))
    };
    cur.item.unreadCount = 0;
    api('/api/threads/mark-read', { threadId: cur.item.id }).catch(() => {});
  } else if (ui.unreadAnchor && ui.unreadAnchor.threadId !== id) {
    ui.unreadAnchor = null;
  }
  if ($('composerInput')) {
    $('composerInput').value = savedDraft?.text || '';
    autosize();
    updateSendBtn();
  }
  renderAll(true);
  $('composerInput')?.focus();
}

function scrubTokenFromLocation() {
  try {
    if (window.location.search.includes('token=') && window.history?.replaceState) {
      const u = new URL(window.location.href);
      if (u.searchParams.has('token')) {
        u.searchParams.delete('token');
        window.history.replaceState(null, '', u.pathname + u.search + u.hash);
      }
    }
  } catch {
    // ignore history errors
  }
}

function renderRuntimeStatusIndicator() {
  const pill = $('btnRuntimeStatus');
  const dot = $('runtimeStatusDot');
  const label = $('runtimeStatusLabel');
  const banner = $('gbStatusBanner');
  const bannerDot = $('statusBannerDot');
  const bannerText = $('statusBannerText');
  const bannerActions = $('statusBannerActions');

  const rt = snapshot?.runtime;
  const authSignedOut =
    rt?.agyAuthState === 'signed_out' ||
    /not signed in|authentication required|please log in/i.test(String(rt?.agyError || ''));
  const activeWorkers = Number(rt?.cliWorkers?.activeWorkers) || 0;
  const isOffline = ui.liveStatus === 'offline' || pollFailures >= 3;
  const isReconnecting = !isOffline && ui.liveStatus === 'reconnecting';

  if (pill && dot && label) {
    if (!rt) {
      pill.hidden = true;
    } else {
      pill.hidden = false;
      const shortTag =
        rt.mode === 'cli' ? 'cli' : rt.mode === 'sidecar' ? 'app' : rt.mode === 'dry_run' ? 'dry' : 'off';
      const fullMode =
        rt.mode === 'cli'
          ? `Antigravity CLI${rt.agyVersion ? ` v${rt.agyVersion}` : ''}`
          : rt.mode === 'sidecar'
            ? 'Antigravity App'
            : rt.mode === 'dry_run'
              ? 'Dry Run'
              : 'Runtime unavailable';
      label.textContent = shortTag;

      let chipTone = '';
      let dotCls = 'gb-runtime-dot is-ok';
      let statusHint = 'Connected';
      if (isOffline) {
        chipTone = ' is-err';
        dotCls = 'gb-runtime-dot is-err';
        statusHint = 'Offline';
      } else if (isReconnecting) {
        chipTone = ' is-warn';
        dotCls = 'gb-runtime-dot is-warn is-pulse';
        statusHint = 'Reconnecting…';
      } else if (rt.mode === 'unavailable' || authSignedOut) {
        chipTone = authSignedOut ? ' is-warn' : ' is-err';
        dotCls = authSignedOut ? 'gb-runtime-dot is-warn' : 'gb-runtime-dot is-err';
        statusHint = authSignedOut ? 'Sign-in needed' : 'Unavailable';
      } else if (rt.mode === 'cli' && !rt.pluginInstalled) {
        chipTone = ' is-warn';
        dotCls = 'gb-runtime-dot is-warn';
        statusHint = 'Plugin missing';
      } else if (rt.mode === 'cli' && activeWorkers > 0) {
        dotCls = 'gb-runtime-dot is-ok is-pulse';
        statusHint = `${activeWorkers} worker${activeWorkers === 1 ? '' : 's'} active`;
      } else if (rt.mode === 'cli') {
        statusHint = 'Ready';
      }

      pill.className = `gb-foot-mini-btn gb-runtime-chip${chipTone}`;
      dot.className = dotCls;
      pill.title = `${fullMode} · ${statusHint} — Click for Runtime details`;
      pill.setAttribute('aria-label', `${fullMode}, ${statusHint}`);
    }
  }

  if (banner && bannerDot && bannerText && bannerActions) {
    if (isOffline || isReconnecting) {
      banner.hidden = false;
      banner.className = `gb-status-banner ${isOffline ? 'is-err' : 'is-warn'}`;
      bannerDot.className = `gb-status-banner-dot ${isOffline ? 'is-err' : 'is-warn is-pulse'}`;
      bannerText.textContent = isOffline
        ? 'Connection lost — waiting to reconnect to GravityBot Studio…'
        : 'Live connection interrupted — reconnecting…';
      bannerActions.innerHTML =
        '<button type="button" class="gb-btn gb-btn-ghost gb-btn-xs" id="btnReconnectLive">Reconnect</button>';
    } else if (rt && !ui.runtimeBannerDismissed && (rt.mode === 'unavailable' || authSignedOut)) {
      banner.hidden = false;
      banner.className = 'gb-status-banner is-warn';
      bannerDot.className = 'gb-status-banner-dot is-warn';
      bannerText.textContent = authSignedOut
        ? "Antigravity CLI needs sign-in — run 'agy login' in your terminal or set GEMINI_API_KEY."
        : rt.agyError || "No runtime connected — install 'agy' CLI or open inside Antigravity App.";
      bannerActions.innerHTML =
        `<button type="button" class="gb-btn gb-btn-ghost gb-btn-xs" data-refresh-runtime="1"${ui.runtimeRefreshing ? ' disabled' : ''}>${ui.runtimeRefreshing ? 'Checking…' : 'Re-check'}</button>` +
        '<button type="button" class="gb-btn gb-btn-ghost gb-btn-xs" data-open-runtime-settings="1">Runtime settings</button>' +
        '<button type="button" class="gb-mini-btn" id="btnDismissStatusBanner" aria-label="Dismiss notice">✕</button>';
    } else {
      banner.hidden = true;
      bannerActions.innerHTML = '';
    }
  }
}

async function refreshRuntimeStatus({ showErrors = true } = {}) {
  if (ui.runtimeRefreshing) return;
  ui.runtimeRefreshing = true;
  renderRuntimeStatusIndicator();
  if ($('dlgSettings')?.open && ui.settingsTab === 'general') renderSettingsDlg();
  try {
    let data;
    try {
      data = await api('/api/runtime?refresh=1');
    } catch (err) {
      if (err?.status === 404) {
        data = await api('/api/version');
      } else {
        throw err;
      }
    }
    if (snapshot && data?.runtime) {
      snapshot.runtime = data.runtime;
    }
    ui.runtimeBannerDismissed = false;
    renderRuntimeStatusIndicator();
  } catch (err) {
    if (showErrors) showToast(err?.message || 'Could not refresh runtime status');
  } finally {
    ui.runtimeRefreshing = false;
    if ($('dlgSettings')?.open && ui.settingsTab === 'general' && !hasActiveInputInside($('dlgSettings'))) {
      renderSettingsDlg();
    }
  }
}

function renderAll(forceScroll = false) {
  if (!snapshot) return;
  applyTheme();
  syncShell();
  renderSidebar(forceScroll);
  renderConnectorsBadge();
  renderRuntimeStatusIndicator();
  const connMenu = $('connectorsMenu');
  if (connMenu && (connMenu.matches?.(':popover-open') || connMenu.classList.contains('is-open'))) {
    renderConnectorsMenu();
  }
  if (getBots().length === 0 && getGroups().length === 0) {
    renderEmptyWelcome();
    return;
  }
  renderChatHead();
  renderTranscript(forceScroll);
  renderComposerChips();
  renderDrawer();
  if ($('dlgTemplates')?.open) renderTemplatesDlg();
  if ($('dlgRoutine')?.open && !ui.routineEditor) renderRoutineDlg();
  if ($('dlgRoutinesHub')?.open) renderRoutinesHubDlg();
  if ($('dlgSettings')?.open && !hasActiveInputInside($('dlgSettings'))) renderSettingsDlg();
  syncComputerWindowLifecycle();
  syncMiniComputerViewports();
  if ($('dlgComputer')?.open && !hasActiveInputInside($('dlgComputer'))) renderComputerWindow();
  if (activeSelectMenu && !activeSelectMenu.select?.isConnected) closeStyledSelectMenu();
}

function applySnapshot(next) {
  if (!next) return;
  // Ignore stale out-of-order responses from the same server boot so active UI never reverts
  if (
    snapshot &&
    next.bootId &&
    snapshot.bootId === next.bootId &&
    typeof next.version === 'number' &&
    typeof snapshot.version === 'number' &&
    next.version < snapshot.version
  ) {
    return;
  }
  const isInitialSnapshot = !snapshot;
  const prevSelectedId = ui.selectedId;
  const bootChanged = Boolean(snapshot?.bootId && next.bootId && next.bootId !== snapshot.bootId);
  snapshot = next;
  if (bootChanged) {
    connectLiveEvents(true);
  }
  const cur = getSelected();
  if (cur && Number(cur.item.unreadCount) > 0 && document.visibilityState !== 'hidden') {
    cur.item.unreadCount = 0;
    api('/api/threads/mark-read', { threadId: cur.item.id }).catch(() => {});
  }
  const threadChanged = Boolean(cur && cur.item.id !== prevSelectedId);
  renderAll(isInitialSnapshot || threadChanged);
  drainChatQueues().catch(() => {});
}

function hidePopoverEl(el) {
  if (!el) return;
  el.classList.remove('is-open');
  if (typeof el.hidePopover === 'function') {
    try {
      el.hidePopover();
    } catch {
      /* already closed */
    }
  }
}

function positionPopoverFallback(btnId, menuId, { alignRight = false, openUp = false } = {}) {
  if ('anchorName' in document.documentElement.style) return;
  const btn = $(btnId);
  const menu = $(menuId);
  if (!btn || !menu) return;
  const r = btn.getBoundingClientRect();
  const mr = menu.getBoundingClientRect();
  const mw = mr.width || 200;
  const mh = mr.height || 160;
  const left = alignRight ? r.right - mw : r.left;
  const top = openUp ? r.top - mh - 6 : r.bottom + 6;
  menu.style.left = `${Math.max(8, Math.min(left, window.innerWidth - mw - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(top, window.innerHeight - mh - 8))}px`;
}

function closePopovers() {
  hidePopoverEl($('chatMoreMenu'));
  hidePopoverEl($('composerToolsMenu'));
  hidePopoverEl($('modelMenu'));
  hidePopoverEl($('connectorsMenu'));
  hidePopoverEl($('contextMenu'));
  closeStyledSelectMenu();
  if ($('mentionPicker')) $('mentionPicker').hidden = true;
  ui.mentionItems = [];
}

async function poll({ force = false } = {}) {
  if (!force && document.hidden) {
    pollQueued = true;
    return;
  }
  if (pollBusy) {
    pollQueued = true;
    return;
  }
  pollBusy = true;
  pollQueued = false;
  try {
    const v = await api('/api/version');
    const wasDisconnected = pollFailures >= 3 || ui.liveStatus === 'offline' || ui.liveStatus === 'reconnecting';
    pollFailures = 0;
    if (v?.runtime && snapshot) {
      const prevRtSig = JSON.stringify(snapshot.runtime || null);
      const nextRtSig = JSON.stringify(v.runtime);
      if (prevRtSig !== nextRtSig) {
        snapshot.runtime = v.runtime;
        renderRuntimeStatusIndicator();
        if ($('dlgSettings')?.open && ui.settingsTab === 'general' && !hasActiveInputInside($('dlgSettings'))) {
          renderSettingsDlg();
        }
      }
    }
    if (wasDisconnected) {
      ui.liveStatus = liveEventSource && liveEventSource.readyState === 1 ? 'connected' : 'reconnecting';
      renderRuntimeStatusIndicator();
      if (pollFailures === 0) showToast('Reconnected to GravityBot Studio');
      connectLiveEvents(true);
    }
    if (v?.agentApiHealth && v.agentApiHealth.ok === false && !lsDegradedNotified) {
      lsDegradedNotified = true;
      showToast(v.agentApiHealth.lastError || 'Antigravity connection interrupted — retrying');
    } else if (v?.agentApiHealth?.ok) {
      lsDegradedNotified = false;
    }
    const bootChanged = Boolean(snapshot?.bootId && v.bootId && v.bootId !== snapshot.bootId);
    if (force || !snapshot || v.version !== snapshot.version || bootChanged) {
      applySnapshot(await api('/api/bootstrap'));
      if (bootChanged) connectLiveEvents(true);
    }
  } catch (err) {
    pollFailures += 1;
    if (err?.status === 401) {
      // Sidecar restarted with a rotated auth token — reload once to acquire fresh token
      let reloadedRecently = false;
      try {
        const lastReload = Number(sessionStorage.getItem('gb4:lastAuthReload') || 0);
        if (Date.now() - lastReload > 10_000) {
          sessionStorage.setItem('gb4:lastAuthReload', String(Date.now()));
          window.location.reload();
          return;
        }
        reloadedRecently = true;
      } catch {
        // ignore storage errors
      }
      if (!isEmbeddedInAntigravityApp() && reloadedRecently) {
        showAuthGate('Your Studio session expired. Enter your access token to unlock.');
      } else if (pollFailures === 1 || pollFailures % 6 === 0) {
        showToast('Studio session refreshed — reload pane to reconnect');
      }
    } else {
      ui.liveStatus = navigator.onLine === false ? 'offline' : pollFailures >= 3 ? 'offline' : 'reconnecting';
      renderRuntimeStatusIndicator();
      if (pollFailures === 3) {
        showToast('Reconnecting to GravityBot Studio…');
      }
    }
  } finally {
    pollBusy = false;
    if (pollQueued && !document.hidden) {
      pollQueued = false;
      queueMicrotask(() => poll());
    }
  }
}

// ---------------------------------------------------------------------------
// Resizable Right Bot Details Panel
// ---------------------------------------------------------------------------

function bindDrawerResizer() {
  const handle = $('drawerResizer');
  if (!handle) return;

  let dragging = false;
  let startX = 0;
  let startW = 340;

  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    dragging = true;
    startX = e.clientX;
    startW = $('gbDrawer')?.getBoundingClientRect().width || ui.drawerWidth || 340;
    document.body.classList.add('is-resizing');
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    e.preventDefault();
  });

  handle.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const delta = startX - e.clientX;
    applyDrawerWidth(startW + delta, false);
  });

  const finishDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    document.body.classList.remove('is-resizing');
    try {
      handle.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    applyDrawerWidth(ui.drawerWidth, true);
  };

  handle.addEventListener('pointerup', finishDrag);
  handle.addEventListener('pointercancel', finishDrag);
  handle.addEventListener('dblclick', () => applyDrawerWidth(340, true));

  handle.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      applyDrawerWidth(ui.drawerWidth + 20, true);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      applyDrawerWidth(ui.drawerWidth - 20, true);
    } else if (e.key === 'Home') {
      e.preventDefault();
      applyDrawerWidth(340, true);
    }
  });
}

// ---------------------------------------------------------------------------
// Events & Keyboard Shortcuts
// ---------------------------------------------------------------------------

function bindAnchoredPopover(btnId, menuId, opts) {
  const btn = $(btnId);
  const menu = $(menuId);
  if (!btn || !menu) return;
  menu.addEventListener('toggle', (e) => {
    if (e.newState === 'open') positionPopoverFallback(btnId, menuId, opts);
  });
  if (!('popover' in HTMLElement.prototype)) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = menu.classList.toggle('is-open');
      if (open) positionPopoverFallback(btnId, menuId, opts);
    });
  }
}

function bindEvents() {
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    document.querySelectorAll('dialog.gb-dialog').forEach((d) => {
      d.addEventListener('click', (e) => {
        if (e.target !== d) return;
        const rect = d.getBoundingClientRect();
        const inside =
          rect.top <= e.clientY &&
          e.clientY <= rect.top + rect.height &&
          rect.left <= e.clientX &&
          e.clientX <= rect.left + rect.width;
        if (!inside) d.close();
      });
    });
  }

  bindAnchoredPopover('btnChatMore', 'chatMoreMenu', { alignRight: true });
  bindAnchoredPopover('btnComposerTools', 'composerToolsMenu', { openUp: true });
  bindAnchoredPopover('btnModelPick', 'modelMenu', { alignRight: true, openUp: true });
  bindAnchoredPopover('btnOpenConnectors', 'connectorsMenu', { openUp: true });
  $('connectorsMenu')?.addEventListener('toggle', (e) => {
    if (e.newState === 'open') {
      renderConnectorsMenu();
      refreshConnectors({ silent: true });
    }
  });
  $('btnOpenConnectors')?.addEventListener('click', () => {
    renderConnectorsMenu();
    if (!('popover' in HTMLElement.prototype)) refreshConnectors({ silent: true });
  });
  bindDrawerResizer();

  document.addEventListener('click', (e) => {
    const t = e.target;
    const closeId = t.closest('[data-close-dlg]')?.dataset.closeDlg;
    if (closeId) {
      closeDlg(closeId);
      return;
    }

    if (!('popover' in HTMLElement.prototype)) {
      if (
        !t.closest('.gb-menu-anchor') &&
        !t.closest('#contextMenu') &&
        !t.closest('[data-quick-more]') &&
        !t.closest('[data-sec-menu]')
      ) {
        closePopovers();
      }
    }

    const ctxI = t.closest('[data-ctx-i]');
    if (ctxI) {
      const fn = $('contextMenu')._items?.[Number(ctxI.dataset.ctxI)]?.fn;
      hidePopoverEl($('contextMenu'));
      if (fn) Promise.resolve(fn()).catch((err) => showToast(err.message));
      return;
    }

    // Create / Edit Bot pickers
    const dm = t.closest('[data-dlg-mascot]');
    if (dm) {
      ui.botDlg.mascot = dm.dataset.dlgMascot;
      renderBotDlgPickers();
      return;
    }
    const dc = t.closest('[data-dlg-color]');
    if (dc) {
      ui.botDlg.color = dc.dataset.dlgColor;
      renderBotDlgPickers();
      return;
    }

    // Chat Header More menu actions
    const chatAct = t.closest('[data-chat-more-action]')?.dataset.chatMoreAction;
    if (chatAct) {
      hidePopoverEl($('chatMoreMenu'));
      const cur = getSelected();
      if (!cur) return;
      const owner = cur.bot || (cur.type === 'bot' ? cur.item : null);
      if (chatAct === 'find-chat') {
        openFindInChat();
      } else if (chatAct === 'toggle-sidebar') {
        ui.sidebarCollapsed = !ui.sidebarCollapsed;
        savePref('sidebarCollapsed', ui.sidebarCollapsed);
        syncShell();
      } else if (chatAct === 'toggle-pin') {
        const ep = cur.type === 'group' ? '/api/groups/upsert' : '/api/bots/upsert';
        api(ep, { id: cur.item.id, pinned: !cur.item.pinned }).then(() =>
          showToast(cur.item.pinned ? 'Unpinned' : 'Pinned to top')
        );
      } else if (chatAct === 'open-computer' && owner) {
        ui.drawerOpen = true;
        ui.drawerTab = 'computer';
        renderAll();
      } else if (chatAct === 'new-topic' && owner) {
        openSubthreadDlg({ botId: owner.id });
      } else if (chatAct === 'schedule-bot' && owner) {
        openRoutineEditorDlg({ botId: owner.id });
      } else if (chatAct === 'new-section') {
        openSectionDlg();
      } else if (chatAct === 'new-group') {
        openNewGroupDlg();
      } else if (chatAct === 'edit-bot' && owner) {
        openEditBotDlg(owner.id);
      } else if (chatAct === 'open-drawer') {
        ui.drawerOpen = true;
        renderAll();
      } else if (chatAct === 'back-main' && owner) {
        selectThread(owner.id);
      } else if (chatAct === 'rename-topic' && cur.type === 'subthread' && owner) {
        openSubthreadDlg({ botId: owner.id, subthreadId: cur.item.id });
      } else if (chatAct === 'delete-topic' && cur.type === 'subthread' && owner) {
        confirmAction(`Delete "${cur.item.title}"?`, 'Removes this topic. Your main chat stays safe.', () =>
          api('/api/subthreads/delete', { subthreadId: cur.item.id }).then(() => selectThread(owner.id))
        );
      } else if (chatAct === 'clear-chat') {
        confirmAction(
          'Clear messages?',
          'Clears messages in this chat while keeping saved memory and schedules.',
          () => api('/api/messages/clear', { threadId: cur.item.id }).then(() => showToast('Messages cleared')),
          'Clear'
        );
      }
      return;
    }

    // Composer Quick Tools menu
    const cTool = t.closest('[data-composer-tool]')?.dataset.composerTool;
    if (cTool) {
      hidePopoverEl($('composerToolsMenu'));
      const cur = getSelected();
      const owner = cur?.bot || (cur?.type === 'bot' ? cur.item : null);
      if (cTool === 'open-computer' && owner) {
        ui.drawerOpen = true;
        ui.drawerTab = 'computer';
        renderAll();
      } else if (cTool === 'new-topic' && owner) openSubthreadDlg({ botId: owner.id });
      else if (cTool === 'schedule' && owner) openRoutineEditorDlg({ botId: owner.id });
      return;
    }

    const threadComp = t.closest('[data-thread-comp]')?.dataset.threadComp;
    if (threadComp) {
      hidePopoverEl($('composerToolsMenu'));
      const cur = getSelected();
      if (cur && cur.type !== 'group') {
        const nextMode = threadComp === 'follow' ? null : threadComp;
        api('/api/computer/thread-override', { threadId: cur.item.id, mode: nextMode })
          .then((res) =>
            showToast(
              res.computerOverride
                ? `This chat works on ${friendlyComputerMode(res.computerOverride)}`
                : 'Following Bot computer setting'
            )
          )
          .catch((err) => showToast(err.message));
      }
      return;
    }

    if (t.closest('[data-clear-comp-override]')) {
      const cur = getSelected();
      if (cur && cur.type !== 'group') {
        api('/api/computer/thread-override', { threadId: cur.item.id, mode: null })
          .then(() => showToast('Following Bot computer setting'))
          .catch((err) => showToast(err.message));
      }
      return;
    }

    // Drawer Model Picker trigger
    const drawerModelBtn = t.closest('#btnDrawerBotModel');
    if (drawerModelBtn) {
      openDrawerModelMenu(drawerModelBtn);
      return;
    }

    // Composer & Drawer Model Picker options
    const pickModelEl = t.closest('[data-pick-model]');
    const pickModel = pickModelEl?.dataset.pickModel;
    if (pickModel) {
      if (pickModelEl.closest('[data-model-picker-scope="drawer"]')) {
        closeStyledSelectMenu({ restoreFocus: true });
        const b = getActiveBot();
        if (b)
          api('/api/bots/upsert', { id: b.id, model: pickModel || 'default' }).then(() => showToast('Model updated'));
        return;
      }
      hidePopoverEl($('modelMenu'));
      const cur = getSelected();
      if (cur) {
        ui.threadModel = ui.threadModel || {};
        ui.threadModel[cur.item.id] = pickModel;
        syncComposerModelSelect();
      }
      return;
    }

    // Section actions
    const togSec = t.closest('[data-toggle-section]');
    if (togSec) {
      const sec = getSection(togSec.dataset.toggleSection);
      if (sec) api('/api/sections/upsert', { id: sec.id, collapsed: !sec.collapsed });
      return;
    }
    const togBuiltin = t.closest('[data-toggle-builtin-section]');
    if (togBuiltin) {
      const kind = togBuiltin.dataset.toggleBuiltinSection;
      if (kind === 'bots') {
        ui.botsSectionCollapsed = !ui.botsSectionCollapsed;
        savePref('botsSectionCollapsed', ui.botsSectionCollapsed);
      } else if (kind === 'groups') {
        ui.groupsSectionCollapsed = !ui.groupsSectionCollapsed;
        savePref('groupsSectionCollapsed', ui.groupsSectionCollapsed);
      }
      renderSidebar(true);
      return;
    }
    const secAdd = t.closest('[data-sec-add-bot]');
    if (secAdd) {
      const sid = secAdd.dataset.secAddBot === '__none__' ? '' : secAdd.dataset.secAddBot;
      openCreateBotDlg({ sectionId: sid });
      return;
    }
    if (t.closest('[data-new-group]')) {
      openNewGroupDlg();
      return;
    }
    const secMenu = t.closest('[data-sec-menu]');
    if (secMenu) {
      const r = secMenu.getBoundingClientRect();
      openSectionCtxMenu(r.right, r.bottom + 4, secMenu.dataset.secMenu);
      return;
    }

    // Row quick menu
    const qMore = t.closest('[data-quick-more]');
    if (qMore) {
      const r = qMore.getBoundingClientRect();
      openCtxMenu(r.right, r.bottom + 4, qMore.dataset.quickMore, qMore.dataset.quickType);
      return;
    }

    // Sidebar selection & unhide
    const unhide = t.closest('[data-unhide]');
    if (unhide) {
      api('/api/bots/upsert', { id: unhide.dataset.unhide, hidden: false });
      return;
    }
    const selBtn = t.closest('[data-select-thread]');
    if (selBtn) {
      selectThread(selBtn.dataset.selectThread);
      return;
    }
    const row = t.closest('.gb-row[data-thread-id]');
    if (row && !t.closest('input') && !t.closest('[data-stop]')) {
      selectThread(row.dataset.threadId);
      return;
    }

    // Onboarding starter chips & Bot Templates
    const jobOpt = t.closest('[data-job-prompt]');
    if (jobOpt) {
      sendText(jobOpt.dataset.jobPrompt);
      return;
    }
    const dismissJob = t.closest('[data-dismiss-job]');
    if (dismissJob) {
      api('/api/bots/upsert', { id: dismissJob.dataset.dismissJob, onboardingDismissed: true });
      return;
    }
    if (t.closest('#btnEmptyCreateBot')) {
      openCreateBotDlg();
      return;
    }
    if (t.closest('#btnFirstOpenGallery') || t.closest('[data-open-gallery]')) {
      openTemplatesDlg();
      return;
    }
    const instTpl = t.closest('[data-install-tpl]');
    if (instTpl) {
      instTpl.disabled = true;
      api('/api/bots/from-template', {
        templateId: instTpl.dataset.installTpl,
        sectionId: ui.tplSectionId || null
      })
        .then((res) => {
          closeDlg('dlgTemplates');
          selectThread(res.bot.id);
          showToast(`Added ${res.bot.name}`);
        })
        .catch((err) => showToast(err.message))
        .finally(() => {
          instTpl.disabled = false;
        });
      return;
    }
    const undoBtn = t.closest('[data-undo-receipt]');
    if (undoBtn) {
      undoBtn.disabled = true;
      api('/api/receipts/undo', { receiptId: undoBtn.dataset.undoReceipt })
        .then((res) => showToast(`Undid: ${res.receipt?.summary || 'change'}`))
        .catch((err) => {
          undoBtn.disabled = false;
          showToast(err.message);
        });
      return;
    }

    // Playbook (.md) modal
    const pkgMode = t.closest('[data-pkg-mode]');
    if (pkgMode && ui.pkgDlg) {
      ui.pkgDlg.mode = pkgMode.dataset.pkgMode;
      renderPackageDlg();
      if (ui.pkgDlg.mode === 'export' && !ui.pkgDlg.markdown && getBots().length > 0) refreshPackageExport();
      return;
    }
    if (t.closest('[data-pkg-copy]') && ui.pkgDlg?.markdown) {
      copyText(ui.pkgDlg.markdown, 'Copied');
      return;
    }
    if (t.closest('[data-pkg-download]') && ui.pkgDlg?.markdown) {
      const blob = new Blob([ui.pkgDlg.markdown], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${ui.pkgDlg.title || 'gravitybot-team'}.md`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Downloaded');
      return;
    }
    if (t.closest('#btnPickPkgFile')) {
      $('pkgFileInput')?.click();
      return;
    }
    if (t.closest('#btnPreviewPkg') && ui.pkgDlg) {
      const md = $('pkgImportInput')?.value || '';
      ui.pkgDlg.importText = md;
      api('/api/packages/import', { markdown: md, dryRun: true })
        .then((res) => {
          ui.pkgDlg.preview = res;
          renderPackageDlg();
        })
        .catch((err) => showToast(err.message));
      return;
    }
    if (t.closest('#btnConfirmPkgImport') && ui.pkgDlg) {
      const md = $('pkgImportInput')?.value || ui.pkgDlg.importText || '';
      api('/api/packages/import', { markdown: md, dryRun: false })
        .then((res) => {
          closeDlg('dlgPackage');
          if (res.bots?.[0]) selectThread(res.bots[0].id);
          showToast(`Imported ${res.bots?.length || 0} Bot(s)`);
        })
        .catch((err) => showToast(err.message));
      return;
    }

    // Activity & Approvals
    const togAct = t.closest('[data-toggle-act]');
    if (togAct) {
      const id = togAct.dataset.toggleAct;
      if (ui.expandedAct.has(id)) ui.expandedAct.delete(id);
      else ui.expandedAct.add(id);
      renderTranscript();
      return;
    }
    const apr = t.closest('[data-apr]');
    if (apr) {
      apr.disabled = true;
      api('/api/approvals/decide', { approvalId: apr.dataset.apr, decision: apr.dataset.choice })
        .then(() =>
          showToast(
            apr.dataset.choice === 'deny'
              ? 'Not allowed'
              : apr.dataset.choice === 'always'
                ? 'Always allowed'
                : 'Allowed once'
          )
        )
        .catch((err) => showToast(err.message));
      return;
    }
    if (t.closest('[data-edit-rules]')) {
      openSettingsDlg({ tab: 'safety' });
      return;
    }
    const openCompTab = t.closest('[data-open-comp-tab]');
    if (openCompTab) {
      if (openCompTab.dataset.openCompTab && ui.selectedId !== openCompTab.dataset.openCompTab) {
        selectThread(openCompTab.dataset.openCompTab);
      }
      ui.drawerOpen = true;
      ui.drawerTab = 'computer';
      renderAll();
      return;
    }
    const resolveTko = t.closest('[data-resolve-tko]');
    if (resolveTko) {
      resolveTko.disabled = true;
      const tkoStatus = resolveTko.dataset.tkoStatus || 'completed';
      api('/api/takeovers/resolve', { takeoverId: resolveTko.dataset.resolveTko, status: tkoStatus })
        .then(() => showToast(tkoStatus === 'dismissed' ? 'Dismissed' : 'Resumed'))
        .catch((err) => {
          resolveTko.disabled = false;
          showToast(err.message);
        });
      return;
    }

    // Transcript actions
    const jump = t.closest('[data-jump-thread]');
    if (jump?.dataset.jumpThread) {
      selectThread(jump.dataset.jumpThread);
      return;
    }
    const jumpName = t.closest('[data-jump-name]');
    if (jumpName?.dataset.jumpName) {
      jumpToNamedThread(jumpName.dataset.jumpName);
      return;
    }
    const ansQ = t.closest('[data-answer-q]');
    if (ansQ) {
      ansQ.disabled = true;
      api('/api/questions/answer', { questionId: ansQ.dataset.answerQ, answer: ansQ.dataset.qVal })
        .then(() => showToast('Reply sent'))
        .catch((err) => {
          ansQ.disabled = false;
          showToast(err.message);
        });
      return;
    }
    const reactBtn = t.closest('[data-react-msg]');
    if (reactBtn) {
      const cur = getSelected();
      if (cur)
        api('/api/messages/react', {
          threadId: cur.item.id,
          messageId: reactBtn.dataset.reactMsg,
          emoji: reactBtn.dataset.emoji
        });
      return;
    }
    const rep = t.closest('[data-reply-msg]');
    if (rep) {
      ui.replyToId = rep.dataset.replyMsg;
      renderComposerChips();
      $('composerInput')?.focus();
      return;
    }
    if (t.closest('[data-clear-reply]')) {
      ui.replyToId = null;
      renderComposerChips();
      return;
    }
    if (t.closest('[data-clear-skill]')) {
      ui.skillSlug = null;
      renderComposerChips();
      return;
    }
    const useSkill = t.closest('[data-use-skill]');
    if (useSkill) {
      hidePopoverEl($('composerToolsMenu'));
      ui.skillSlug = useSkill.dataset.useSkill;
      renderComposerChips();
      $('composerInput')?.focus();
      showToast('Skill ready to use');
      return;
    }
    const cpyMsg = t.closest('[data-copy-msg]');
    if (cpyMsg) {
      const m = getSelected()?.item.messages?.find((x) => x.id === cpyMsg.dataset.copyMsg);
      if (m) copyText(m.text);
      return;
    }
    const delMsg = t.closest('[data-del-msg]');
    if (delMsg) {
      const cur = getSelected();
      if (cur)
        confirmAction('Delete message?', 'Removes this message from the chat.', () =>
          api('/api/messages/delete', { threadId: cur.item.id, messageId: delMsg.dataset.delMsg })
        );
      return;
    }
    const cpyCode = t.closest('[data-copy-code]');
    if (cpyCode) {
      copyText(cpyCode.closest('.gb-mermaid-card, pre')?.querySelector('code')?.textContent || '', 'Code copied');
      return;
    }
    const cpyVal = t.closest('[data-copy-val]');
    if (cpyVal) {
      copyText(cpyVal.dataset.copyVal);
      return;
    }

    // Antigravity Native UI Component interactions (<plugin-card>, sidecar:// pills, conversation:// links, carousels)
    const pInstall = t.closest('[data-plugin-install]');
    if (pInstall) {
      const catalogId = pInstall.dataset.pluginInstall;
      pInstall.disabled = true;
      pInstall.textContent = 'Adding…';
      api('/api/plugins/install', { catalogId })
        .then((res) => {
          ui.lastTranscriptSig = '';
          renderTranscript();
          showToast(`Added ${res.info?.displayName || 'plugin'}`);
        })
        .catch((err) => {
          pInstall.disabled = false;
          pInstall.textContent = 'Add';
          showToast(err.message);
        });
      return;
    }
    const pEnable = t.closest('[data-plugin-enable]');
    if (pEnable) {
      const name = pEnable.dataset.pluginEnable;
      pEnable.disabled = true;
      pEnable.textContent = 'Enabling…';
      api('/api/plugins/enable', { name })
        .then(() => {
          ui.lastTranscriptSig = '';
          renderTranscript();
          showToast(`Enabled ${name}`);
        })
        .catch((err) => {
          pEnable.disabled = false;
          pEnable.textContent = 'Enable';
          showToast(err.message);
        });
      return;
    }
    if (t.closest('#btnRefreshConnectors')) {
      refreshConnectors();
      return;
    }
    const connEnable = t.closest('[data-conn-enable]');
    if (connEnable) {
      const name = connEnable.dataset.connEnable;
      const id = connEnable.dataset.connId || '';
      const kind = connEnable.dataset.connKind || '';
      connEnable.disabled = true;
      connEnable.textContent = 'Enabling…';
      api('/api/connectors/toggle', { id, kind, name, enabled: true })
        .then((res) => {
          if (snapshot && Array.isArray(res?.connectors)) snapshot.connectors = res.connectors;
          renderConnectorsBadge();
          renderConnectorsMenu();
          showToast(`Enabled ${name}`);
        })
        .catch((err) => {
          connEnable.disabled = false;
          connEnable.textContent = 'Enable';
          showToast(err.message);
        });
      return;
    }
    const pluginAuth = t.closest('[data-plugin-auth]');
    if (pluginAuth) {
      if (isEmbeddedInAntigravityApp() && window.sidecar?.auth?.requestCredentialRefresh) {
        window.sidecar.auth.requestCredentialRefresh();
        showToast('Opened Plugins sign-in');
      } else {
        const targetName = pluginAuth.dataset.pluginAuth;
        if ($('connectorsMenu')?.contains(pluginAuth)) {
          ui.connectorAuthHint = targetName && targetName !== '1' ? targetName : 'connector';
          renderConnectorsMenu();
        } else {
          showToast("Run 'agy' in your terminal (or open Plugins Manager in Antigravity App) to sign in");
        }
      }
      return;
    }
    if (t.closest('#btnDismissConnHint')) {
      ui.connectorAuthHint = '';
      renderConnectorsMenu();
      return;
    }
    const copyCmdBtn = t.closest('[data-copy-cmd]');
    if (copyCmdBtn?.dataset.copyCmd) {
      copyText(copyCmdBtn.dataset.copyCmd, 'Command copied');
      return;
    }
    if (t.closest('#btnRefreshRuntime, [data-refresh-runtime]')) {
      refreshRuntimeStatus({ showErrors: true });
      return;
    }
    if (t.closest('#btnReconnectLive')) {
      liveReconnectDelayMs = 1500;
      ui.liveStatus = 'reconnecting';
      renderRuntimeStatusIndicator();
      connectLiveEvents(true);
      poll({ force: true });
      return;
    }
    if (t.closest('#btnDismissStatusBanner')) {
      ui.runtimeBannerDismissed = true;
      renderRuntimeStatusIndicator();
      return;
    }
    if (t.closest('[data-open-runtime-settings]')) {
      openSettingsDlg({ tab: 'general' });
      setTimeout(() => $('settingsRuntimeSection')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30);
      return;
    }
    if (t.closest('#btnRefreshCompFiles') || t.closest('#btnRetryCompFiles')) {
      const b = activeBot();
      if (b) ensureComputerFilesLoaded(b, true);
      return;
    }
    if (t.closest('#btnShowAllCompFiles')) {
      ui.showAllCompFiles = !ui.showAllCompFiles;
      renderDrawer(true);
      return;
    }
    const openSidecar = t.closest('[data-open-sidecar]');
    if (openSidecar?.dataset.openSidecar) {
      const uri = openSidecar.dataset.openSidecar;
      const bodyPart = uri.replace(/^sidecar:\/\//i, '');
      const parts = bodyPart.split('/');
      const sidecarId = parts.length >= 2 && parts[1] && !parts[1].includes('.') ? `${parts[0]}/${parts[1]}` : parts[0];
      const pathPart = bodyPart.slice(sidecarId.length) || '/';
      if (isEmbeddedInAntigravityApp() && window.sidecar?.ui?.toggleAuxPane) {
        window.sidecar.ui.toggleAuxPane({ tabType: 'sidecar', sidecarId, path: pathPart, uri });
      } else {
        copyText(uri, 'Plugin link copied');
      }
      return;
    }
    const openConv = t.closest('[data-open-conv]');
    if (openConv?.dataset.openConv) {
      const convId = openConv.dataset.openConv;
      if (isEmbeddedInAntigravityApp() && window.sidecar?.ui?.toggleConversation) {
        window.sidecar.ui.toggleConversation(convId);
      } else {
        copyText(`conversation://${convId}`, 'Conversation link copied');
      }
      return;
    }
    const carStep = t.closest('[data-carousel-step]');
    if (carStep) {
      const car = carStep.closest('.gb-carousel');
      if (car) {
        const total = Number(car.dataset.carouselTotal || 1);
        const cur = Number(car.dataset.carouselCur || 0);
        const next = (cur + Number(carStep.dataset.carouselStep) + total) % total;
        car.dataset.carouselCur = String(next);
        car.querySelectorAll('.gb-carousel-slide').forEach((s, idx) => {
          s.hidden = idx !== next;
        });
        const cnt = car.querySelector('.gb-carousel-count');
        if (cnt) cnt.textContent = `${next + 1} / ${total}`;
      }
      return;
    }

    // Mention picker & queue
    const mItem = t.closest('[data-mention-i]');
    if (mItem) {
      insertMention(Number(mItem.dataset.mentionI));
      return;
    }
    const qNow = t.closest('[data-queue-now]');
    if (qNow) {
      sendQueuedNow(Number(qNow.dataset.queueNow));
      return;
    }
    const qRm = t.closest('[data-queue-rm]');
    if (qRm) {
      const cur = getSelected();
      if (cur && ui.chatQueue?.[cur.item.id]) {
        ui.chatQueue[cur.item.id].splice(Number(qRm.dataset.queueRm), 1);
        renderComposerQueue();
      }
      return;
    }

    // Drawer interactions
    const dTab = t.closest('[data-drawer-tab]');
    if (dTab) {
      ui.drawerTab = dTab.dataset.drawerTab;
      renderDrawer(true);
      return;
    }
    const activeBot = () => {
      const c = getSelected();
      return c?.bot || (c?.type === 'bot' ? c.item : null);
    };
    if (t.closest('#btnDrawerExportBot')) {
      const b = activeBot();
      if (b) openPackageDlg({ mode: 'export', botId: b.id });
      return;
    }
    if (t.closest('#btnDrawerAskRoutine')) {
      const b = activeBot();
      openRoutineEditorDlg({ botId: b?.id || null });
      return;
    }
    const restRev = t.closest('[data-restore-rev]');
    if (restRev) {
      const b = activeBot();
      if (b)
        api('/api/bots/restore-revision', { botId: b.id, revisionId: restRev.dataset.restoreRev })
          .then(() => showToast('Restored previous version'))
          .catch((err) => showToast(err.message));
      return;
    }
    const confMem = t.closest('[data-confirm-mem]');
    if (confMem) {
      const b = activeBot();
      if (b)
        api('/api/memories/confirm', { botId: b.id, memoryId: confMem.dataset.confirmMem }).then(() =>
          showToast('Saved to memory')
        );
      return;
    }
    const revMj = t.closest('[data-revert-mj]');
    if (revMj) {
      const b = activeBot();
      if (b)
        api('/api/memories/revert', { botId: b.id, journalId: revMj.dataset.revertMj }).then(() =>
          showToast('Undid memory change')
        );
      return;
    }
    const delSecMem = t.closest('[data-del-secmem]');
    if (delSecMem) {
      api('/api/section-memory/delete', { sectionId: delSecMem.dataset.secId, id: delSecMem.dataset.delSecmem }).then(
        () => showToast('Removed note')
      );
      return;
    }
    if (t.closest('#btnRunDream')) {
      const b = activeBot();
      if (b) {
        api('/api/bots/dream', { botId: b.id }).then((res) => {
          const mc = res.dream?.candidateMemories?.length || 0;
          const ic = res.dream?.suggestedIdeas?.length || 0;
          showToast(mc || ic ? `Found ${mc} note(s) & ${ic} idea(s)` : 'All caught up');
        });
      }
      return;
    }
    if (t.closest('#btnTidyMem')) {
      const b = activeBot();
      if (b)
        api('/api/memories/tidy', { botId: b.id }).then((res) =>
          showToast(res.tidy?.archivedDelta ? `Cleaned up ${res.tidy.archivedDelta} note(s)` : 'Already tidy')
        );
      return;
    }
    const applyIdea = t.closest('[data-apply-idea]');
    if (applyIdea) {
      const b = activeBot();
      if (b) {
        api('/api/bots/dismiss-idea', { botId: b.id, ideaId: applyIdea.dataset.applyIdea }).catch(() => {});
        const ideaPrompt = applyIdea.dataset.ideaPrompt || '';
        openRoutineEditorDlg({ botId: b.id, prefillName: ideaPrompt.slice(0, 42), prefillPrompt: ideaPrompt });
      }
      return;
    }
    const disIdea = t.closest('[data-dismiss-idea]');
    if (disIdea) {
      const b = activeBot();
      if (b) api('/api/bots/dismiss-idea', { botId: b.id, ideaId: disIdea.dataset.dismissIdea });
      return;
    }
    if (t.closest('#btnToggleAvatarPick')) {
      ui.avatarPickerOpen = !ui.avatarPickerOpen;
      renderDrawer(true);
      return;
    }
    if (t.closest('#btnDrawerEditBot')) {
      const b = activeBot();
      if (b) openEditBotDlg(b.id, { focusDetails: true });
      return;
    }
    if (t.closest('#btnCloneBot')) {
      const b = activeBot();
      if (b)
        api('/api/bots/clone', { botId: b.id }).then((res) => {
          selectThread(res.bot.id);
          showToast(`Duplicated ${res.bot.name}`);
        });
      return;
    }
    if (t.closest('#btnToggleAllLib')) {
      ui.showAllLib = !ui.showAllLib;
      renderDrawer(true);
      return;
    }
    if (t.closest('#btnToggleAllMem')) {
      ui.showAllMem = !ui.showAllMem;
      renderDrawer(true);
      return;
    }
    const pinLib = t.closest('[data-pin-lib]');
    if (pinLib) {
      const b = activeBot();
      if (b)
        api('/api/library/pin', { botId: b.id, itemId: pinLib.dataset.pinLib, pinned: pinLib.dataset.pinned !== '1' });
      return;
    }
    const openFile = t.closest('[data-open-file]');
    if (openFile?.dataset.openFile) {
      const rawPath = openFile.dataset.openFile;
      if (typeof openFilePreview === 'function') {
        openFilePreview(rawPath);
      } else {
        const fileUri = rawPath.startsWith('file://') ? rawPath : rawPath.startsWith('/') ? `file://${rawPath}` : '';
        if (fileUri && isEmbeddedInAntigravityApp() && window.sidecar?.ui?.toggleAuxPane)
          window.sidecar.ui.toggleAuxPane({ tabType: 'fileView', uri: fileUri });
        else copyText(rawPath, 'Path copied');
      }
      return;
    }
    if (t.closest('#btnPreviewBack')) {
      navigateFilePreview(-1);
      return;
    }
    const pvMode = t.closest('[data-preview-view]');
    if (pvMode && ui.filePreview) {
      ui.filePreview.viewMode = pvMode.dataset.previewView === 'source' ? 'source' : 'demo';
      renderFilePreviewDlg();
      return;
    }
    const pvCopyBtn = t.closest('#btnPreviewCopy');
    if (pvCopyBtn && ui.filePreview?.file?.content !== null && ui.filePreview?.file?.content !== undefined) {
      copyText(ui.filePreview.file.content, 'Copied to clipboard');
      const labelSpan = pvCopyBtn.querySelector('span');
      if (labelSpan) {
        const orig = labelSpan.textContent;
        labelSpan.textContent = 'Copied';
        setTimeout(() => {
          if (labelSpan.isConnected) labelSpan.textContent = orig;
        }, 1400);
      }
      return;
    }
    const pvCopyJsonBtn = t.closest('#btnPreviewCopyJson');
    if (pvCopyJsonBtn && ui.filePreview?.file?.content) {
      let pretty = ui.filePreview.file.content;
      try {
        pretty = JSON.stringify(JSON.parse(pretty), null, 2);
      } catch {}
      copyText(pretty, 'Formatted JSON copied');
      const labelSpan = pvCopyJsonBtn.querySelector('span');
      if (labelSpan) {
        const orig = labelSpan.textContent;
        labelSpan.textContent = 'Copied';
        setTimeout(() => {
          if (labelSpan.isConnected) labelSpan.textContent = orig;
        }, 1400);
      }
      return;
    }
    if (t.closest('#btnPreviewWrap') && ui.filePreview) {
      ui.filePreview.wrap = !ui.filePreview.wrap;
      const scroller = $('previewCodeScroll');
      const wrapBtn = $('btnPreviewWrap');
      scroller?.classList.toggle('is-wrap', ui.filePreview.wrap);
      wrapBtn?.classList.toggle('active', ui.filePreview.wrap);
      wrapBtn?.setAttribute('aria-pressed', String(ui.filePreview.wrap));
      return;
    }
    const htmlVp = t.closest('[data-html-vp]');
    if (htmlVp && ui.filePreview) {
      ui.filePreview.htmlViewport = htmlVp.dataset.htmlVp || 'full';
      const stage = document.querySelector('#dlgFilePreview .gb-preview-frame-stage');
      if (stage) {
        stage.className = `gb-preview-frame-stage is-vp-${ui.filePreview.htmlViewport}`;
        document.querySelectorAll('#dlgFilePreview [data-html-vp]').forEach((btn) => {
          btn.classList.toggle('active', btn.dataset.htmlVp === ui.filePreview.htmlViewport);
        });
      }
      return;
    }
    if (t.closest('#btnPreviewReload') && ui.filePreview) {
      ui.filePreview.reloadSeq = (ui.filePreview.reloadSeq || 0) + 1;
      renderFilePreviewDlg();
      return;
    }
    const imgZoomBtn = t.closest('[data-img-zoom]');
    if (imgZoomBtn && ui.filePreview) {
      const action = imgZoomBtn.dataset.imgZoom;
      if (action === 'fit') ui.filePreview.imgZoom = 100;
      else
        ui.filePreview.imgZoom = Math.max(
          25,
          Math.min(400, (Number(ui.filePreview.imgZoom) || 100) + Number(action || 0))
        );
      renderFilePreviewDlg();
      return;
    }
    if (t.closest('#btnPreviewImgGrid') && ui.filePreview) {
      ui.filePreview.imgGrid = !ui.filePreview.imgGrid;
      renderFilePreviewDlg();
      return;
    }
    const jsonToggle = t.closest('[data-json-toggle]');
    if (jsonToggle) {
      const expand = jsonToggle.dataset.jsonToggle === 'expand';
      document.querySelectorAll('#previewJsonTree details.gb-jt-node').forEach((d) => {
        d.open = expand;
      });
      return;
    }
    if (t.closest('#btnCloseFilePreview')) {
      closeDlg('dlgFilePreview');
      return;
    }
    const pinMem = t.closest('[data-pin-mem]');
    if (pinMem) {
      const b = activeBot();
      if (b)
        api('/api/memories/upsert', {
          botId: b.id,
          memoryId: pinMem.dataset.pinMem,
          pinned: pinMem.dataset.pinned !== '1'
        });
      return;
    }
    const delMem = t.closest('[data-del-mem]');
    if (delMem) {
      const b = activeBot();
      if (b)
        api('/api/memories/delete', { botId: b.id, memoryId: delMem.dataset.delMem }).then(() =>
          showToast('Forgotten')
        );
      return;
    }
    const sm = t.closest('[data-set-mascot]');
    if (sm) {
      const b = activeBot();
      if (b) api('/api/bots/upsert', { id: b.id, mascot: sm.dataset.setMascot });
      return;
    }
    const sc = t.closest('[data-set-color]');
    if (sc) {
      const b = activeBot();
      if (b) api('/api/bots/upsert', { id: b.id, color: sc.dataset.setColor });
      return;
    }
    const watchComp = t.closest('[data-watch-comp]');
    if (watchComp && !t.closest('button[data-frame-step]')) {
      openComputerWindow(watchComp.dataset.watchComp);
      return;
    }
    const cwinView = t.closest('[data-cwin-view]');
    if (cwinView) {
      ui.compWinView = cwinView.dataset.cwinView;
      renderComputerWindow();
      return;
    }
    if (t.closest('#btnExpandComputerWin')) {
      ui.compWinExpanded = !ui.compWinExpanded;
      $('dlgComputer')?.classList.toggle('is-expanded', ui.compWinExpanded);
      renderComputerWindow();
      return;
    }
    if (t.closest('#btnCloseComputerWin')) {
      stopComputerWindowStream();
      closeDlg('dlgComputer');
      return;
    }
    if (t.closest('#btnToggleMaskCompInput')) {
      const curVal = $('compWinTypeInput')?.value || '';
      ui.compWinMaskInput = !ui.compWinMaskInput;
      renderComputerWindow();
      if ($('compWinTypeInput')) {
        $('compWinTypeInput').value = curVal;
        $('compWinTypeInput').focus();
      }
      return;
    }
    if (t.closest('#btnCompWinTypeEnter') && ui.compWinBotId) {
      const txt = $('compWinTypeInput')?.value || '';
      if ($('compWinTypeInput')) $('compWinTypeInput').value = '';
      api('/api/computer/browser', {
        botId: ui.compWinBotId,
        action: 'human_input',
        kind: txt ? 'text' : 'key',
        text: txt,
        key: 'Enter',
        submit: Boolean(txt),
        persistFrame: true
      })
        .then((res) => {
          ui.compWinStatus = {
            ...(ui.compWinStatus || {}),
            botId: ui.compWinBotId,
            running: true,
            url: res.url,
            title: res.title
          };
          preloadComputerLiveFrame(ui.compWinBotId, { fresh: false });
        })
        .catch((err) => showToast(err.message));
      return;
    }
    const cwinLaunch = t.closest('[data-cwin-launch]');
    if (cwinLaunch && ui.compWinBotId) {
      cwinLaunch.disabled = true;
      ui.compWinManual = true;
      api('/api/computer/browser', { botId: ui.compWinBotId, action: 'open', url: cwinLaunch.dataset.cwinLaunch })
        .then((res) => {
          ui.compWinStatus = {
            ...(ui.compWinStatus || {}),
            botId: ui.compWinBotId,
            running: true,
            url: res.url,
            title: res.title
          };
          preloadComputerLiveFrame(ui.compWinBotId, { fresh: false });
          renderComputerWindow();
        })
        .catch((err) => {
          cwinLaunch.disabled = false;
          showToast(err.message);
        });
      return;
    }
    const cwinAct = t.closest('[data-cwin-act]');
    if (cwinAct && ui.compWinBotId) {
      api('/api/computer/browser', { botId: ui.compWinBotId, action: cwinAct.dataset.cwinAct })
        .then((res) => {
          ui.compWinStatus = {
            ...(ui.compWinStatus || {}),
            botId: ui.compWinBotId,
            running: true,
            url: res.url,
            title: res.title
          };
          preloadComputerLiveFrame(ui.compWinBotId, { fresh: false });
          refreshComputerWindowStatus(ui.compWinBotId);
        })
        .catch((err) => showToast(err.message));
      return;
    }
    const cwinTab = t.closest('[data-cwin-tab]');
    if (cwinTab && ui.compWinBotId) {
      api('/api/computer/browser', { botId: ui.compWinBotId, action: 'switch_tab', tabId: cwinTab.dataset.cwinTab })
        .then(() => refreshComputerWindowStatus(ui.compWinBotId))
        .catch((err) => showToast(err.message));
      return;
    }
    if (t.id === 'compWinImg' && ui.compWinBotId) {
      const rect = t.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const x = Math.round(((e.clientX - rect.left) / rect.width) * 1280);
        const y = Math.round(((e.clientY - rect.top) / rect.height) * 800);
        const rip = $('compWinRipple');
        if (rip) {
          rip.style.left = `${e.clientX - rect.left}px`;
          rip.style.top = `${e.clientY - rect.top}px`;
          rip.hidden = false;
          setTimeout(() => {
            rip.hidden = true;
          }, 380);
        }
        $('compWinStage')?.focus();
        api('/api/computer/browser', {
          botId: ui.compWinBotId,
          action: 'human_input',
          kind: e.detail >= 2 ? 'dblclick' : 'click',
          x,
          y,
          persistFrame: true
        })
          .then((res) => {
            ui.compWinStatus = {
              ...(ui.compWinStatus || {}),
              botId: ui.compWinBotId,
              running: true,
              url: res.url,
              title: res.title
            };
            preloadComputerLiveFrame(ui.compWinBotId, { fresh: false });
            if ($('compWinUrlInput') && document.activeElement !== $('compWinUrlInput') && res.url) {
              $('compWinUrlInput').value = res.url;
            }
          })
          .catch((err) => showToast(err.message));
      }
      return;
    }

    // Computer Tab interactions (Scrubber, Consent, Drive Explorer, Upload Staging)
    const fStep = t.closest('[data-frame-step]');
    if (fStep) {
      const b = activeBot();
      const frames = b?.computer?.screenHistory || [];
      if (frames.length > 1) {
        const curIdx = typeof ui.compFrameIdx === 'number' ? ui.compFrameIdx : frames.length - 1;
        ui.compFrameIdx = (curIdx + Number(fStep.dataset.frameStep) + frames.length) % frames.length;
        renderDrawer(true);
      }
      return;
    }
    if (t.closest('#btnGrantHostConsent')) {
      const b = activeBot();
      if (b)
        api('/api/computer/configure', { botId: b.id, grantHostConsent: true })
          .then(() => showToast(`Allowed ${b.name} on This Mac`))
          .catch((err) => showToast(err.message));
      return;
    }
    if (t.closest('#btnRevokeHostConsent')) {
      const b = activeBot();
      if (b)
        api('/api/computer/configure', { botId: b.id, grantHostConsent: false })
          .then(() => showToast('Revoked This Mac consent'))
          .catch((err) => showToast(err.message));
      return;
    }
    const rmHostPath = t.closest('[data-rm-host-path]');
    if (rmHostPath) {
      const b = activeBot();
      if (b) {
        const nextPaths = (b.computer?.allowedPaths || []).filter((p) => p !== rmHostPath.dataset.rmHostPath);
        api('/api/computer/configure', { botId: b.id, allowedPaths: nextPaths })
          .then(() => showToast('Removed folder'))
          .catch((err) => showToast(err.message));
      }
      return;
    }
    if (t.closest('#btnToggleCompMount')) {
      const b = activeBot();
      if (b) {
        const opening = !(ui.compMountOpen && ui.compMountBotId === b.id);
        ui.compMountOpen = opening;
        ui.compMountBotId = opening ? b.id : null;
        renderDrawer(true);
        if (opening) {
          requestAnimationFrame(() => $('compMountPathInput')?.focus());
        }
      }
      return;
    }
    const rmMountPath = t.closest('[data-rm-mount-path]');
    if (rmMountPath) {
      const b = activeBot();
      if (b) {
        const nextMounts = (b.computer?.mountedDirs || []).filter((m) => m.path !== rmMountPath.dataset.rmMountPath);
        api('/api/computer/configure', { botId: b.id, mountedDirs: nextMounts })
          .then(() => {
            renderDrawer(true);
            showToast('Unmounted folder');
          })
          .catch((err) => showToast(err.message));
      }
      return;
    }
    const toggleMountBtn = t.closest('[data-toggle-mount-access]');
    if (toggleMountBtn) {
      const b = activeBot();
      if (b) {
        const targetPath = toggleMountBtn.dataset.toggleMountAccess;
        const nextMounts = (b.computer?.mountedDirs || []).map((m) =>
          m.path === targetPath ? { path: m.path, access: m.access === 'ro' ? 'rw' : 'ro' } : m
        );
        api('/api/computer/configure', { botId: b.id, mountedDirs: nextMounts })
          .then(() => {
            renderDrawer(true);
            showToast('Updated mount access');
          })
          .catch((err) => showToast(err.message));
      }
      return;
    }
    if (t.closest('#btnCaptureHostScreen')) {
      const b = activeBot();
      if (b) {
        const btn = $('btnCaptureHostScreen');
        if (btn) {
          btn.disabled = true;
          btn.textContent = 'Capturing…';
        }
        api('/api/computer/capture-screen', { botId: b.id })
          .then(() => {
            ui.compFrameIdx = null;
            showToast('Captured preview');
          })
          .catch((err) => showToast(err.message))
          .finally(() => {
            if (btn) {
              btn.disabled = false;
              btn.textContent = 'Capture';
            }
          });
      }
      return;
    }
    const cScope = t.closest('[data-comp-scope]');
    if (cScope) {
      ui.compScope = cScope.dataset.compScope === 'shared' ? 'shared' : 'bot';
      ui.compSubpath = '';
      ui.compPreview = null;
      ui.compFilesKey = '';
      const b = activeBot();
      if (b) ensureComputerFilesLoaded(b, true);
      renderDrawer(true);
      return;
    }
    const cDir = t.closest('[data-comp-dir]');
    if (cDir) {
      ui.compSubpath = cDir.dataset.compDir || '';
      ui.compPreview = null;
      ui.compFilesKey = '';
      const b = activeBot();
      if (b) ensureComputerFilesLoaded(b, true);
      renderDrawer(true);
      return;
    }
    const cPrev = t.closest('[data-comp-preview]');
    if (cPrev) {
      const b = activeBot();
      const scope = ui.compScope === 'shared' ? 'shared' : 'bot';
      if (b) {
        api(
          `/api/computer/read?botId=${encodeURIComponent(b.id)}&scope=${encodeURIComponent(scope)}&path=${encodeURIComponent(cPrev.dataset.compPreview)}`
        )
          .then((res) => {
            ui.compPreview = res.file;
            renderDrawer(true);
          })
          .catch((err) => showToast(err.message));
      }
      return;
    }
    if (t.closest('#btnCloseCompPreview')) {
      ui.compPreview = null;
      renderDrawer(true);
      return;
    }
    if (t.closest('#btnCompUpload')) {
      $('compFileInput')?.click();
      return;
    }
    const cStage = t.closest('[data-comp-stage]');
    if (cStage) {
      const b = activeBot();
      const scope = ui.compScope === 'shared' ? 'shared' : 'bot';
      if (b) {
        api('/api/computer/stage-browser', { botId: b.id, scope, path: cStage.dataset.compStage })
          .then((res) => {
            ensureComputerFilesLoaded(b, true);
            showToast(`Staged ${res.filename} for Browser upload`);
          })
          .catch((err) => showToast(err.message));
      }
      return;
    }
    const cShare = t.closest('[data-comp-share]');
    if (cShare) {
      const b = activeBot();
      const scope = ui.compScope === 'shared' ? 'shared' : 'bot';
      const toScope = scope === 'bot' ? 'shared' : 'bot';
      if (b) {
        api('/api/computer/copy', { botId: b.id, fromScope: scope, fromPath: cShare.dataset.compShare, toScope })
          .then(() => showToast(toScope === 'shared' ? 'Copied to Team Shared' : `Copied to ${b.name}'s files`))
          .catch((err) => showToast(err.message));
      }
      return;
    }
    const cDel = t.closest('[data-comp-del]');
    if (cDel) {
      const b = activeBot();
      const scope = ui.compScope === 'shared' ? 'shared' : 'bot';
      const rel = cDel.dataset.compDel;
      if (b && rel) {
        confirmAction(`Delete "${rel.split('/').pop()}"?`, 'Removes this file from the drive.', () =>
          api('/api/computer/delete', { botId: b.id, scope, path: rel }).then(() => {
            if (ui.compPreview?.relPath === rel) ui.compPreview = null;
            ensureComputerFilesLoaded(b, true);
            showToast('File deleted');
          })
        );
      }
      return;
    }
    if (t.closest('#btnResetBot')) {
      const b = activeBot();
      if (b) {
        confirmAction(
          'Start a fresh chat?',
          'Clears conversation history while keeping saved memories and schedules.',
          () => api('/api/bots/reset', { botId: b.id }).then(() => showToast('Fresh chat started')),
          'Reset'
        );
      }
      return;
    }
    if (t.closest('#btnDeleteBot')) {
      const b = activeBot();
      if (b)
        confirmAction(`Delete ${b.name}?`, 'Erases its chat, memory, and schedules.', () => {
          ui.drawerOpen = false;
          return api('/api/bots/delete', { botId: b.id });
        });
      return;
    }
    if (t.closest('#btnDelGroup')) {
      const cur = getSelected();
      if (cur?.type === 'group')
        confirmAction(`Delete "${cur.item.name}"?`, 'Your Bots stay untouched.', () => {
          ui.drawerOpen = false;
          return api('/api/groups/delete', { groupId: cur.item.id });
        });
      return;
    }
    const gAdd = t.closest('[data-grp-add]');
    if (gAdd) {
      const cur = getSelected();
      if (cur?.type === 'group')
        api('/api/groups/upsert', { id: cur.item.id, memberIds: [...cur.item.memberIds, gAdd.dataset.grpAdd] });
      return;
    }
    const gRem = t.closest('[data-grp-rem]');
    if (gRem) {
      const cur = getSelected();
      if (cur?.type === 'group')
        api('/api/groups/upsert', {
          id: cur.item.id,
          memberIds: cur.item.memberIds.filter((x) => x !== gRem.dataset.grpRem)
        });
      return;
    }
    const gHold = t.closest('[data-grp-hold]');
    if (gHold) {
      const cur = getSelected();
      if (cur?.type === 'group') {
        const bid = gHold.dataset.grpHold;
        const curPaused = cur.item.pausedBotIds || [];
        const nextPaused = curPaused.includes(bid) ? curPaused.filter((x) => x !== bid) : [...curPaused, bid];
        api('/api/groups/upsert', { id: cur.item.id, pausedBotIds: nextPaused }).then(() =>
          showToast(nextPaused.includes(bid) ? 'Paused in this group' : 'Resumed in this group')
        );
      }
      return;
    }

    // Schedules Hub & Editor
    if (t.closest('[data-stop]')) return;
    const hubTab = t.closest('[data-hub-tab]');
    if (hubTab) {
      ui.routinesHubTab = hubTab.dataset.hubTab;
      renderRoutinesHubDlg();
      if (ui.routinesHubTab === 'timeline') refreshRoutinesTimeline();
      return;
    }
    if (t.closest('[data-open-rt-editor]')) {
      closeDlg('dlgRoutinesHub');
      openRoutineEditorDlg();
      return;
    }
    const openRt = t.closest('[data-open-rt]');
    if (openRt) {
      closeDlg('dlgRoutinesHub');
      openRoutineDlg(openRt.dataset.openRt);
      return;
    }
    const rtEdit = t.closest('[data-rt-edit]');
    if (rtEdit) {
      openRoutineEditorDlg({ routineId: rtEdit.dataset.rtEdit });
      return;
    }
    const syncRtEditorDraft = () => {
      if (!ui.routineEditor) return;
      if ($('rtBotSelect')) ui.routineEditor.botId = $('rtBotSelect').value;
      if ($('rtNameInput')) ui.routineEditor.name = $('rtNameInput').value;
      if ($('rtPromptInput')) ui.routineEditor.prompt = $('rtPromptInput').value;
      if ($('rtCronInput')) ui.routineEditor.cronExpression = $('rtCronInput').value;
      if ($('rtIntervalSelect')) ui.routineEditor.intervalMinutes = Number($('rtIntervalSelect').value);
      if ($('rtDelaySelect')) ui.routineEditor.delayMinutes = Number($('rtDelaySelect').value);
      if ($('rtQuietChk')) ui.routineEditor.quietWhenIdle = Boolean($('rtQuietChk').checked);
      if ($('rtDoneWhenInput')) ui.routineEditor.doneWhen = $('rtDoneWhenInput').value;
    };
    const rtPreset = t.closest('[data-rt-preset]');
    if (rtPreset && ui.routineEditor) {
      syncRtEditorDraft();
      ui.routineEditor.preset = rtPreset.dataset.rtPreset;
      renderRoutineDlg();
      return;
    }
    const rtAccess = t.closest('[data-rt-access]');
    if (rtAccess && ui.routineEditor) {
      syncRtEditorDraft();
      ui.routineEditor.accessMode = rtAccess.dataset.rtAccess;
      renderRoutineDlg();
      return;
    }
    const rtAnswer = t.closest('[data-rt-answer]');
    if (rtAnswer) {
      const r = (snapshot?.routines || []).find((x) => x.id === rtAnswer.dataset.rtAnswer);
      if (r) {
        closeDlg('dlgRoutine');
        closeDlg('dlgRoutinesHub');
        selectThread(r.botId);
        $('composerInput').value = `For "${r.name}": `;
        autosize();
        updateSendBtn();
        $('composerInput').focus();
      }
      return;
    }
    const rtTog = t.closest('[data-rt-toggle]');
    if (rtTog) {
      api('/api/routines/toggle', { routineId: rtTog.dataset.rtToggle, enabled: rtTog.dataset.on !== '1' }).then(() => {
        if ($('dlgRoutinesHub')?.open && ui.routinesHubTab === 'timeline') refreshRoutinesTimeline();
      });
      return;
    }
    const rtTest = t.closest('[data-rt-test]');
    if (rtTest) {
      rtTest.disabled = true;
      rtTest.textContent = 'Running…';
      api('/api/routines/test', { routineId: rtTest.dataset.rtTest })
        .then(() => showToast('Started'))
        .finally(() => {
          rtTest.disabled = false;
          rtTest.textContent = 'Run now';
        });
      return;
    }
    const rtRotate = t.closest('[data-rt-rotate]');
    if (rtRotate) {
      api('/api/routines/rotate-key', { routineId: rtRotate.dataset.rtRotate }).then(() => showToast('Key rotated'));
      return;
    }
    const rtDel = t.closest('[data-rt-del]');
    if (rtDel) {
      const rid = rtDel.dataset.rtDel;
      const rt = (snapshot?.routines || []).find((x) => x.id === rid);
      confirmAction(`Delete "${rt?.name || 'schedule'}"?`, 'Removes this schedule and its history.', () => {
        closeDlg('dlgRoutine');
        return api('/api/routines/delete', { routineId: rid }).then(() => showToast('Schedule deleted'));
      });
      return;
    }

    // 2-Column Settings navigation & buttons
    const sTab = t.closest('[data-settings-tab]')?.dataset.settingsTab;
    if (sTab) {
      ui.settingsTab = sTab;
      renderSettingsDlg();
      return;
    }
    const delRule = t.closest('[data-del-rule]');
    if (delRule) {
      api('/api/rules/delete', { id: delRule.dataset.delRule });
      return;
    }
    const delShared = t.closest('[data-del-shared]');
    if (delShared) {
      api('/api/shared-memory/delete', { id: delShared.dataset.delShared });
      return;
    }
    if (t.closest('#btnSettingsOpenRoutines')) {
      closeDlg('dlgSettings');
      openRoutinesHubDlg();
      return;
    }
    if (t.closest('#btnSettingsOpenPackage')) {
      closeDlg('dlgSettings');
      openPackageDlg();
      return;
    }
    if (t.closest('#btnOpenShortcuts')) {
      closeDlg('dlgSettings');
      openShortcutsDlg();
      return;
    }
    if (t.closest('#btnStudioSignOut')) {
      fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      }).finally(() => window.location.reload());
      return;
    }

    // Palette
    const palItem = t.closest('[data-pal-idx]');
    if (palItem) {
      const it = ui.paletteItems[Number(palItem.dataset.palIdx)];
      closeDlg('dlgPalette');
      if (it?.fn) it.fn();
    }
  });

  // Top-level sidebar & chat controls
  $('btnOpenPalette').addEventListener('click', openPalette);
  $('btnPlus').addEventListener('click', () => openCreateBotDlg());
  $('btnOpenTemplates').addEventListener('click', () => openTemplatesDlg());
  $('btnOpenSettings').addEventListener('click', () => openSettingsDlg());
  $('btnRuntimeStatus')?.addEventListener('click', () => {
    openSettingsDlg({ tab: 'general' });
    setTimeout(() => $('settingsRuntimeSection')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30);
  });
  $('btnToggleHidden').addEventListener('click', () => {
    ui.hiddenOpen = !ui.hiddenOpen;
    renderSidebar();
  });
  $('btnStopTurn')?.addEventListener('click', () => {
    const cur = getSelected();
    const stopBtn = $('btnStopTurn');
    if (!cur) return;
    if (stopBtn) stopBtn.disabled = true;
    api('/api/chat/stop', { threadId: cur.item.id })
      .then(() => showToast('Stopped'))
      .catch((err) => showToast(err.message))
      .finally(() => {
        if (stopBtn) stopBtn.disabled = false;
      });
  });
  $('btnMobileBack').addEventListener('click', () => {
    ui.mobileView = 'list';
    syncShell();
  });
  $('btnToggleSidebar')?.addEventListener('click', () => {
    ui.sidebarCollapsed = !ui.sidebarCollapsed;
    savePref('sidebarCollapsed', ui.sidebarCollapsed);
    syncShell();
  });
  $('btnToggleDrawer').addEventListener('click', () => {
    ui.drawerOpen = !ui.drawerOpen;
    renderAll();
  });
  $('btnCloseDrawer').addEventListener('click', () => {
    ui.drawerOpen = false;
    syncShell();
  });
  $('drawerScrim').addEventListener('click', () => {
    ui.drawerOpen = false;
    syncShell();
  });
  $('chatFindInput')?.addEventListener('input', () => runFindInChat(0));
  $('chatFindInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runFindInChat(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeFindInChat();
    }
  });
  $('btnFindPrev')?.addEventListener('click', () => runFindInChat(-1));
  $('btnFindNext')?.addEventListener('click', () => runFindInChat(1));
  $('btnFindClose')?.addEventListener('click', closeFindInChat);
  $('btnJumpLatest').addEventListener('click', () => {
    scrollTranscriptToBottom();
  });
  $('transcriptScroll').addEventListener(
    'scroll',
    () => {
      const s = $('transcriptScroll');
      const distFromBottom = s.scrollHeight - s.scrollTop - s.clientHeight;
      const scrolledUp = typeof ui.lastTranscriptScrollTop === 'number' && s.scrollTop < ui.lastTranscriptScrollTop - 2;
      ui.lastTranscriptScrollTop = s.scrollTop;
      if (s.clientHeight > 0 && !ui.programmaticScroll) {
        if (distFromBottom < 90) {
          ui.transcriptStickToBottom = true;
        } else if (scrolledUp) {
          ui.transcriptStickToBottom = false;
        }
      }
      $('btnJumpLatest').hidden = ui.transcriptStickToBottom || distFromBottom < 120;
    },
    { passive: true }
  );
  if (typeof window.ResizeObserver === 'function') {
    const keepBottomOnResize = () => {
      if (ui.transcriptStickToBottom && !ui.findQuery) {
        const s = $('transcriptScroll');
        if (s && s.clientHeight > 0) {
          ui.programmaticScroll = true;
          s.scrollTop = s.scrollHeight;
          ui.lastTranscriptScrollTop = s.scrollTop;
          if ($('btnJumpLatest')) $('btnJumpLatest').hidden = true;
          queueMicrotask(() => {
            ui.programmaticScroll = false;
          });
        }
      }
    };
    const transcriptRo = new window.ResizeObserver(keepBottomOnResize);
    if ($('transcriptInner')) transcriptRo.observe($('transcriptInner'));
    if ($('transcriptScroll')) transcriptRo.observe($('transcriptScroll'));
  }
  $('transcriptInner')?.addEventListener(
    'load',
    () => {
      if (ui.transcriptStickToBottom && !ui.findQuery) scrollTranscriptToBottom();
    },
    true
  );
  document.fonts?.ready?.then(() => {
    if (ui.transcriptStickToBottom && !ui.findQuery) scrollTranscriptToBottom();
  });

  // Dismiss manual context menu on primary outside pointerdown or sidebar scroll (never on right-click pointerup)
  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (
      e.target.closest('#contextMenu') ||
      e.target.closest('[data-quick-more]') ||
      e.target.closest('[data-sec-menu]')
    )
      return;
    hidePopoverEl($('contextMenu'));
  });
  $('rosterScroll')?.addEventListener('scroll', () => hidePopoverEl($('contextMenu')), { passive: true });

  // Right-click across entire left sidebar (Pinned Bots, Bot rows, Sections, or empty panel for New/Edit/Delete section)
  $('gbSidebar').addEventListener('contextmenu', (e) => {
    if (e.target.closest('input, textarea')) return;
    e.preventDefault();
    const row = e.target.closest('.gb-row[data-thread-id], .gb-pin-tile[data-thread-id]');
    if (row) {
      openCtxMenu(e.clientX, e.clientY, row.dataset.threadId, row.dataset.threadType);
      return;
    }
    const sec = e.target.closest('[data-section-id]');
    if (sec) {
      openSectionCtxMenu(e.clientX, e.clientY, sec.dataset.sectionId);
      return;
    }
    openSidebarCtxMenu(e.clientX, e.clientY);
  });
  // Drag-and-drop reordering (within Pinned, within sections, and across sections)
  let draggingThread = null;
  const clearDropMarkers = () => {
    $('rosterList')
      ?.querySelectorAll('.drag-over, .drop-before, .drop-after, .is-dragging')
      .forEach((el) => {
        el.classList.remove('drag-over', 'drop-before', 'drop-after', 'is-dragging');
      });
  };

  $('rosterList').addEventListener('dragstart', (e) => {
    const el = e.target.closest('.gb-row[data-thread-id], .gb-pin-tile[data-thread-id]');
    if (!el || !['bot', 'group'].includes(el.dataset.threadType)) return;
    draggingThread = {
      id: el.dataset.threadId,
      type: el.dataset.threadType,
      scope: el.dataset.reorderScope || '__none__'
    };
    el.classList.add('is-dragging');
    e.dataTransfer?.setData('text/plain', JSON.stringify(draggingThread));
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
  });

  $('rosterList').addEventListener('dragend', () => {
    draggingThread = null;
    clearDropMarkers();
  });

  $('rosterList').addEventListener('dragover', (e) => {
    const row = e.target.closest('.gb-row[data-thread-id], .gb-pin-tile[data-thread-id]');
    const zone = e.target.closest('[data-drop-section], [data-drop-pinned]');
    if (!row && !zone) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';

    $('rosterList')
      .querySelectorAll('.drag-over, .drop-before, .drop-after')
      .forEach((el) => {
        el.classList.remove('drag-over', 'drop-before', 'drop-after');
      });

    if (row && ['bot', 'group'].includes(row.dataset.threadType) && row.dataset.threadId !== draggingThread?.id) {
      const rect = row.getBoundingClientRect();
      const isTile = row.classList.contains('gb-pin-tile');
      const before = isTile ? e.clientX < rect.left + rect.width / 2 : e.clientY < rect.top + rect.height / 2;
      row.classList.add(before ? 'drop-before' : 'drop-after');
    } else if (zone) {
      zone.classList.add('drag-over');
    }
  });

  $('rosterList').addEventListener('dragleave', (e) => {
    const zone = e.target.closest('[data-drop-section], [data-drop-pinned]');
    if (zone && !zone.contains(e.relatedTarget)) zone.classList.remove('drag-over');
  });

  $('rosterList').addEventListener('drop', (e) => {
    const row = e.target.closest('.gb-row[data-thread-id], .gb-pin-tile[data-thread-id]');
    const pinZone = e.target.closest('[data-drop-pinned]');
    const secZone = e.target.closest('[data-drop-section]');
    if (!row && !pinZone && !secZone) return;
    e.preventDefault();

    let data = draggingThread;
    if (!data) {
      try {
        data = JSON.parse(e.dataTransfer?.getData('text/plain') || '{}');
      } catch {
        data = null;
      }
    }
    const isBefore = row?.classList.contains('drop-before');
    clearDropMarkers();
    draggingThread = null;
    if (!data?.id || !['bot', 'group'].includes(data.type)) return;

    // Dropped onto a specific Bot/Group row or pinned tile -> insert right before or after it
    if (row && ['bot', 'group'].includes(row.dataset.threadType) && row.dataset.threadId !== data.id) {
      const targetScope = row.dataset.reorderScope || '__none__';
      const isPinnedTarget = targetScope === 'pinned';
      const container = isPinnedTarget ? row.closest('[data-drop-pinned]') : row.closest('[data-drop-section]');
      const siblingEls = [...(container?.querySelectorAll(`[data-reorder-scope="${CSS.escape(targetScope)}"]`) || [])];
      const ordered = siblingEls.map((el) => el.dataset.threadId).filter((id) => id && id !== data.id);
      const targetIdx = ordered.indexOf(row.dataset.threadId);
      const insertAt = targetIdx < 0 ? ordered.length : isBefore ? targetIdx : targetIdx + 1;
      ordered.splice(insertAt, 0, data.id);

      const payload = { draggedId: data.id, orderedIds: ordered };
      if (isPinnedTarget) {
        payload.pinned = true;
      } else {
        payload.pinned = false;
        payload.sectionId = targetScope === '__none__' || targetScope === '__groups__' ? null : targetScope;
      }
      api('/api/threads/reorder', payload).catch((err) => showToast(err.message));
      return;
    }

    // Dropped onto the Pinned grid container -> pin and append
    if (pinZone) {
      const existing = [...pinZone.querySelectorAll('.gb-pin-tile[data-thread-id]')]
        .map((el) => el.dataset.threadId)
        .filter((id) => id && id !== data.id);
      existing.push(data.id);
      api('/api/threads/reorder', { draggedId: data.id, pinned: true, orderedIds: existing })
        .then(() => showToast('Pinned to top'))
        .catch((err) => showToast(err.message));
      return;
    }

    // Dropped onto a section header/empty area -> move to that section and append at the end
    if (secZone) {
      const targetSecId = secZone.dataset.dropSection === '__none__' ? null : secZone.dataset.dropSection;
      const scopeKey = targetSecId || '__none__';
      const existing = [...secZone.querySelectorAll(`[data-reorder-scope="${CSS.escape(scopeKey)}"]`)]
        .map((el) => el.dataset.threadId)
        .filter((id) => id && id !== data.id);
      existing.push(data.id);
      api('/api/threads/reorder', { draggedId: data.id, pinned: false, sectionId: targetSecId, orderedIds: existing })
        .then(() => {
          const sec = targetSecId ? getSection(targetSecId) : null;
          showToast(sec ? `Moved to ${sec.name}` : 'Moved to Bots');
        })
        .catch((err) => showToast(err.message));
    }
  });

  // Inline rename
  const commitRename = (inp) => {
    if (!inp?.dataset.renameId) return;
    const id = inp.dataset.renameId;
    const type = inp.dataset.renameType;
    const val = inp.value.trim();
    ui.renamingId = null;
    if (val)
      api(type === 'group' ? '/api/groups/upsert' : '/api/bots/upsert', { id, name: val }).catch((err) =>
        showToast(err.message)
      );
    else renderSidebar();
  };
  $('rosterList').addEventListener('keydown', (e) => {
    const inp = e.target.closest('.gb-rename-input');
    if (inp) {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitRename(inp);
      }
      if (e.key === 'Escape') {
        ui.renamingId = null;
        renderSidebar(true);
      }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const rowBtns = [...$('rosterList').querySelectorAll('[data-select-thread]')];
      const curIdx = rowBtns.indexOf(document.activeElement);
      if (curIdx >= 0 && rowBtns.length > 1) {
        e.preventDefault();
        const nextIdx = (curIdx + (e.key === 'ArrowDown' ? 1 : -1) + rowBtns.length) % rowBtns.length;
        rowBtns[nextIdx]?.focus();
      }
    }
  });
  $('rosterList').addEventListener('focusout', (e) => {
    const inp = e.target.closest('.gb-rename-input');
    if (inp) commitRename(inp);
  });

  // Form submissions
  document.addEventListener('submit', async (e) => {
    const f = e.target;
    if (f.id === 'formBot') {
      e.preventDefault();
      const name = $('botDlgName').value.trim();
      if (!name) return;
      const payload = {
        name,
        label: $('botDlgLabel').value.trim(),
        mascot: ui.botDlg.mascot,
        color: ui.botDlg.color,
        instructions: $('botDlgInstructions')?.value.trim() ?? ''
      };
      if (ui.botDlg.id) {
        payload.id = ui.botDlg.id;
      } else if (ui.botDlg.sectionId) {
        payload.sectionId = ui.botDlg.sectionId;
      }
      try {
        const res = await api('/api/bots/upsert', payload);
        closeDlg('dlgBot');
        if (!ui.botDlg.id) selectThread(res.bot.id);
        showToast(ui.botDlg.id ? `Updated ${res.bot.name}` : `Created ${res.bot.name}`);
      } catch (err) {
        showToast(err.message);
      }
    } else if (f.id === 'formAddBotMem') {
      e.preventDefault();
      const cur = getSelected();
      const owner = cur?.bot || (cur?.type === 'bot' ? cur.item : null);
      const val = $('newBotMemInput')?.value.trim();
      if (owner && val) {
        api('/api/memories/upsert', { botId: owner.id, content: val, category: 'preference' })
          .then(() => {
            if ($('newBotMemInput')) $('newBotMemInput').value = '';
            showToast('Saved to memory');
          })
          .catch((err) => showToast(err.message));
      }
    } else if (f.id === 'formAddSecMem') {
      e.preventDefault();
      const secId = f.dataset.secId;
      const val = $('newSecMemInput')?.value.trim();
      if (secId && val) {
        api('/api/section-memory/upsert', { sectionId: secId, content: val, category: 'convention' })
          .then(() => {
            if ($('newSecMemInput')) $('newSecMemInput').value = '';
            showToast('Section note saved');
          })
          .catch((err) => showToast(err.message));
      }
    } else if (f.id === 'formEveryBotRules') {
      e.preventDefault();
      api('/api/settings/update', { everyBotRules: $('txtEveryBotRules')?.value ?? '' })
        .then(() => showToast('Guidelines saved'))
        .catch((err) => showToast(err.message));
    } else if (f.id === 'formAddSharedMem') {
      e.preventDefault();
      const val = $('newSharedMemInput')?.value.trim();
      if (val) {
        api('/api/shared-memory/upsert', { key: val.slice(0, 32), content: val, category: 'preference' })
          .then(() => {
            if ($('newSharedMemInput')) $('newSharedMemInput').value = '';
            showToast('Shared note saved');
          })
          .catch((err) => showToast(err.message));
      }
    } else if (f.id === 'formSection') {
      e.preventDefault();
      const name = $('sectionNameInput').value.trim();
      if (!name) return;
      const payload = {
        ...(ui.sectionDlg.id ? { id: ui.sectionDlg.id } : {}),
        name,
        instructions: $('sectionInstructionsInput')?.value.trim() ?? '',
        leadBotId: $('sectionLeadSelect')?.value || null
      };
      try {
        const res = await api('/api/sections/upsert', payload);
        const cb = ui.sectionDlg.onSaved;
        closeDlg('dlgSection');
        showToast(ui.sectionDlg.id ? `Updated ${res.section.name}` : `Created section ${res.section.name}`);
        if (cb) await cb(res.section);
      } catch (err) {
        showToast(err.message);
      }
    } else if (f.id === 'formSubthread') {
      e.preventDefault();
      const title = $('subthreadTitleInput')?.value.trim();
      if (!title || !ui.subthreadDlg) return;
      try {
        if (ui.subthreadDlg.subthreadId) {
          await api('/api/subthreads/rename', { subthreadId: ui.subthreadDlg.subthreadId, title });
          closeDlg('dlgSubthread');
          showToast('Topic renamed');
        } else {
          const res = await api('/api/subthreads/create', { botId: ui.subthreadDlg.botId, title, kind: 'topic' });
          closeDlg('dlgSubthread');
          selectThread(res.subthread.id);
          showToast(`Started "${res.subthread.title}"`);
        }
      } catch (err) {
        showToast(err.message);
      }
    } else if (f.id === 'formGroupBulletin') {
      e.preventDefault();
      const cur = getSelected();
      if (cur?.type === 'group') {
        api('/api/groups/upsert', { id: cur.item.id, instructions: $('drawerGroupBulletin')?.value ?? '' })
          .then(() => showToast('Group notes saved'))
          .catch((err) => showToast(err.message));
      }
    } else if (f.dataset?.qForm) {
      e.preventDefault();
      const inp = f.querySelector('input');
      const val = inp?.value.trim();
      if (val) {
        if (inp) {
          inp.disabled = true;
          inp.blur();
        }
        api('/api/questions/answer', { questionId: f.dataset.qForm, answer: val })
          .then(() => {
            showToast('Reply sent');
            renderTranscript(true);
          })
          .catch((err) => {
            if (inp) inp.disabled = false;
            showToast(err.message);
          });
      }
    } else if (f.id === 'formNewGroup') {
      e.preventDefault();
      try {
        const res = await api('/api/groups/upsert', { name: $('ngName').value.trim(), memberIds: [...ui.ngSelected] });
        closeDlg('dlgNewGroup');
        selectThread(res.group.id);
      } catch (err) {
        showToast(err.message);
      }
    } else if (f.id === 'composerForm') {
      e.preventDefault();
      sendText($('composerInput').value);
    } else if (f.id === 'formRoutineBuilder') {
      e.preventDefault();
      const ed = ui.routineEditor || {};
      const preset = ed.preset || 'weekdays';
      const payload = {
        ...(ed.id ? { id: ed.id } : {}),
        botId: $('rtBotSelect')?.value || ed.botId,
        name: $('rtNameInput')?.value.trim() || 'Scheduled check-in',
        prompt: $('rtPromptInput')?.value.trim() || '',
        accessMode: ed.accessMode || 'standard',
        quietWhenIdle: Boolean($('rtQuietChk')?.checked),
        doneWhen: $('rtDoneWhenInput')?.value.trim() || '',
        enabled: ed.id ? ed.enabled : true
      };
      if (preset === 'weekdays') {
        payload.triggerType = 'cron';
        payload.cronExpression = '0 9 * * 1-5';
      } else if (preset === 'daily') {
        payload.triggerType = 'cron';
        payload.cronExpression = '0 9 * * *';
      } else if (preset === 'cron') {
        payload.triggerType = 'cron';
        payload.cronExpression = $('rtCronInput')?.value.trim() || '0 9 * * 1-5';
      } else if (preset === 'interval') {
        payload.triggerType = 'interval';
        payload.intervalMinutes = Number($('rtIntervalSelect')?.value || ed.intervalMinutes || 60);
      } else if (preset === 'once') {
        payload.triggerType = 'once';
        payload.delayMinutes = Number($('rtDelaySelect')?.value || ed.delayMinutes || 30);
      } else if (preset === 'webhook') {
        payload.triggerType = 'webhook';
      }
      try {
        const res = await api('/api/routines/upsert', payload);
        ui.routineEditor = null;
        ui.activeRoutineId = res.routine.id;
        renderRoutineDlg();
        showToast(ed.id ? `Updated "${res.routine.name}"` : `Scheduled "${res.routine.name}"`);
      } catch (err) {
        showToast(err.message);
      }
    } else if (f.id === 'formAddRule') {
      e.preventDefault();
      const desc = $('newRuleDesc').value.trim();
      if (!desc) return;
      api('/api/rules/upsert', { description: desc, action: $('newRuleAction').value })
        .then(() => {
          $('newRuleDesc').value = '';
          showToast('Safety rule saved');
        })
        .catch((err) => showToast(err.message));
    } else if (f.id === 'formCompMountDir') {
      e.preventDefault();
      const cur = getSelected();
      const b = cur?.bot || (cur?.type === 'bot' ? cur.item : null);
      const val = $('compMountPathInput')?.value.trim();
      const accessRadio = f.querySelector('input[name="compMountAccess"]:checked');
      const access = accessRadio?.value === 'ro' ? 'ro' : 'rw';
      if (b && val) {
        const nextMounts = [...(b.computer?.mountedDirs || []), { path: val, access }];
        api('/api/computer/configure', { botId: b.id, mountedDirs: nextMounts })
          .then(() => {
            if ($('compMountPathInput')) $('compMountPathInput').value = '';
            ui.compMountOpen = false;
            ui.compMountBotId = null;
            renderDrawer(true);
            showToast('Mounted folder');
          })
          .catch((err) => showToast(err.message));
      }
    } else if (f.id === 'formCompHostPath') {
      e.preventDefault();
      const cur = getSelected();
      const b = cur?.bot || (cur?.type === 'bot' ? cur.item : null);
      const val = $('compHostPathInput')?.value.trim();
      if (b && val) {
        const nextPaths = Array.from(new Set([...(b.computer?.allowedPaths || []), val]));
        api('/api/computer/configure', { botId: b.id, allowedPaths: nextPaths })
          .then(() => {
            if ($('compHostPathInput')) $('compHostPathInput').value = '';
            showToast('Approved folder added');
          })
          .catch((err) => showToast(err.message));
      }
    } else if (f.id === 'formCompContainer') {
      e.preventDefault();
      const cur = getSelected();
      const b = cur?.bot || (cur?.type === 'bot' ? cur.item : null);
      const target = $('compContainerInput')?.value.trim() ?? '';
      if (b) {
        api('/api/computer/configure', { botId: b.id, containerTarget: target || null })
          .then(() => showToast(target ? `Saved container target "${target}"` : 'Cleared container target'))
          .catch((err) => showToast(err.message));
      }
    } else if (f.id === 'formCompWinUrl' && ui.compWinBotId) {
      e.preventDefault();
      const rawUrl = $('compWinUrlInput')?.value.trim();
      if (!rawUrl) return;
      if (getBot(ui.compWinBotId)?.status !== 'working') ui.compWinManual = true;
      api('/api/computer/browser', { botId: ui.compWinBotId, action: 'open', url: rawUrl })
        .then((res) => {
          ui.compWinStatus = {
            ...(ui.compWinStatus || {}),
            botId: ui.compWinBotId,
            running: true,
            url: res.url,
            title: res.title
          };
          preloadComputerLiveFrame(ui.compWinBotId, { fresh: false });
          renderComputerWindow();
        })
        .catch((err) => showToast(err.message));
    } else if (f.id === 'formCompWinType' && ui.compWinBotId) {
      e.preventDefault();
      const txt = $('compWinTypeInput')?.value || '';
      if (!txt) return;
      if ($('compWinTypeInput')) $('compWinTypeInput').value = '';
      api('/api/computer/browser', {
        botId: ui.compWinBotId,
        action: 'human_input',
        kind: 'text',
        text: txt,
        submit: true,
        persistFrame: true
      })
        .then(() => preloadComputerLiveFrame(ui.compWinBotId, { fresh: false }))
        .catch((err) => showToast(err.message));
    }
  });

  // Change handlers
  document.addEventListener('change', (e) => {
    const t = e.target;
    const activeBot = () => {
      const c = getSelected();
      return c?.bot || (c?.type === 'bot' ? c.item : null);
    };
    if (t.dataset?.ngBot) {
      if (t.checked) ui.ngSelected.add(t.dataset.ngBot);
      else ui.ngSelected.delete(t.dataset.ngBot);
      renderNgMembers();
    } else if (t.id === 'selAppearance') {
      api('/api/settings/update', { appearance: t.value });
    } else if (t.id === 'chkSendWithMeta') {
      ui.sendWithMeta = Boolean(t.checked);
      savePref('sendWithMeta', ui.sendWithMeta);
      showToast(ui.sendWithMeta ? 'Send with ⌘↵ enabled' : 'Send with Enter enabled');
    } else if (t.id === 'chkAdvancedMode') {
      const mode = t.checked ? 'advanced' : 'simple';
      api('/api/settings/update', { interfaceMode: mode }).then(() =>
        showToast(t.checked ? 'Advanced mode on' : 'Simple mode on')
      );
    } else if (t.id === 'chkAutoReview') {
      api('/api/settings/update', { autoReview: t.checked });
    } else if (t.id === 'selTimezone') {
      api('/api/settings/update', { timezone: t.value }).then(() => showToast('Time zone updated'));
    } else if (t.id === 'chkDrawerPinBot') {
      const b = activeBot();
      if (b)
        api('/api/bots/upsert', { id: b.id, pinned: t.checked }).then(() =>
          showToast(t.checked ? 'Pinned to top' : 'Unpinned')
        );
    } else if (t.id === 'chkDrawerBotNotif') {
      const b = activeBot();
      if (b) api('/api/bots/upsert', { id: b.id, notifications: t.checked });
    } else if (t.id === 'chkDrawerPinGroup') {
      const cur = getSelected();
      if (cur?.type === 'group')
        api('/api/groups/upsert', { id: cur.item.id, pinned: t.checked }).then(() =>
          showToast(t.checked ? 'Pinned to top' : 'Unpinned')
        );
    } else if (t.id === 'drawerBotName') {
      const b = activeBot();
      if (b && t.value.trim()) api('/api/bots/upsert', { id: b.id, name: t.value.trim() });
    } else if (t.id === 'drawerBotSection') {
      const b = activeBot();
      if (b) api('/api/bots/upsert', { id: b.id, sectionId: t.value || null }).then(() => showToast('Section updated'));
    } else if (t.id === 'drawerCompMode' || t.name === 'compMode') {
      const b = activeBot();
      if (b && t.value) {
        api('/api/computer/configure', { botId: b.id, mode: t.value })
          .then((res) => {
            ensureComputerFilesLoaded(b, true);
            showToast(`Computer: ${friendlyComputerMode(res.computer?.mode)}`);
          })
          .catch((err) => showToast(err.message));
      }
    } else if (t.id === 'compFileInput' && t.files?.[0]) {
      const b = activeBot();
      const file = t.files[0];
      const scope = ui.compScope === 'shared' ? 'shared' : 'bot';
      const rel = ui.compSubpath ? `${ui.compSubpath}/${file.name}` : file.name;
      if (b) {
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = String(reader.result || '');
          const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
          api('/api/computer/write', { botId: b.id, scope, path: rel, content: base64, encoding: 'base64' })
            .then(() => {
              t.value = '';
              ensureComputerFilesLoaded(b, true);
              showToast(`Uploaded ${file.name}`);
            })
            .catch((err) => showToast(err.message));
        };
        reader.readAsDataURL(file);
      }
    } else if (t.dataset?.toggleBotSkill) {
      const b = activeBot();
      if (b) {
        const slug = t.dataset.toggleBotSkill;
        const nextSkills = t.checked
          ? Array.from(new Set([...(b.skills || []), slug]))
          : (b.skills || []).filter((s) => s !== slug);
        api('/api/bots/upsert', { id: b.id, skills: nextSkills }).then(() =>
          showToast(t.checked ? 'Skill enabled' : 'Skill disabled')
        );
      }
    } else if (t.id === 'drawerGroupName') {
      const cur = getSelected();
      if (cur?.type === 'group' && t.value.trim()) api('/api/groups/upsert', { id: cur.item.id, name: t.value.trim() });
    } else if (t.id === 'drawerGroupSection') {
      const cur = getSelected();
      if (cur?.type === 'group')
        api('/api/groups/upsert', { id: cur.item.id, sectionId: t.value || null }).then(() =>
          showToast('Section updated')
        );
    } else if (t.id === 'drawerGroupMode') {
      const cur = getSelected();
      if (cur?.type === 'group')
        api('/api/groups/upsert', { id: cur.item.id, responderMode: t.value }).then(() => showToast('Updated'));
    } else if (t.id === 'drawerGroupLead') {
      const cur = getSelected();
      if (cur?.type === 'group') api('/api/groups/upsert', { id: cur.item.id, leadBotId: t.value });
    } else if (t.id === 'pkgScopeSelect' && ui.pkgDlg) {
      ui.pkgDlg.scope = t.value;
      refreshPackageExport();
    } else if (t.id === 'pkgFileInput' && t.files?.[0] && ui.pkgDlg) {
      t.files[0]
        .text()
        .then((txt) => {
          ui.pkgDlg.importText = txt;
          if ($('pkgImportInput')) $('pkgImportInput').value = txt;
          return api('/api/packages/import', { markdown: txt, dryRun: true });
        })
        .then((res) => {
          ui.pkgDlg.preview = res;
          renderPackageDlg();
        })
        .catch((err) => showToast(err.message));
    }
  });

  $('dlgConfirmOk').addEventListener('click', () => {
    const cb = confirmCb;
    confirmCb = null;
    closeDlg('dlgConfirm');
    if (cb) Promise.resolve(cb()).catch((err) => showToast(err.message));
  });

  // Composer keyboard handling
  const ta = $('composerInput');
  ta.addEventListener('input', () => {
    autosize();
    updateSendBtn();
    updateMentions();
    if (ui.selectedId) saveCurrentComposerDraft(ui.selectedId);
  });
  ta.addEventListener('keydown', (e) => {
    if (!$('mentionPicker').hidden && ui.mentionItems.length) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        ui.mentionIdx = (ui.mentionIdx + 1) % ui.mentionItems.length;
        $('mentionPicker')
          .querySelectorAll('.gb-picker-item')
          .forEach((el, i) => el.classList.toggle('selected', i === ui.mentionIdx));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        ui.mentionIdx = (ui.mentionIdx - 1 + ui.mentionItems.length) % ui.mentionItems.length;
        $('mentionPicker')
          .querySelectorAll('.gb-picker-item')
          .forEach((el, i) => el.classList.toggle('selected', i === ui.mentionIdx));
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertMention(ui.mentionIdx);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        $('mentionPicker').hidden = true;
        return;
      }
    }
    if (ui.sendWithMeta) {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (ta.value.trim()) sendText(ta.value);
      }
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (ta.value.trim()) sendText(ta.value);
    }
  });

  // Palette input
  $('paletteInput').addEventListener('input', (e) => buildPalette(e.target.value));
  $('paletteInput').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && ui.paletteItems.length) {
      e.preventDefault();
      ui.paletteIdx = (ui.paletteIdx + 1) % ui.paletteItems.length;
      paintPalette();
    } else if (e.key === 'ArrowUp' && ui.paletteItems.length) {
      e.preventDefault();
      ui.paletteIdx = (ui.paletteIdx - 1 + ui.paletteItems.length) % ui.paletteItems.length;
      paintPalette();
    } else if (e.key === 'Enter' && ui.paletteItems[ui.paletteIdx]) {
      e.preventDefault();
      const fn = ui.paletteItems[ui.paletteIdx].fn;
      closeDlg('dlgPalette');
      fn();
    }
  });

  // Live in-place search/filter inside Full-Pane File Preview (Code find & CSV filter)
  $('dlgFilePreview')?.addEventListener('input', (e) => {
    const id = e.target?.id;
    if (id === 'previewCodeFind' && typeof updatePreviewCodeSearchInPlace === 'function') {
      updatePreviewCodeSearchInPlace(e.target.value);
    } else if (id === 'previewCsvFilter' && typeof updatePreviewCsvFilterInPlace === 'function') {
      updatePreviewCsvFilterInPlace(e.target.value);
    }
  });

  // Global keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    const meta = e.metaKey || e.ctrlKey;
    const k = e.key.toLowerCase();
    if (e.key === 'Escape') {
      if (ui.findOpen) closeFindInChat();
      closePopovers();
      return;
    }
    if (!meta) return;
    if (k === 'k') {
      e.preventDefault();
      openPalette();
    } else if (k === 'f' && !e.shiftKey) {
      const dlgPreview = $('dlgFilePreview');
      if (dlgPreview?.open) {
        const findInput = $('previewCodeFind') || $('previewCsvFilter');
        if (findInput) {
          e.preventDefault();
          findInput.focus();
          findInput.select?.();
          return;
        }
      }
      if (getBots().length || getGroups().length) {
        e.preventDefault();
        openFindInChat();
      }
    } else if (k === 'b' && !e.shiftKey && (getBots().length || getGroups().length)) {
      e.preventDefault();
      ui.sidebarCollapsed = !ui.sidebarCollapsed;
      savePref('sidebarCollapsed', ui.sidebarCollapsed);
      syncShell();
    } else if (k === 't' && !e.shiftKey) {
      const cur = getSelected();
      const owner = cur?.bot || (cur?.type === 'bot' ? cur.item : null);
      if (owner) {
        e.preventDefault();
        openSubthreadDlg({ botId: owner.id });
      }
    } else if (k === 'r' && !e.shiftKey) {
      e.preventDefault();
      openRoutinesHubDlg();
    } else if (k === 'n' && e.shiftKey) {
      e.preventDefault();
      openNewGroupDlg();
    } else if (k === 'n') {
      e.preventDefault();
      openCreateBotDlg();
    } else if (k === ',') {
      e.preventDefault();
      openSettingsDlg();
    } else if (k === 'i' && e.shiftKey) {
      e.preventDefault();
      ui.drawerOpen = !ui.drawerOpen;
      renderAll();
    } else if (k === '/') {
      e.preventDefault();
      openShortcutsDlg();
    } else if ((k === '[' || k === ']') && ui.sidebarOrder.length > 1) {
      e.preventDefault();
      const idx = Math.max(0, ui.sidebarOrder.indexOf(ui.selectedId));
      const next = ui.sidebarOrder[(idx + (k === ']' ? 1 : -1) + ui.sidebarOrder.length) % ui.sidebarOrder.length];
      if (next) selectThread(next);
    }
  });

  // Auto-resize inline <agent-embed> iframes and open linked mockups/files from embedded HTML (verify source window)
  window.addEventListener('message', (ev) => {
    const msgType = ev.data?.type;
    if (msgType === 'gb-embed-resize' && ev.data.embedId) {
      const h = Math.max(60, Math.min(520, Number(ev.data.height) || 220));
      const frame = document.querySelector(
        `iframe.gb-agent-embed[data-embed-id="${CSS.escape(String(ev.data.embedId))}"]`
      );
      if (frame && ev.source === frame.contentWindow) {
        frame.style.height = `${h}px`;
        if (ui.transcriptStickToBottom && !ui.findQuery) scrollTranscriptToBottom();
      }
      return;
    }
    if (msgType === 'gb-embed-open' && ev.data.path) {
      const frames = Array.from(
        document.querySelectorAll('iframe.gb-agent-embed, iframe.gb-preview-iframe, iframe.gb-comp-preview-frame')
      );
      const matched = frames.some((f) => ev.source === f.contentWindow);
      if (!matched) return;
      const targetPath = String(ev.data.path || '').trim();
      const targetHash = String(ev.data.hash || '');
      if (!targetPath) return;
      if (ev.data.newTab && typeof buildStandaloneArtifactUrl === 'function') {
        window.open(buildStandaloneArtifactUrl(targetPath, targetHash), '_blank', 'noopener,noreferrer');
      } else if (typeof openFilePreview === 'function') {
        openFilePreview(targetPath, { hash: targetHash });
      }
    }
  });

  mediaDark?.addEventListener?.('change', applyTheme);
  window.addEventListener('resize', syncShell);

  // Keep mobile viewport height synced with the visual viewport (URL bar + virtual keyboard)
  if (window.visualViewport) {
    const root = document.documentElement;
    const syncVisualViewport = () => {
      const h = Math.round(window.visualViewport.height);
      if (h > 0) root.style.setProperty('--gb-vvh', `${h}px`);
      if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0);
    };
    syncVisualViewport();
    window.visualViewport.addEventListener('resize', syncVisualViewport);
    window.visualViewport.addEventListener('scroll', syncVisualViewport);
  }

  // Interactive wheel & keyboard passthrough when #dlgComputer stage is focused/hovered
  let wheelTimer = null;
  $('dlgComputer')?.addEventListener('close', () => {
    stopComputerWindowStream();
    const closedBotId = ui.compWinBotId;
    ui.compWinManual = false;
    ui.compWinWasWorking = false;
    ui.compWinHasFrame = false;
    ui.compWinLastFrameSrc = '';
    ui.compWinStatus = null;
    ui.compWinExpanded = false;
    ui.compWinView = null;
    $('dlgComputer')?.classList.remove('is-expanded');
    if (closedBotId) {
      const b = getBot(closedBotId);
      const hasPendingTko = (snapshot?.takeovers || []).some(
        (tk) => tk.botId === closedBotId && tk.status === 'pending'
      );
      if (b?.status !== 'working' && !hasPendingTko) {
        api('/api/computer/browser', { botId: closedBotId, action: 'cleanup' }).catch(() => {});
      }
    }
  });
  $('dlgComputer')?.addEventListener(
    'wheel',
    (ev) => {
      const img = ev.target.closest?.('#compWinImg');
      if (!img || !ui.compWinBotId) return;
      ev.preventDefault();
      if (wheelTimer) return;
      const rect = img.getBoundingClientRect();
      const x = Math.round(((ev.clientX - rect.left) / Math.max(1, rect.width)) * 1280);
      const y = Math.round(((ev.clientY - rect.top) / Math.max(1, rect.height)) * 800);
      wheelTimer = setTimeout(() => {
        wheelTimer = null;
      }, 140);
      api('/api/computer/browser', {
        botId: ui.compWinBotId,
        action: 'human_input',
        kind: 'wheel',
        x,
        y,
        deltaX: ev.deltaX,
        deltaY: ev.deltaY
      })
        .then(() => preloadComputerLiveFrame(ui.compWinBotId, { fresh: false }))
        .catch(() => {});
    },
    { passive: false }
  );

  $('dlgComputer')?.addEventListener('keydown', (ev) => {
    if (document.activeElement?.id !== 'compWinStage' || !ui.compWinBotId) return;
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.key === 'Escape') return;
    const special = new Set([
      'Enter',
      'Backspace',
      'Tab',
      'ArrowDown',
      'ArrowUp',
      'ArrowLeft',
      'ArrowRight',
      'PageDown',
      'PageUp'
    ]);
    if (special.has(ev.key) || ev.key.length === 1) {
      ev.preventDefault();
      api('/api/computer/browser', {
        botId: ui.compWinBotId,
        action: 'human_input',
        kind: special.has(ev.key) ? 'key' : 'text',
        key: ev.key,
        text: ev.key
      })
        .then(() => preloadComputerLiveFrame(ui.compWinBotId, { fresh: false }))
        .catch(() => {});
    }
  });
}

// ---------------------------------------------------------------------------
// Bootstrap & Live SSE Push
// ---------------------------------------------------------------------------

function maybeOpenStandaloneComputer() {
  if (window.location.pathname !== '/computer') return;
  const params = new URLSearchParams(window.location.search);
  const targetBotId = params.get('botId') || getSelected()?.bot?.id || getBots()[0]?.id;
  if (targetBotId) {
    document.body.classList.add('is-standalone-computer');
    openComputerWindow(targetBotId);
  }
}

function scheduleLiveReconnect() {
  if (liveReconnectTimer || document.hidden) return;
  const delay = liveReconnectDelayMs;
  liveReconnectDelayMs = Math.min(12_000, Math.round(liveReconnectDelayMs * 1.8));
  liveReconnectTimer = setTimeout(() => {
    liveReconnectTimer = null;
    connectLiveEvents(true);
  }, delay);
}

function connectLiveEvents(forceReconnect = false) {
  if (typeof window.EventSource !== 'function') return;
  if (!forceReconnect && liveEventSource && liveEventSource.readyState === 1) return;
  if (liveReconnectTimer) {
    clearTimeout(liveReconnectTimer);
    liveReconnectTimer = null;
  }
  if (liveEventSource) {
    try {
      liveEventSource.close();
    } catch {
      /* ignore */
    }
    liveEventSource = null;
  }
  try {
    const es = new window.EventSource(withTokenUrl('/api/events'));
    liveEventSource = es;
    es.addEventListener('open', () => {
      liveReconnectDelayMs = 1500;
      ui.liveStatus = 'connected';
      renderRuntimeStatusIndicator();
      poll();
    });
    es.addEventListener('version', (ev) => {
      ui.liveStatus = 'connected';
      renderRuntimeStatusIndicator();
      try {
        const d = JSON.parse(ev.data || '{}');
        if (!snapshot || d.version !== snapshot.version || d.bootId !== snapshot.bootId) poll();
      } catch {
        poll();
      }
    });
    es.addEventListener('error', () => {
      if (liveEventSource !== es) return;
      ui.liveStatus = navigator.onLine === false ? 'offline' : 'reconnecting';
      renderRuntimeStatusIndicator();
      if (es.readyState === 2) {
        liveEventSource = null;
        scheduleLiveReconnect();
      }
    });
  } catch {
    ui.liveStatus = navigator.onLine === false ? 'offline' : 'reconnecting';
    renderRuntimeStatusIndicator();
    scheduleLiveReconnect();
  }
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    liveReconnectDelayMs = 1500;
    connectLiveEvents(false);
    poll({ force: true });
    if (ui.transcriptStickToBottom && !ui.findQuery) scrollTranscriptToBottom();
  }
});
window.addEventListener('focus', () => {
  connectLiveEvents(false);
  poll();
});
window.addEventListener('offline', () => {
  ui.liveStatus = 'offline';
  renderRuntimeStatusIndicator();
});
window.addEventListener('online', () => {
  liveReconnectDelayMs = 1500;
  ui.liveStatus = 'reconnecting';
  renderRuntimeStatusIndicator();
  connectLiveEvents(true);
  poll({ force: true });
});
document.addEventListener('selectionchange', () => {
  if (!ui.pendingTranscriptRender) return;
  const sel = window.getSelection ? window.getSelection() : null;
  if (!sel || sel.isCollapsed) {
    ui.pendingTranscriptRender = false;
    renderTranscript(false);
  }
});
$('transcriptInner')?.addEventListener('focusout', () => {
  if (!ui.pendingTranscriptRender) return;
  setTimeout(() => {
    if (ui.pendingTranscriptRender) renderTranscript(false);
  }, 0);
});

// ---------------- CUSTOM THEMED SELECT POPOVER ----------------
let activeSelectMenu = null;

function closeStyledSelectMenu({ restoreFocus = false } = {}) {
  if (!activeSelectMenu) return;
  const { el, select, cleanup } = activeSelectMenu;
  activeSelectMenu = null;
  cleanup();
  select.classList.remove('is-menu-open');
  try {
    if (el.matches?.(':popover-open')) el.hidePopover();
  } catch {
    // ignore
  }
  el.remove();
  if (restoreFocus && select.isConnected) select.focus();
}

function openDrawerModelMenu(trigger) {
  if (!trigger || trigger.disabled) return;
  if (activeSelectMenu?.select === trigger) {
    closeStyledSelectMenu({ restoreFocus: true });
    return;
  }
  closeStyledSelectMenu();

  const b = getActiveBot();
  const currentModel = !b?.model || b.model === 'auto' ? 'default' : b.model;
  const menu = document.createElement('div');
  menu.className = 'gb-popover gb-context-menu gb-model-popover';
  menu.dataset.modelPickerScope = 'drawer';
  menu.setAttribute('role', 'dialog');
  menu.setAttribute('aria-label', 'Choose model');
  menu.innerHTML = renderGroupedModelMenuHtml(currentModel);

  const host = trigger.closest('dialog') || document.body;
  const useNativePopover = typeof menu.showPopover === 'function';
  if (useNativePopover) {
    menu.setAttribute('popover', 'manual');
    host.appendChild(menu);
    try {
      menu.showPopover();
    } catch {
      menu.classList.add('is-open');
    }
  } else {
    host.appendChild(menu);
    menu.classList.add('is-open');
  }

  trigger.classList.add('is-menu-open');

  const rect = trigger.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  const gap = 4;
  const pad = 8;

  let left = rect.right - menuRect.width;
  left = Math.max(pad, Math.min(left, window.innerWidth - menuRect.width - pad));

  let top = rect.bottom + gap;
  if (top + menuRect.height > window.innerHeight - pad && rect.top - gap - menuRect.height >= pad) {
    top = rect.top - gap - menuRect.height;
  } else if (top + menuRect.height > window.innerHeight - pad) {
    top = Math.max(pad, window.innerHeight - menuRect.height - pad);
  }
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;

  const onDocPointerDown = (ev) => {
    if (menu.contains(ev.target) || trigger.contains(ev.target)) return;
    closeStyledSelectMenu();
  };
  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      closeStyledSelectMenu({ restoreFocus: true });
    }
  };
  const onResizeOrScroll = (ev) => {
    if (ev.type === 'scroll' && menu.contains(ev.target)) return;
    closeStyledSelectMenu();
  };

  document.addEventListener('pointerdown', onDocPointerDown, true);
  menu.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onResizeOrScroll);
  window.addEventListener('scroll', onResizeOrScroll, true);

  activeSelectMenu = {
    el: menu,
    select: trigger,
    cleanup() {
      document.removeEventListener('pointerdown', onDocPointerDown, true);
      menu.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    }
  };
}

function openStyledSelectMenu(select) {
  if (!select || select.disabled) return;
  if (activeSelectMenu?.select === select) {
    closeStyledSelectMenu({ restoreFocus: true });
    return;
  }
  closeStyledSelectMenu();

  const menu = document.createElement('div');
  menu.className = 'gb-popover gb-context-menu gb-select-popover';
  menu.setAttribute('role', 'listbox');

  const appendOption = (opt) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `gb-menu-item${opt.selected ? ' active' : ''}`;
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', opt.selected ? 'true' : 'false');
    btn.dataset.value = opt.value;
    if (opt.disabled) btn.disabled = true;
    btn.innerHTML = `<span class="gb-menu-label">${esc(opt.textContent || opt.label || '')}</span><span class="gb-select-check" aria-hidden="true">${iconSvg('check', 14)}</span>`;
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (btn.disabled) return;
      if (!select.isConnected) {
        closeStyledSelectMenu();
        return;
      }
      const changed = select.value !== opt.value;
      select.value = opt.value;
      closeStyledSelectMenu({ restoreFocus: true });
      if (changed) select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    menu.appendChild(btn);
  };

  for (const child of Array.from(select.children)) {
    if (child.tagName === 'OPTGROUP') {
      const heading = document.createElement('div');
      heading.className = 'gb-menu-heading';
      heading.textContent = child.label || '';
      menu.appendChild(heading);
      for (const opt of Array.from(child.children)) {
        if (opt.tagName === 'OPTION') appendOption(opt);
      }
    } else if (child.tagName === 'OPTION') {
      appendOption(child);
    }
  }

  const host = select.closest('dialog') || document.body;
  const useNativePopover = typeof menu.showPopover === 'function';
  if (useNativePopover) {
    menu.setAttribute('popover', 'manual');
    host.appendChild(menu);
    try {
      menu.showPopover();
    } catch {
      menu.classList.add('is-open');
    }
  } else {
    host.appendChild(menu);
    menu.classList.add('is-open');
  }

  select.classList.add('is-menu-open');

  // Position below (or above if near bottom edge) the trigger select
  const rect = select.getBoundingClientRect();
  const isNavSelect = select.classList.contains('gb-nav-select');
  const minW = isNavSelect ? Math.max(168, Math.round(rect.width)) : Math.max(180, Math.round(rect.width));
  menu.style.minWidth = `${minW}px`;
  const menuRect = menu.getBoundingClientRect();
  const gap = 4;
  const pad = 8;

  let left = isNavSelect ? rect.right - menuRect.width : rect.left;
  left = Math.max(pad, Math.min(left, window.innerWidth - menuRect.width - pad));

  let top = rect.bottom + gap;
  if (top + menuRect.height > window.innerHeight - pad && rect.top - gap - menuRect.height >= pad) {
    top = rect.top - gap - menuRect.height;
  } else if (top + menuRect.height > window.innerHeight - pad) {
    top = Math.max(pad, window.innerHeight - menuRect.height - pad);
  }
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;

  const focusable = () => Array.from(menu.querySelectorAll('.gb-menu-item:not(:disabled)'));
  const activeItem = menu.querySelector('.gb-menu-item.active:not(:disabled)') || focusable()[0];
  activeItem?.focus({ preventScroll: true });
  activeItem?.scrollIntoView({ block: 'nearest' });

  const onDocPointerDown = (ev) => {
    if (menu.contains(ev.target) || ev.target === select) return;
    closeStyledSelectMenu();
  };
  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      closeStyledSelectMenu({ restoreFocus: true });
      return;
    }
    if (ev.key === 'Tab') {
      closeStyledSelectMenu({ restoreFocus: true });
      return;
    }
    const items = focusable();
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      items[(idx + 1) % items.length].focus();
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      items[(idx - 1 + items.length) % items.length].focus();
    } else if (ev.key === 'Home') {
      ev.preventDefault();
      items[0].focus();
    } else if (ev.key === 'End') {
      ev.preventDefault();
      items[items.length - 1].focus();
    }
  };
  const onResizeOrScroll = (ev) => {
    if (ev.type === 'scroll' && menu.contains(ev.target)) return;
    closeStyledSelectMenu();
  };

  document.addEventListener('pointerdown', onDocPointerDown, true);
  menu.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onResizeOrScroll);
  window.addEventListener('scroll', onResizeOrScroll, true);

  activeSelectMenu = {
    el: menu,
    select,
    cleanup() {
      document.removeEventListener('pointerdown', onDocPointerDown, true);
      menu.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    }
  };
}

document.addEventListener('mousedown', (ev) => {
  if (ev.button !== 0) return;
  const sel = ev.target?.closest?.('select.gb-nav-select, select.gb-select');
  if (!sel || sel.disabled) return;
  ev.preventDefault();
  sel.focus();
  openStyledSelectMenu(sel);
});

document.addEventListener('keydown', (ev) => {
  const sel = ev.target?.closest?.('select.gb-nav-select, select.gb-select');
  if (!sel || sel.disabled) return;
  if (ev.key === ' ' || ev.key === 'Enter' || ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    ev.preventDefault();
    openStyledSelectMenu(sel);
  }
});

let liveSyncStarted = false;

function startLiveSync() {
  if (liveSyncStarted) return;
  liveSyncStarted = true;
  connectLiveEvents();
  setInterval(() => poll(), 2500);
  setInterval(() => syncMiniComputerViewports({ fresh: true }), 1800);
}

function extractAuthToken(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s) || s.startsWith('/?') || s.includes('token=')) {
    try {
      const u = s.startsWith('http') ? new URL(s) : new URL(s, window.location.origin);
      const tok = u.searchParams.get('token');
      if (tok) return tok.trim();
    } catch {
      const m = /[?&#]token=([^&#\s]+)/i.exec(s);
      if (m?.[1]) {
        try {
          return decodeURIComponent(m[1]).trim();
        } catch {
          return m[1].trim();
        }
      }
    }
  }
  return s;
}

function getEffectiveThemeName() {
  const cur = document.documentElement.dataset.theme;
  if (cur === 'light' || cur === 'dark') return cur;
  return mediaDark?.matches ? 'dark' : 'light';
}

function syncAuthThemeToggle() {
  const iconEl = $('authThemeIcon');
  const labelEl = $('authThemeLabel');
  const btn = $('btnAuthThemeToggle');
  if (!btn || !iconEl || !labelEl) return;
  const eff = getEffectiveThemeName();
  const nextLabel = eff === 'dark' ? 'Light' : 'Dark';
  iconEl.innerHTML = iconSvg(eff === 'dark' ? 'sun' : 'moon', 13);
  labelEl.textContent = nextLabel;
  btn.title = `Switch to ${nextLabel.toLowerCase()} theme`;
  btn.setAttribute('aria-label', `Switch to ${nextLabel.toLowerCase()} theme`);
}

function showAuthGate(errMsg = '') {
  const gate = $('gbAuthGate');
  const errEl = $('authGateError');
  const input = $('authTokenInput');
  const pasteBtn = $('btnAuthPaste');
  const vp = $('gbViewport');
  if (!gate) return;
  gate.hidden = false;
  if (vp) vp.inert = true;
  if (pasteBtn) pasteBtn.hidden = !navigator.clipboard?.readText;
  syncAuthThemeToggle();
  if (errEl) {
    errEl.textContent = String(errMsg || '');
    errEl.hidden = !errMsg;
  }
  if (input) {
    input.setAttribute('aria-invalid', errMsg ? 'true' : 'false');
    if (errMsg) input.setAttribute('aria-describedby', 'authGateError');
    else input.removeAttribute('aria-describedby');
  }
  setTimeout(() => {
    input?.focus();
    if (errMsg && input?.value) input.select();
  }, 0);
}

$('btnAuthThemeToggle')?.addEventListener('click', () => {
  const next = getEffectiveThemeName() === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.content = next;
  savePref('theme', next);
  syncAuthThemeToggle();
});

$('btnAuthToggleVis')?.addEventListener('click', () => {
  const input = $('authTokenInput');
  const btn = $('btnAuthToggleVis');
  if (!input || !btn) return;
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  btn.setAttribute('aria-pressed', String(show));
  btn.setAttribute('aria-label', show ? 'Hide access token' : 'Show access token');
  btn.title = show ? 'Hide access token' : 'Show access token';
  btn.innerHTML = iconSvg(show ? 'eyeOff' : 'eye', 14);
  input.focus();
});

$('btnAuthPaste')?.addEventListener('click', async () => {
  const input = $('authTokenInput');
  if (!input || !navigator.clipboard?.readText) return;
  try {
    const raw = await navigator.clipboard.readText();
    const extracted = extractAuthToken(raw);
    if (!extracted) {
      showToast('Clipboard is empty');
      input.focus();
      return;
    }
    input.value = extracted;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
  } catch {
    showToast('Clipboard access denied — paste with ⌘V');
    input.focus();
  }
});

$('authTokenInput')?.addEventListener('paste', (ev) => {
  const pasted = ev.clipboardData?.getData('text') || '';
  const extracted = extractAuthToken(pasted);
  if (extracted && extracted !== pasted.trim()) {
    ev.preventDefault();
    ev.target.value = extracted;
    ev.target.dispatchEvent(new Event('input', { bubbles: true }));
  }
});

$('authTokenInput')?.addEventListener('input', () => {
  const errEl = $('authGateError');
  const input = $('authTokenInput');
  if (errEl && !errEl.hidden) {
    errEl.textContent = '';
    errEl.hidden = true;
  }
  if (input) {
    input.setAttribute('aria-invalid', 'false');
    input.removeAttribute('aria-describedby');
  }
});

$('formAuthUnlock')?.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const input = $('authTokenInput');
  const btn = $('btnAuthUnlock');
  const btnLabel = $('authUnlockLabel');
  const visBtn = $('btnAuthToggleVis');
  const pasteBtn = $('btnAuthPaste');
  const errEl = $('authGateError');
  const token = extractAuthToken(input?.value || '');
  if (!token) {
    showAuthGate('Access token is required.');
    return;
  }
  if (input && input.value !== token) input.value = token;
  if (errEl) {
    errEl.textContent = '';
    errEl.hidden = true;
  }
  if (input) {
    input.setAttribute('aria-invalid', 'false');
    input.readOnly = true;
  }
  if (visBtn) visBtn.disabled = true;
  if (pasteBtn) pasteBtn.disabled = true;
  if (btn) {
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
  }
  if (btnLabel) btnLabel.innerHTML = '<span class="gb-spinner"></span><span>Unlocking…</span>';
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      showAuthGate(data.error || 'Invalid access token.');
      return;
    }
    window.location.reload();
  } catch (err) {
    showAuthGate(err?.message || 'Could not reach GravityBot Studio.');
  } finally {
    if (input) input.readOnly = false;
    if (visBtn) visBtn.disabled = false;
    if (pasteBtn) pasteBtn.disabled = false;
    if (btn) {
      btn.disabled = false;
      btn.removeAttribute('aria-busy');
    }
    if (btnLabel) btnLabel.textContent = 'Unlock Studio';
  }
});

bindEvents();
if (window.__STUDIO_COOKIE_AUTH__) scrubTokenFromLocation();
if (snapshot) {
  renderAll(true);
  maybeOpenStandaloneComputer();
  startLiveSync();
} else {
  api('/api/bootstrap')
    .then((s) => {
      if (window.__STUDIO_COOKIE_AUTH__) scrubTokenFromLocation();
      applySnapshot(s);
      maybeOpenStandaloneComputer();
      startLiveSync();
    })
    .catch((err) => {
      if (err?.status === 401) showAuthGate();
      else showToast(err.message);
    });
}
