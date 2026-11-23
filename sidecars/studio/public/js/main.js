// Application state, snapshot sync, event delegation, shortcuts, and bootstrap.

let snapshot = window.__INITIAL_BOOTSTRAP__ || null;

const ui = {
  selectedId: loadPref('selectedId', null),
  drawerOpen: false,
  drawerTab: 'overview',
  promptPreview: null,
  promptPreviewKey: '',
  promptPreviewFetching: '',
  chatQueue: {},
  threadModel: {},
  drafts: loadPref('drafts', {}),
  pinnedLayout: loadPref('pinnedLayout', 'grid'),
  unreadAnchor: null,
  subthreadDlg: null,
  mobileView: window.location.pathname === '/sidebar' ? 'list' : 'chat',
  avatarPickerOpen: false,
  hiddenOpen: false,
  rulesExpanded: false,
  expandedAct: new Set(),
  lastTranscriptSig: '',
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
  firstMascot: 'gemini',
  firstColor: COLORS[0],
  botDlg: { id: null, mode: 'custom', mascot: 'gemini', color: COLORS[0], sectionId: '' },
  sectionDlg: { id: null, onSaved: null },
  pkgDlg: null,
  ngSelected: new Set(),
  mentionItems: [],
  mentionIdx: 0,
  paletteItems: [],
  paletteIdx: 0,
  sidebarOrder: []
};

const mediaDark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
let confirmCb = null;
let pollBusy = false;

// ---------------------------------------------------------------------------
// State selectors
// ---------------------------------------------------------------------------

function getBots() { return snapshot?.bots || []; }
function getGroups() { return snapshot?.groups || []; }
function getSections() { return snapshot?.sections || []; }
function getBot(id) { return getBots().find((b) => b.id === id) || null; }
function getGroup(id) { return getGroups().find((g) => g.id === id) || null; }
function getSection(id) { return getSections().find((s) => s.id === id) || null; }
function pendingApprovalsForBot(botId) { return (snapshot?.approvals || []).filter((a) => a.botId === botId && a.status === 'pending'); }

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

function getSelected() {
  const found = resolveThreadById(ui.selectedId);
  if (found) return found;
  const first = getBots().find((x) => !x.hidden && x.pinned) || getBots().find((x) => !x.hidden) || getBots()[0] || getGroups()[0] || null;
  if (!first) return null;
  ui.selectedId = first.id;
  return getGroup(first.id) ? { type: 'group', item: first, bot: null } : { type: 'bot', item: first, bot: first };
}

function jumpToNamedThread(rawName) {
  const needle = String(rawName || '').trim().toLowerCase().replace(/^#/, '');
  if (!needle) return;
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
  for (const g of getGroups()) {
    if (g.name.toLowerCase() === needle || norm(g.name) === needle) { selectThread(g.id); return; }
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
  showToast(`No thread named #${rawName}`);
}

function applyTheme() {
  const pref = snapshot?.settings?.appearance || 'system';
  const resolved = pref === 'system' ? (mediaDark?.matches ? 'dark' : 'light') : pref;
  document.documentElement.dataset.theme = resolved;
  if (document.body) {
    document.body.style.color = 'var(--text-1)';
    document.body.style.background = 'var(--bg-app)';
    document.body.style.fontFamily = 'var(--font-family)';
  }
}

function hasActiveInputInside(root) {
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
  const overlayDrawer = showDrawer && vpWidth <= 1020;
  app.classList.toggle('drawer-open', showDrawer);
  app.dataset.view = hasThreads ? ui.mobileView : 'chat';
  $('gbDrawer').hidden = !showDrawer;
  $('drawerScrim').hidden = !overlayDrawer;
  if ($('gbSidebar')) $('gbSidebar').inert = overlayDrawer;
  if ($('gbMain')) $('gbMain').inert = overlayDrawer;
  $('btnToggleComputer')?.classList.toggle('active', showDrawer);
  $('emptyScreen').hidden = hasThreads;
  $('chatShell').hidden = !hasThreads;
  $('menuNewGroup').hidden = getBots().length < 2;
  if ($('routinesHubDot')) {
    $('routinesHubDot').hidden = !(snapshot?.routines || []).some(
      (r) => r.health === 'needs_input' || r.health === 'auto_paused'
    );
  }
  syncMobileBackBadge();
}

function renderFirstBotPickers() {
  const next = snapshot?.nextIdentity || {};
  if ($('firstBotName') && !$('firstBotName').value && document.activeElement !== $('firstBotName')) {
    $('firstBotName').value = next.name || 'Atlas';
  }
  $('emptyMascotPreview').innerHTML = mascotSvg(ui.firstMascot, ui.firstColor, 62);
  $('firstMascotRow').innerHTML = MASCOTS.map(
    (m) =>
      `<button type="button" class="gb-mascot-choice ${m === ui.firstMascot ? 'active' : ''}" data-first-mascot="${m}" title="${MASCOT_LABELS[m] || m}" aria-label="${MASCOT_LABELS[m] || m}" aria-pressed="${m === ui.firstMascot}">${mascotSvg(m, ui.firstColor, 26)}</button>`
  ).join('');
  $('firstColorRow').innerHTML = COLORS.map(
    (c) => `<button type="button" class="gb-swatch ${c === ui.firstColor ? 'active' : ''}" style="background:${c}" data-first-color="${c}" aria-label="${esc(COLOR_NAMES[c] || c)} color" aria-pressed="${c === ui.firstColor}"></button>`
  ).join('');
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
  }
  ui.selectedId = id;
  const savedDraft = ui.drafts?.[id] || null;
  ui.replyToId = savedDraft?.replyToId || null;
  ui.skillSlug = savedDraft?.skillSlug || null;
  ui.showAllLib = false;
  ui.showAllMem = false;
  ui.avatarPickerOpen = false;
  ui.mobileView = 'chat';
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

function renderAll(forceScroll = false) {
  if (!snapshot) return;
  applyTheme();
  syncShell();
  renderSidebar(forceScroll);
  if (getBots().length === 0 && getGroups().length === 0) {
    renderFirstBotPickers();
    return;
  }
  renderChatHead();
  renderTranscript(forceScroll);
  renderComposerChips();
  renderDrawer();
  if ($('dlgRoutine')?.open && !ui.routineEditor) renderRoutineDlg();
  if ($('dlgRoutinesHub')?.open) renderRoutinesHubDlg();
  if ($('dlgSettings')?.open && !hasActiveInputInside($('dlgSettings'))) renderSettingsDlg();
}

function applySnapshot(next) {
  if (!next) return;
  snapshot = next;
  const cur = getSelected();
  if (cur && Number(cur.item.unreadCount) > 0 && document.visibilityState !== 'hidden') {
    cur.item.unreadCount = 0;
    api('/api/threads/mark-read', { threadId: cur.item.id }).catch(() => {});
  }
  renderAll();
  drainChatQueues().catch(() => {});
}

function hidePopoverEl(el) {
  if (!el) return;
  el.classList.remove('is-open');
  if (typeof el.hidePopover === 'function') {
    try { el.hidePopover(); } catch { /* already closed */ }
  }
}

function positionNewMenuFallback() {
  if ('anchorName' in document.documentElement.style) return;
  const btn = $('btnPlus');
  const menu = $('newMenu');
  if (!btn || !menu) return;
  const r = btn.getBoundingClientRect();
  menu.style.top = `${Math.max(8, r.bottom + 4)}px`;
  menu.style.left = `${Math.max(8, Math.min(r.right - 192, window.innerWidth - 200))}px`;
}

function closePopovers() {
  hidePopoverEl($('newMenu'));
  hidePopoverEl($('contextMenu'));
  $('mentionPicker').hidden = true;
  ui.mentionItems = [];
}

async function poll() {
  if (pollBusy || document.hidden) return;
  pollBusy = true;
  try {
    const v = await api('/api/version');
    if (!snapshot || v.version !== snapshot.version || v.bootId !== snapshot.bootId) {
      applySnapshot(await api('/api/bootstrap'));
    }
  } catch {
    // retry next tick
  } finally {
    pollBusy = false;
  }
}

// ---------------------------------------------------------------------------
// Events & Keyboard Shortcuts
// ---------------------------------------------------------------------------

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

  document.addEventListener('click', (e) => {
    const t = e.target;
    const closeId = t.closest('[data-close-dlg]')?.dataset.closeDlg;
    if (closeId) { closeDlg(closeId); return; }

    if (!('popover' in HTMLElement.prototype)) {
      if (!t.closest('.gb-menu-anchor') && !t.closest('#contextMenu') && !t.closest('[data-quick-more]')) {
        hidePopoverEl($('newMenu'));
        hidePopoverEl($('contextMenu'));
      }
    }

    const ctxI = t.closest('[data-ctx-i]');
    if (ctxI) {
      const fn = $('contextMenu')._items?.[Number(ctxI.dataset.ctxI)]?.fn;
      hidePopoverEl($('contextMenu'));
      if (fn) Promise.resolve(fn()).catch((err) => showToast(err.message));
      return;
    }

    // First-bot starter focus chips & pickers
    const ff = t.closest('[data-first-focus]');
    if (ff && $('firstBotPrompt')) {
      $('firstBotPrompt').value = ff.dataset.firstFocus;
      $('firstBotName')?.value ? $('firstBotPrompt').focus() : $('firstBotName')?.focus();
      return;
    }

    // First-bot & Bot dialog icon/color pickers
    const fm = t.closest('[data-first-mascot]');
    if (fm) { ui.firstMascot = fm.dataset.firstMascot; renderFirstBotPickers(); return; }
    const fc = t.closest('[data-first-color]');
    if (fc) { ui.firstColor = fc.dataset.firstColor; renderFirstBotPickers(); return; }
    const dm = t.closest('[data-dlg-mascot]');
    if (dm) { ui.botDlg.mascot = dm.dataset.dlgMascot; renderBotDlgPickers(); return; }
    const dc = t.closest('[data-dlg-color]');
    if (dc) { ui.botDlg.color = dc.dataset.dlgColor; renderBotDlgPickers(); return; }

    // Inline new section from Bot dialog or Drawer
    if (t.closest('#btnInlineNewSection')) {
      openSectionDlg({
        onSaved: (sec) => {
          ui.botDlg.sectionId = sec.id;
          populateBotSectionSelect(sec.id);
        }
      });
      return;
    }
    if (t.closest('#btnDrawerNewSection')) {
      const cur = getSelected();
      openSectionDlg({
        onSaved: (sec) => {
          if (cur?.type === 'bot') api('/api/bots/upsert', { id: cur.item.id, sectionId: sec.id }).then(() => showToast(`Moved to ${sec.name}`));
        }
      });
      return;
    }

    // Section actions
    const togSec = t.closest('[data-toggle-section]');
    if (togSec) {
      const sec = getSection(togSec.dataset.toggleSection);
      if (sec) api('/api/sections/upsert', { id: sec.id, collapsed: !sec.collapsed });
      return;
    }
    const secMove = t.closest('[data-sec-move]');
    if (secMove) {
      const ids = getSections().map((s) => s.id);
      const idx = ids.indexOf(secMove.dataset.secId);
      const swap = secMove.dataset.secMove === 'up' ? idx - 1 : idx + 1;
      if (idx >= 0 && swap >= 0 && swap < ids.length) {
        [ids[idx], ids[swap]] = [ids[swap], ids[idx]];
        api('/api/sections/reorder', { orderedIds: ids });
      }
      return;
    }
    const secAdd = t.closest('[data-sec-add-bot]');
    if (secAdd) { openCreateBotDlg({ sectionId: secAdd.dataset.secAddBot }); return; }
    const secRen = t.closest('[data-sec-rename]');
    if (secRen) { openSectionDlg({ id: secRen.dataset.secRename }); return; }
    const secDel = t.closest('[data-sec-delete]');
    if (secDel) {
      const sec = getSection(secDel.dataset.secDelete);
      if (sec) {
        confirmAction(
          `Delete "${sec.name}"?`,
          'Bots in this section are kept and moved to unsectioned.',
          () => api('/api/sections/delete', { sectionId: sec.id }).then(() => showToast('Section deleted'))
        );
      }
      return;
    }

    // Row quick actions (pin, edit, more)
    const qPin = t.closest('[data-quick-pin]');
    if (qPin) {
      const b = getBot(qPin.dataset.quickPin);
      if (b) api('/api/bots/upsert', { id: b.id, pinned: !b.pinned }).then(() => showToast(b.pinned ? 'Unpinned' : 'Pinned & highlighted'));
      return;
    }
    const qPinGrp = t.closest('[data-quick-pin-grp]');
    if (qPinGrp) {
      const g = getGroup(qPinGrp.dataset.quickPinGrp);
      if (g) api('/api/groups/upsert', { id: g.id, pinned: !g.pinned }).then(() => showToast(g.pinned ? 'Unpinned' : 'Pinned & highlighted'));
      return;
    }
    const qEdit = t.closest('[data-quick-edit]');
    if (qEdit) { openEditBotDlg(qEdit.dataset.quickEdit); return; }
    const qMore = t.closest('[data-quick-more]');
    if (qMore) {
      const r = qMore.getBoundingClientRect();
      openCtxMenu(r.right, r.bottom + 4, qMore.dataset.quickMore, qMore.dataset.quickType);
      return;
    }

    // Sidebar selection, pin layout & unhide
    if (t.closest('[data-toggle-pin-layout]')) {
      ui.pinnedLayout = ui.pinnedLayout === 'list' ? 'grid' : 'list';
      savePref('pinnedLayout', ui.pinnedLayout);
      renderSidebar(true);
      return;
    }
    const unhide = t.closest('[data-unhide]');
    if (unhide) { api('/api/bots/upsert', { id: unhide.dataset.unhide, hidden: false }); return; }
    const selBtn = t.closest('[data-select-thread]');
    if (selBtn) { selectThread(selBtn.dataset.selectThread); return; }
    const row = t.closest('.gb-row[data-thread-id]');
    if (row && !t.closest('input') && !t.closest('[data-stop]')) { selectThread(row.dataset.threadId); return; }

    // Onboarding job card, starter gallery, packages & undo receipts
    const jobOpt = t.closest('[data-job-prompt]');
    if (jobOpt) { sendText(jobOpt.dataset.jobPrompt); return; }
    const dismissJob = t.closest('[data-dismiss-job]');
    if (dismissJob) { api('/api/bots/upsert', { id: dismissJob.dataset.dismissJob, onboardingDismissed: true }); return; }
    if (t.closest('#btnFirstOpenGallery') || t.closest('[data-open-gallery]')) {
      openCreateBotDlg({ mode: 'gallery' });
      return;
    }
    const dlgMode = t.closest('[data-bot-dlg-mode]');
    if (dlgMode) { setBotDlgMode(dlgMode.dataset.botDlgMode); return; }
    if (t.closest('#btnShuffleBot')) { shuffleBotDlg(); return; }
    const instTpl = t.closest('[data-install-tpl]');
    if (instTpl) {
      instTpl.disabled = true;
      api('/api/bots/from-template', {
        templateId: instTpl.dataset.installTpl,
        sectionId: ui.botDlg?.sectionId || null
      })
        .then((res) => {
          closeDlg('dlgBot');
          selectThread(res.bot.id);
          showToast(`Added ${res.bot.name}${res.routines?.length ? ' (starter routine paused)' : ''}`);
        })
        .catch((err) => showToast(err.message))
        .finally(() => { instTpl.disabled = false; });
      return;
    }
    const undoBtn = t.closest('[data-undo-receipt]');
    if (undoBtn) {
      undoBtn.disabled = true;
      api('/api/receipts/undo', { receiptId: undoBtn.dataset.undoReceipt })
        .then((res) => showToast(`Undid: ${res.receipt?.summary || 'change'}`))
        .catch((err) => { undoBtn.disabled = false; showToast(err.message); });
      return;
    }
    const pkgMode = t.closest('[data-pkg-mode]');
    if (pkgMode && ui.pkgDlg) {
      ui.pkgDlg.mode = pkgMode.dataset.pkgMode;
      renderPackageDlg();
      if (ui.pkgDlg.mode === 'export' && !ui.pkgDlg.markdown && getBots().length > 0) refreshPackageExport();
      return;
    }
    if (t.closest('[data-pkg-copy]') && ui.pkgDlg?.markdown) {
      copyText(ui.pkgDlg.markdown, 'Package markdown copied');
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
      showToast('Package downloaded');
      return;
    }
    if (t.closest('#btnPickPkgFile')) { $('pkgFileInput')?.click(); return; }
    if (t.closest('#btnPreviewPkg') && ui.pkgDlg) {
      const md = $('pkgImportInput')?.value || '';
      ui.pkgDlg.importText = md;
      api('/api/packages/import', { markdown: md, dryRun: true })
        .then((res) => { ui.pkgDlg.preview = res; renderPackageDlg(); })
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

    // Activity toggle
    const togAct = t.closest('[data-toggle-act]');
    if (togAct) {
      const id = togAct.dataset.toggleAct;
      if (ui.expandedAct.has(id)) ui.expandedAct.delete(id); else ui.expandedAct.add(id);
      renderTranscript();
      return;
    }

    // Approvals
    const apr = t.closest('[data-apr]');
    if (apr) {
      apr.disabled = true;
      api('/api/approvals/decide', { approvalId: apr.dataset.apr, decision: apr.dataset.choice })
        .then(() => showToast(apr.dataset.choice === 'deny' ? 'Denied' : apr.dataset.choice === 'always' ? 'Allowed & rule saved' : 'Allowed once'))
        .catch((err) => showToast(err.message));
      return;
    }
    if (t.closest('[data-edit-rules]')) { openSettingsDlg({ expandRules: true }); return; }

    // Handoff jump, #ThreadName cross-links, question cards, reactions, skills & message actions
    const jump = t.closest('[data-jump-thread]');
    if (jump?.dataset.jumpThread) { selectThread(jump.dataset.jumpThread); return; }
    const jumpName = t.closest('[data-jump-name]');
    if (jumpName?.dataset.jumpName) { jumpToNamedThread(jumpName.dataset.jumpName); return; }
    const ansQ = t.closest('[data-answer-q]');
    if (ansQ) {
      ansQ.disabled = true;
      api('/api/questions/answer', { questionId: ansQ.dataset.answerQ, answer: ansQ.dataset.qVal })
        .then(() => showToast('Answer sent'))
        .catch((err) => { ansQ.disabled = false; showToast(err.message); });
      return;
    }
    const reactBtn = t.closest('[data-react-msg]');
    if (reactBtn) {
      const cur = getSelected();
      if (cur) api('/api/messages/react', { threadId: cur.item.id, messageId: reactBtn.dataset.reactMsg, emoji: reactBtn.dataset.emoji });
      return;
    }
    const rep = t.closest('[data-reply-msg]');
    if (rep) { ui.replyToId = rep.dataset.replyMsg; renderComposerChips(); $('composerInput')?.focus(); return; }
    if (t.closest('[data-clear-reply]')) { ui.replyToId = null; renderComposerChips(); return; }
    if (t.closest('[data-clear-skill]')) { ui.skillSlug = null; renderComposerChips(); return; }
    const useSkill = t.closest('[data-use-skill]');
    if (useSkill) {
      ui.skillSlug = useSkill.dataset.useSkill;
      renderComposerChips();
      $('composerInput')?.focus();
      showToast(`Skill /${ui.skillSlug} attached`);
      return;
    }
    const cpyMsg = t.closest('[data-copy-msg]');
    if (cpyMsg) { const m = getSelected()?.item.messages?.find((x) => x.id === cpyMsg.dataset.copyMsg); if (m) copyText(m.text); return; }
    const delMsg = t.closest('[data-del-msg]');
    if (delMsg) {
      const cur = getSelected();
      if (cur) {
        confirmAction('Delete message?', 'Removes this message from the thread.', () => api('/api/messages/delete', { threadId: cur.item.id, messageId: delMsg.dataset.delMsg }));
      }
      return;
    }
    const cpyCode = t.closest('[data-copy-code]');
    if (cpyCode) { copyText(cpyCode.parentElement?.querySelector('code')?.textContent || '', 'Code copied'); return; }
    const cpyVal = t.closest('[data-copy-val]');
    if (cpyVal) { copyText(cpyVal.dataset.copyVal); return; }

    // Mention picker
    const mItem = t.closest('[data-mention-i]');
    if (mItem) { insertMention(Number(mItem.dataset.mentionI)); return; }

    // Composer queue actions
    const qNow = t.closest('[data-queue-now]');
    if (qNow) { sendQueuedNow(Number(qNow.dataset.queueNow)); return; }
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
    if (dTab) { ui.drawerTab = dTab.dataset.drawerTab; renderDrawer(true); return; }
    if (t.closest('#btnDrawerExportBot')) {
      const cur = getSelected();
      if (cur?.type === 'bot') openPackageDlg({ mode: 'export', botId: cur.item.id });
      return;
    }
    if (t.closest('#btnDrawerAskRoutine')) {
      const cur = getSelected();
      openRoutineEditorDlg({ botId: cur?.type === 'bot' ? cur.item.id : null });
      return;
    }
    const restRev = t.closest('[data-restore-rev]');
    if (restRev) {
      const cur = getSelected();
      if (cur?.type === 'bot') {
        api('/api/bots/restore-revision', { botId: cur.item.id, revisionId: restRev.dataset.restoreRev })
          .then(() => showToast('Restored profile version'))
          .catch((err) => showToast(err.message));
      }
      return;
    }
    const confMem = t.closest('[data-confirm-mem]');
    if (confMem) {
      const cur = getSelected();
      if (cur?.type === 'bot') {
        api('/api/memories/confirm', { botId: cur.item.id, memoryId: confMem.dataset.confirmMem }).then(() => showToast('Memory confirmed & active'));
      }
      return;
    }
    const revMj = t.closest('[data-revert-mj]');
    if (revMj) {
      const cur = getSelected();
      if (cur?.type === 'bot') {
        api('/api/memories/revert', { botId: cur.item.id, journalId: revMj.dataset.revertMj }).then(() => showToast('Memory change reverted'));
      }
      return;
    }
    const delSecMem = t.closest('[data-del-secmem]');
    if (delSecMem) {
      api('/api/section-memory/delete', { sectionId: delSecMem.dataset.secId, id: delSecMem.dataset.delSecmem }).then(() => showToast('Section memory removed'));
      return;
    }
    if (t.closest('#btnRunDream')) {
      const cur = getSelected();
      if (cur?.type === 'bot') {
        api('/api/bots/dream', { botId: cur.item.id }).then((res) => {
          const mc = res.dream?.candidateMemories?.length || 0;
          const ic = res.dream?.suggestedIdeas?.length || 0;
          showToast(mc || ic ? `Dream found ${mc} memory candidate(s) & ${ic} idea(s)` : 'Memory is already consolidated');
        });
      }
      return;
    }
    if (t.closest('#btnTidyMem')) {
      const cur = getSelected();
      if (cur?.type === 'bot') {
        api('/api/memories/tidy', { botId: cur.item.id }).then((res) => {
          showToast(res.tidy?.archivedDelta ? `Tidied ${res.tidy.archivedDelta} expired/duplicate item(s)` : 'Memory is already tidy');
        });
      }
      return;
    }
    const applyIdea = t.closest('[data-apply-idea]');
    if (applyIdea) {
      const cur = getSelected();
      if (cur?.type === 'bot') {
        api('/api/bots/dismiss-idea', { botId: cur.item.id, ideaId: applyIdea.dataset.applyIdea }).catch(() => {});
        const ideaPrompt = applyIdea.dataset.ideaPrompt || '';
        openRoutineEditorDlg({
          botId: cur.item.id,
          prefillName: ideaPrompt.slice(0, 42),
          prefillPrompt: ideaPrompt
        });
      }
      return;
    }
    const disIdea = t.closest('[data-dismiss-idea]');
    if (disIdea) {
      const cur = getSelected();
      if (cur?.type === 'bot') api('/api/bots/dismiss-idea', { botId: cur.item.id, ideaId: disIdea.dataset.dismissIdea });
      return;
    }
    if (t.closest('#btnToggleAvatarPick')) { ui.avatarPickerOpen = !ui.avatarPickerOpen; renderDrawer(true); return; }
    if (t.closest('#btnDrawerPinBot')) {
      const cur = getSelected();
      if (cur?.type === 'bot') api('/api/bots/upsert', { id: cur.item.id, pinned: !cur.item.pinned }).then(() => showToast(cur.item.pinned ? 'Unpinned' : 'Pinned & highlighted'));
      return;
    }
    if (t.closest('#btnDrawerPinGroup')) {
      const cur = getSelected();
      if (cur?.type === 'group') api('/api/groups/upsert', { id: cur.item.id, pinned: !cur.item.pinned });
      return;
    }
    if (t.closest('#btnDrawerEditBot')) {
      const cur = getSelected();
      if (cur?.type === 'bot') openEditBotDlg(cur.item.id);
      return;
    }
    if (t.closest('#btnDrawerEditInstructions')) {
      const cur = getSelected();
      if (cur?.type === 'bot') openEditBotDlg(cur.item.id, { expandAdvanced: true });
      return;
    }
    if (t.closest('#btnCloneBot')) {
      const cur = getSelected();
      if (cur?.type === 'bot') {
        api('/api/bots/clone', { botId: cur.item.id }).then((res) => {
          selectThread(res.bot.id);
          showToast(`Duplicated ${res.bot.name}`);
        });
      }
      return;
    }
    if (t.closest('#btnToggleAllLib')) { ui.showAllLib = !ui.showAllLib; renderDrawer(true); return; }
    if (t.closest('#btnToggleAllMem')) { ui.showAllMem = !ui.showAllMem; renderDrawer(true); return; }
    const pinLib = t.closest('[data-pin-lib]');
    if (pinLib) {
      const cur = getSelected();
      if (cur?.type === 'bot') api('/api/library/pin', { botId: cur.item.id, itemId: pinLib.dataset.pinLib, pinned: pinLib.dataset.pinned !== '1' });
      return;
    }
    const openFile = t.closest('[data-open-file]');
    if (openFile?.dataset.openFile) {
      const rawPath = openFile.dataset.openFile;
      const fileUri = rawPath.startsWith('file://') ? rawPath : rawPath.startsWith('/') ? `file://${rawPath}` : '';
      if (fileUri && window.sidecar?.ui?.toggleAuxPane) {
        window.sidecar.ui.toggleAuxPane({ tabType: 'fileView', uri: fileUri });
      } else {
        copyText(rawPath, 'File path copied');
      }
      return;
    }
    const pinMem = t.closest('[data-pin-mem]');
    if (pinMem) {
      const cur = getSelected();
      if (cur?.type === 'bot') api('/api/memories/upsert', { botId: cur.item.id, memoryId: pinMem.dataset.pinMem, pinned: pinMem.dataset.pinned !== '1' });
      return;
    }
    const delMem = t.closest('[data-del-mem]');
    if (delMem) {
      const cur = getSelected();
      if (cur?.type === 'bot') api('/api/memories/delete', { botId: cur.item.id, memoryId: delMem.dataset.delMem }).then(() => showToast('Memory removed'));
      return;
    }
    if (t.closest('#btnClearBot')) {
      const cur = getSelected();
      if (cur?.type === 'bot') {
        api(`/api/bots/reset-preview?botId=${encodeURIComponent(cur.item.id)}`)
          .then((res) => {
            const p = res.preview || {};
            confirmAction(
              'Clear messages?',
              `Clears ${p.messageCount || 0} chat message(s). Preserves ${p.preservedMemories || 0} saved memories and ${p.preservedRoutines || 0} routine(s).`,
              () => api('/api/messages/clear', { threadId: cur.item.id }).then(() => showToast('Chat cleared')),
              'Clear'
            );
          })
          .catch(() => confirmAction('Clear messages?', 'Clears chat messages while keeping saved memory and routines.', () => api('/api/messages/clear', { threadId: cur.item.id }).then(() => showToast('Chat cleared')), 'Clear'));
      }
      return;
    }
    const sm = t.closest('[data-set-mascot]');
    if (sm) { const cur = getSelected(); if (cur?.type === 'bot') api('/api/bots/upsert', { id: cur.item.id, mascot: sm.dataset.setMascot }); return; }
    const sc = t.closest('[data-set-color]');
    if (sc) { const cur = getSelected(); if (cur?.type === 'bot') api('/api/bots/upsert', { id: cur.item.id, color: sc.dataset.setColor }); return; }
    if (t.closest('#btnWatchConv')) { const c = $('btnWatchConv').dataset.conv; if (c) window.sidecar?.ui?.toggleConversation(c); return; }
    if (t.closest('#btnResetBot')) {
      const cur = getSelected();
      if (cur?.type === 'bot') {
        api(`/api/bots/reset-preview?botId=${encodeURIComponent(cur.item.id)}`)
          .then((res) => {
            const p = res.preview || {};
            confirmAction(
              'Reset chat?',
              `Starts a fresh session (clears ${p.messageCount || 0} message(s) across ${p.conversationCount || 0} session(s)). Keeps ${p.preservedMemories || 0} memories, ${p.preservedRoutines || 0} routine(s), and ${p.preservedSkills || 0} skill(s).`,
              () => api('/api/bots/reset', { botId: cur.item.id }).then(() => showToast('Chat reset')),
              'Reset'
            );
          })
          .catch(() => confirmAction('Reset chat?', 'Starts a fresh conversation. Memory and routines are kept.', () => api('/api/bots/reset', { botId: cur.item.id }).then(() => showToast('Chat reset')), 'Reset'));
      }
      return;
    }
    if (t.closest('#btnDeleteBot')) {
      const cur = getSelected();
      if (cur?.type === 'bot') confirmAction(`Delete ${cur.item.name}?`, 'Erases its chat, memory, and routines.', () => { ui.drawerOpen = false; return api('/api/bots/delete', { botId: cur.item.id }); });
      return;
    }
    if (t.closest('#btnDelGroup')) {
      const cur = getSelected();
      if (cur?.type === 'group') confirmAction(`Delete "${cur.item.name}"?`, 'The Bots themselves stay untouched.', () => { ui.drawerOpen = false; return api('/api/groups/delete', { groupId: cur.item.id }); });
      return;
    }
    const gAdd = t.closest('[data-grp-add]');
    if (gAdd) { const cur = getSelected(); if (cur?.type === 'group') api('/api/groups/upsert', { id: cur.item.id, memberIds: [...cur.item.memberIds, gAdd.dataset.grpAdd] }); return; }
    const gRem = t.closest('[data-grp-rem]');
    if (gRem) { const cur = getSelected(); if (cur?.type === 'group') api('/api/groups/upsert', { id: cur.item.id, memberIds: cur.item.memberIds.filter((x) => x !== gRem.dataset.grpRem) }); return; }
    const gHold = t.closest('[data-grp-hold]');
    if (gHold) {
      const cur = getSelected();
      if (cur?.type === 'group') {
        const bid = gHold.dataset.grpHold;
        const curPaused = cur.item.pausedBotIds || [];
        const nextPaused = curPaused.includes(bid) ? curPaused.filter((x) => x !== bid) : [...curPaused, bid];
        api('/api/groups/upsert', { id: cur.item.id, pausedBotIds: nextPaused }).then(() =>
          showToast(nextPaused.includes(bid) ? 'Bot put on hold in this room' : 'Bot resumed in this room')
        );
      }
      return;
    }

    // Routines & Automations Hub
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
    if (openRt) { closeDlg('dlgRoutinesHub'); openRoutineDlg(openRt.dataset.openRt); return; }
    const rtEdit = t.closest('[data-rt-edit]');
    if (rtEdit) { openRoutineEditorDlg({ routineId: rtEdit.dataset.rtEdit }); return; }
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
        $('composerInput').value = `For routine "${r.name}": `;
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
      rtTest.disabled = true; rtTest.textContent = 'Running…';
      api('/api/routines/test', { routineId: rtTest.dataset.rtTest }).then(() => showToast('Test run started')).finally(() => { rtTest.disabled = false; rtTest.textContent = 'Test'; });
      return;
    }
    const rtChat = t.closest('[data-rt-chat]');
    if (rtChat) {
      const r = (snapshot?.routines || []).find((x) => x.id === rtChat.dataset.rtChat);
      if (r) { closeDlg('dlgRoutine'); selectThread(r.botId); $('composerInput').value = `Change my "${r.name}" routine: `; autosize(); updateSendBtn(); $('composerInput').focus(); }
      return;
    }
    const rtRotate = t.closest('[data-rt-rotate]');
    if (rtRotate) {
      api('/api/routines/rotate-key', { routineId: rtRotate.dataset.rtRotate }).then(() => showToast('Webhook key rotated'));
      return;
    }
    const rtDel = t.closest('[data-rt-del]');
    if (rtDel) {
      const rid = rtDel.dataset.rtDel;
      const rt = (snapshot?.routines || []).find((x) => x.id === rid);
      confirmAction(`Delete "${rt?.name || 'routine'}"?`, 'Removes this scheduled routine and its run history.', () => {
        closeDlg('dlgRoutine');
        return api('/api/routines/delete', { routineId: rid }).then(() => showToast('Routine deleted'));
      });
      return;
    }

    // Settings
    const appBtn = t.closest('[data-set-appearance]');
    if (appBtn) { api('/api/settings/update', { appearance: appBtn.dataset.setAppearance }); return; }
    const ifBtn = t.closest('[data-set-ifmode]');
    if (ifBtn) { api('/api/settings/update', { interfaceMode: ifBtn.dataset.setIfmode }).then(() => showToast(`Switched to ${ifBtn.dataset.setIfmode} mode`)); return; }
    if (t.closest('#btnToggleRules')) { ui.rulesExpanded = !ui.rulesExpanded; renderSettingsDlg(); return; }
    const delRule = t.closest('[data-del-rule]');
    if (delRule) { api('/api/rules/delete', { id: delRule.dataset.delRule }); return; }
    const delShared = t.closest('[data-del-shared]');
    if (delShared) { api('/api/shared-memory/delete', { id: delShared.dataset.delShared }); return; }
    if (t.closest('#btnOpenShortcuts')) { closeDlg('dlgSettings'); openShortcutsDlg(); return; }

    // Palette
    const palItem = t.closest('[data-pal-idx]');
    if (palItem) {
      const it = ui.paletteItems[Number(palItem.dataset.palIdx)];
      closeDlg('dlgPalette');
      if (it?.fn) it.fn();
    }
  });

  // Top-level controls
  $('btnOpenPalette').addEventListener('click', openPalette);
  $('btnOpenRoutinesHub')?.addEventListener('click', () => openRoutinesHubDlg());
  $('newMenu').addEventListener('toggle', (e) => {
    if (e.newState === 'open') positionNewMenuFallback();
  });
  if (!('popover' in HTMLElement.prototype)) {
    $('btnPlus').addEventListener('click', (e) => {
      e.stopPropagation();
      const m = $('newMenu');
      const open = m.classList.toggle('is-open');
      if (open) positionNewMenuFallback();
    });
  }
  $('newMenu').addEventListener('click', (e) => {
    const act = e.target.closest('[data-new-action]')?.dataset.newAction;
    if (!act) return;
    hidePopoverEl($('newMenu'));
    if (act === 'bot') openCreateBotDlg();
    else if (act === 'gallery') openCreateBotDlg({ mode: 'gallery' });
    else if (act === 'routines') openRoutinesHubDlg();
    else if (act === 'package') openPackageDlg();
    else if (act === 'section') openSectionDlg();
    else if (act === 'group') openNewGroupDlg();
  });
  $('btnStopTurn')?.addEventListener('click', () => {
    const cur = getSelected();
    if (!cur) return;
    api('/api/chat/stop', { threadId: cur.item.id })
      .then(() => showToast('Stopped current run'))
      .catch((err) => showToast(err.message));
  });
  $('btnToggleHidden').addEventListener('click', () => { ui.hiddenOpen = !ui.hiddenOpen; renderSidebar(); });
  $('btnOpenSettings').addEventListener('click', () => openSettingsDlg());
  $('btnMobileBack').addEventListener('click', () => { ui.mobileView = 'list'; syncShell(); });
  $('btnHeadPin').addEventListener('click', () => {
    const cur = getSelected();
    if (!cur) return;
    const ep = cur.type === 'group' ? '/api/groups/upsert' : '/api/bots/upsert';
    api(ep, { id: cur.item.id, pinned: !cur.item.pinned }).then(() => showToast(cur.item.pinned ? 'Unpinned' : 'Pinned & highlighted'));
  });
  $('btnHeadNewThread')?.addEventListener('click', () => {
    const cur = getSelected();
    const owner = cur?.bot || (cur?.type === 'bot' ? cur.item : null);
    if (owner) openSubthreadDlg({ botId: owner.id });
  });
  $('btnHeadEdit').addEventListener('click', () => {
    const cur = getSelected();
    const owner = cur?.bot || (cur?.type === 'bot' ? cur.item : null);
    if (owner) openEditBotDlg(owner.id);
  });
  $('btnToggleDrawer').addEventListener('click', () => { ui.drawerOpen = !ui.drawerOpen; renderAll(); });
  $('btnToggleComputer').addEventListener('click', () => { ui.drawerOpen = !ui.drawerOpen; renderAll(); });
  $('btnCloseDrawer').addEventListener('click', () => { ui.drawerOpen = false; syncShell(); });
  $('drawerScrim').addEventListener('click', () => { ui.drawerOpen = false; syncShell(); });
  $('btnJumpLatest').addEventListener('click', () => {
    const s = $('transcriptScroll');
    s.scrollTop = s.scrollHeight;
    $('btnJumpLatest').hidden = true;
  });
  $('transcriptScroll').addEventListener('scroll', () => {
    const s = $('transcriptScroll');
    $('btnJumpLatest').hidden = s.scrollHeight - s.scrollTop - s.clientHeight < 120;
  });

  // Right-click context menu & HTML5 section drag-and-drop on sidebar rows
  $('rosterList').addEventListener('contextmenu', (e) => {
    const row = e.target.closest('.gb-row[data-thread-id]');
    if (!row) return;
    e.preventDefault();
    openCtxMenu(e.clientX, e.clientY, row.dataset.threadId, row.dataset.threadType);
  });
  $('rosterList').addEventListener('dragstart', (e) => {
    const row = e.target.closest('.gb-row[data-thread-id]');
    if (!row || !['bot', 'group'].includes(row.dataset.threadType)) return;
    e.dataTransfer?.setData(
      'text/plain',
      JSON.stringify({ id: row.dataset.threadId, type: row.dataset.threadType })
    );
  });
  $('rosterList').addEventListener('dragover', (e) => {
    const zone = e.target.closest('[data-drop-section]');
    if (!zone) return;
    e.preventDefault();
    zone.classList.add('drag-over');
  });
  $('rosterList').addEventListener('dragleave', (e) => {
    const zone = e.target.closest('[data-drop-section]');
    if (zone && !zone.contains(e.relatedTarget)) zone.classList.remove('drag-over');
  });
  $('rosterList').addEventListener('drop', (e) => {
    const zone = e.target.closest('[data-drop-section]');
    $('rosterList').querySelectorAll('.drag-over').forEach((el) => el.classList.remove('drag-over'));
    if (!zone) return;
    e.preventDefault();
    try {
      const data = JSON.parse(e.dataTransfer?.getData('text/plain') || '{}');
      if (!data.id || !['bot', 'group'].includes(data.type)) return;
      const targetSecId = zone.dataset.dropSection === '__none__' ? null : zone.dataset.dropSection;
      const ep = data.type === 'group' ? '/api/groups/upsert' : '/api/bots/upsert';
      api(ep, { id: data.id, sectionId: targetSecId }).then(() => {
        const sec = targetSecId ? getSection(targetSecId) : null;
        showToast(sec ? `Moved to ${sec.name}` : 'Removed from section');
      });
    } catch {
      // ignore invalid drag payload
    }
  });

  // Inline rename commit
  const commitRename = (inp) => {
    if (!inp?.dataset.renameId) return;
    const id = inp.dataset.renameId;
    const type = inp.dataset.renameType;
    const val = inp.value.trim();
    ui.renamingId = null;
    if (val) api(type === 'group' ? '/api/groups/upsert' : '/api/bots/upsert', { id, name: val }).catch((err) => showToast(err.message));
    else renderSidebar();
  };
  $('rosterList').addEventListener('keydown', (e) => {
    const inp = e.target.closest('.gb-rename-input');
    if (inp) {
      if (e.key === 'Enter') { e.preventDefault(); commitRename(inp); }
      if (e.key === 'Escape') { ui.renamingId = null; renderSidebar(true); }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const rowBtns = [...$('rosterList').querySelectorAll('.gb-row-main[data-select-thread]')];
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

  // Forms
  document.addEventListener('submit', async (e) => {
    const f = e.target;
    if (f.id === 'formFirstBot') {
      e.preventDefault();
      const name = $('firstBotName').value.trim();
      const initialPrompt = $('firstBotPrompt')?.value.trim() || '';
      if (!name) return;
      try {
        const res = await api('/api/bots/upsert', { name, mascot: ui.firstMascot, color: ui.firstColor });
        selectThread(res.bot.id);
        if (initialPrompt) await sendText(initialPrompt);
      } catch (err) { showToast(err.message); }
    } else if (f.id === 'formBot') {
      e.preventDefault();
      const name = $('botDlgName').value.trim();
      if (!name) return;
      const splitLines = (v) => String(v || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      const payload = {
        name,
        label: $('botDlgLabel').value.trim(),
        mascot: ui.botDlg.mascot,
        color: ui.botDlg.color,
        sectionId: $('botDlgSection').value || null,
        pinned: Boolean($('botDlgPinned').checked),
        instructions: $('botDlgInstructions')?.value.trim() ?? '',
        model: $('botDlgModel')?.value || 'auto',
        antiJobs: splitLines($('botDlgAntiJobs')?.value),
        approvalBoundaries: splitLines($('botDlgBoundaries')?.value),
        notifications: $('botDlgNotifications') ? Boolean($('botDlgNotifications').checked) : true
      };
      if (ui.botDlg.id) payload.id = ui.botDlg.id;
      try {
        const res = await api('/api/bots/upsert', payload);
        closeDlg('dlgBot');
        if (!ui.botDlg.id) selectThread(res.bot.id);
        showToast(ui.botDlg.id ? `Updated ${res.bot.name}` : `Created ${res.bot.name}`);
      } catch (err) { showToast(err.message); }
    } else if (f.id === 'formAddBotMem') {
      e.preventDefault();
      const cur = getSelected();
      const val = $('newBotMemInput')?.value.trim();
      if (cur?.type === 'bot' && val) {
        api('/api/memories/upsert', { botId: cur.item.id, content: val, category: 'preference' })
          .then(() => { if ($('newBotMemInput')) $('newBotMemInput').value = ''; showToast('Memory saved'); })
          .catch((err) => showToast(err.message));
      }
    } else if (f.id === 'formAddSecMem') {
      e.preventDefault();
      const secId = f.dataset.secId;
      const val = $('newSecMemInput')?.value.trim();
      if (secId && val) {
        api('/api/section-memory/upsert', { sectionId: secId, content: val, category: 'convention' })
          .then(() => { if ($('newSecMemInput')) $('newSecMemInput').value = ''; showToast('Section memory saved'); })
          .catch((err) => showToast(err.message));
      }
    } else if (f.id === 'formEveryBotRules') {
      e.preventDefault();
      const val = $('txtEveryBotRules')?.value ?? '';
      api('/api/settings/update', { everyBotRules: val })
        .then(() => showToast('Global Bot rules saved'))
        .catch((err) => showToast(err.message));
    } else if (f.id === 'formAddSharedMem') {
      e.preventDefault();
      const val = $('newSharedMemInput')?.value.trim();
      if (val) {
        api('/api/shared-memory/upsert', { key: val.slice(0, 32), content: val, category: 'preference' })
          .then(() => { if ($('newSharedMemInput')) $('newSharedMemInput').value = ''; showToast('Shared memory saved'); })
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
        showToast(ui.sectionDlg.id ? `Updated section ${res.section.name}` : `Created section ${res.section.name}`);
        if (cb) await cb(res.section);
      } catch (err) { showToast(err.message); }
    } else if (f.id === 'formSubthread') {
      e.preventDefault();
      const title = $('subthreadTitleInput')?.value.trim();
      if (!title || !ui.subthreadDlg) return;
      try {
        if (ui.subthreadDlg.subthreadId) {
          await api('/api/subthreads/rename', { subthreadId: ui.subthreadDlg.subthreadId, title });
          closeDlg('dlgSubthread');
          showToast('Thread renamed');
        } else {
          const res = await api('/api/subthreads/create', { botId: ui.subthreadDlg.botId, title, kind: 'topic' });
          closeDlg('dlgSubthread');
          selectThread(res.subthread.id);
          showToast(`Started thread "${res.subthread.title}"`);
        }
      } catch (err) {
        showToast(err.message);
      }
    } else if (f.id === 'formGroupBulletin') {
      e.preventDefault();
      const cur = getSelected();
      if (cur?.type === 'group') {
        api('/api/groups/upsert', { id: cur.item.id, instructions: $('drawerGroupBulletin')?.value ?? '' })
          .then(() => showToast('Room bulletin saved'))
          .catch((err) => showToast(err.message));
      }
    } else if (f.dataset?.qForm) {
      e.preventDefault();
      const inp = f.querySelector('input');
      const val = inp?.value.trim();
      if (val) {
        api('/api/questions/answer', { questionId: f.dataset.qForm, answer: val })
          .then(() => showToast('Answer sent'))
          .catch((err) => showToast(err.message));
      }
    } else if (f.id === 'formNewGroup') {
      e.preventDefault();
      try {
        const res = await api('/api/groups/upsert', { name: $('ngName').value.trim(), memberIds: [...ui.ngSelected] });
        closeDlg('dlgNewGroup');
        selectThread(res.group.id);
      } catch (err) { showToast(err.message); }
    } else if (f.id === 'composerForm') {
      e.preventDefault();
      sendText($('composerInput').value);
    } else if (f.id === 'inlineJobForm') {
      e.preventDefault();
      sendText($('inlineJobInput').value);
    } else if (f.id === 'formRoutineBuilder') {
      e.preventDefault();
      const ed = ui.routineEditor || {};
      const preset = ed.preset || 'weekdays';
      const payload = {
        ...(ed.id ? { id: ed.id } : {}),
        botId: $('rtBotSelect')?.value || ed.botId,
        name: $('rtNameInput')?.value.trim() || 'Scheduled task',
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
        .then(() => { $('newRuleDesc').value = ''; showToast('Rule saved'); })
        .catch((err) => showToast(err.message));
    }
  });

  // Change handlers (group checkboxes, auto-review switch, drawer inline name & section)
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset?.ngBot) {
      if (t.checked) ui.ngSelected.add(t.dataset.ngBot); else ui.ngSelected.delete(t.dataset.ngBot);
      renderNgMembers();
    } else if (t.id === 'chkAutoReview') {
      api('/api/settings/update', { autoReview: t.checked });
    } else if (t.id === 'selTimezone') {
      api('/api/settings/update', { timezone: t.value }).then(() => showToast('Time zone updated'));
    } else if (t.id === 'drawerBotName') {
      const cur = getSelected();
      if (cur?.type === 'bot' && t.value.trim()) api('/api/bots/upsert', { id: cur.item.id, name: t.value.trim() });
    } else if (t.id === 'drawerBotSection') {
      const cur = getSelected();
      if (cur?.type === 'bot') {
        api('/api/bots/upsert', { id: cur.item.id, sectionId: t.value || null }).then(() => showToast('Section updated'));
      }
    } else if (t.id === 'drawerBotModel') {
      const cur = getSelected();
      if (cur?.type === 'bot') {
        api('/api/bots/upsert', { id: cur.item.id, model: t.value || 'auto' }).then(() => showToast('Default model updated'));
      }
    } else if (t.id === 'composerModelSelect') {
      const cur = getSelected();
      if (cur) {
        ui.threadModel = ui.threadModel || {};
        ui.threadModel[cur.item.id] = t.value;
      }
    } else if (t.dataset?.muteMem) {
      const cur = getSelected();
      if (cur?.type === 'bot') {
        api('/api/memories/upsert', { botId: cur.item.id, memoryId: t.dataset.muteMem, enabled: t.checked });
      }
    } else if (t.dataset?.toggleBotSkill) {
      const cur = getSelected();
      if (cur?.type === 'bot') {
        const slug = t.dataset.toggleBotSkill;
        const nextSkills = t.checked
          ? Array.from(new Set([...(cur.item.skills || []), slug]))
          : (cur.item.skills || []).filter((s) => s !== slug);
        api('/api/bots/upsert', { id: cur.item.id, skills: nextSkills }).then(() => showToast(t.checked ? `Assigned /${slug}` : `Unassigned /${slug}`));
      }
    } else if (t.id === 'drawerGroupName') {
      const cur = getSelected();
      if (cur?.type === 'group' && t.value.trim()) api('/api/groups/upsert', { id: cur.item.id, name: t.value.trim() });
    } else if (t.id === 'drawerGroupSection') {
      const cur = getSelected();
      if (cur?.type === 'group') api('/api/groups/upsert', { id: cur.item.id, sectionId: t.value || null }).then(() => showToast('Group section updated'));
    } else if (t.id === 'drawerGroupMode') {
      const cur = getSelected();
      if (cur?.type === 'group') api('/api/groups/upsert', { id: cur.item.id, responderMode: t.value }).then(() => showToast('Responder mode updated'));
    } else if (t.id === 'drawerGroupLead') {
      const cur = getSelected();
      if (cur?.type === 'group') api('/api/groups/upsert', { id: cur.item.id, leadBotId: t.value });
    } else if (t.id === 'pkgScopeSelect' && ui.pkgDlg) {
      ui.pkgDlg.scope = t.value;
      refreshPackageExport();
    } else if (t.id === 'pkgFileInput' && t.files?.[0] && ui.pkgDlg) {
      const file = t.files[0];
      file.text().then((txt) => {
        ui.pkgDlg.importText = txt;
        if ($('pkgImportInput')) $('pkgImportInput').value = txt;
        return api('/api/packages/import', { markdown: txt, dryRun: true });
      }).then((res) => {
        ui.pkgDlg.preview = res;
        renderPackageDlg();
      }).catch((err) => showToast(err.message));
    }
  });

  $('dlgConfirmOk').addEventListener('click', () => {
    const cb = confirmCb;
    confirmCb = null;
    closeDlg('dlgConfirm');
    if (cb) Promise.resolve(cb()).catch((err) => showToast(err.message));
  });

  // Composer input
  const ta = $('composerInput');
  ta.addEventListener('input', () => {
    autosize();
    updateSendBtn();
    updateMentions();
    if (ui.selectedId) saveCurrentComposerDraft(ui.selectedId);
  });
  ta.addEventListener('keydown', (e) => {
    if (!$('mentionPicker').hidden && ui.mentionItems.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); ui.mentionIdx = (ui.mentionIdx + 1) % ui.mentionItems.length; $('mentionPicker').querySelectorAll('.gb-picker-item').forEach((el, i) => el.classList.toggle('selected', i === ui.mentionIdx)); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); ui.mentionIdx = (ui.mentionIdx - 1 + ui.mentionItems.length) % ui.mentionItems.length; $('mentionPicker').querySelectorAll('.gb-picker-item').forEach((el, i) => el.classList.toggle('selected', i === ui.mentionIdx)); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); insertMention(ui.mentionIdx); return; }
      if (e.key === 'Escape') { e.preventDefault(); $('mentionPicker').hidden = true; return; }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (ta.value.trim()) sendText(ta.value);
    }
  });

  // Palette input
  $('paletteInput').addEventListener('input', (e) => buildPalette(e.target.value));
  $('paletteInput').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && ui.paletteItems.length) { e.preventDefault(); ui.paletteIdx = (ui.paletteIdx + 1) % ui.paletteItems.length; paintPalette(); }
    else if (e.key === 'ArrowUp' && ui.paletteItems.length) { e.preventDefault(); ui.paletteIdx = (ui.paletteIdx - 1 + ui.paletteItems.length) % ui.paletteItems.length; paintPalette(); }
    else if (e.key === 'Enter' && ui.paletteItems[ui.paletteIdx]) { e.preventDefault(); const fn = ui.paletteItems[ui.paletteIdx].fn; closeDlg('dlgPalette'); fn(); }
  });

  // Global keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    const meta = e.metaKey || e.ctrlKey;
    const k = e.key.toLowerCase();
    if (e.key === 'Escape') { closePopovers(); return; }
    if (!meta) return;
    if (k === 'k') { e.preventDefault(); openPalette(); }
    else if (k === 'r' && !e.shiftKey) { e.preventDefault(); openRoutinesHubDlg(); }
    else if (k === 'n' && e.shiftKey) { e.preventDefault(); openNewGroupDlg(); }
    else if (k === 'n') { e.preventDefault(); openCreateBotDlg(); }
    else if (k === ',') { e.preventDefault(); openSettingsDlg(); }
    else if (k === 'i' && e.shiftKey) { e.preventDefault(); ui.drawerOpen = !ui.drawerOpen; renderAll(); }
    else if (k === '/') { e.preventDefault(); openShortcutsDlg(); }
    else if ((k === '[' || k === ']') && ui.sidebarOrder.length > 1) {
      e.preventDefault();
      const idx = Math.max(0, ui.sidebarOrder.indexOf(ui.selectedId));
      const next = ui.sidebarOrder[(idx + (k === ']' ? 1 : -1) + ui.sidebarOrder.length) % ui.sidebarOrder.length];
      if (next) selectThread(next);
    }
  });

  mediaDark?.addEventListener?.('change', applyTheme);
  window.addEventListener('resize', syncShell);
}

// ---------------------------------------------------------------------------
// Bootstrap & Live SSE Push
// ---------------------------------------------------------------------------

function connectLiveEvents() {
  if (typeof window.EventSource !== 'function') return;
  try {
    const es = new window.EventSource(withTokenUrl('/api/events'));
    es.addEventListener('version', (ev) => {
      try {
        const d = JSON.parse(ev.data || '{}');
        if (!snapshot || d.version !== snapshot.version || d.bootId !== snapshot.bootId) {
          poll();
        }
      } catch {
        poll();
      }
    });
  } catch {
    // fallback polling remains active
  }
}

bindEvents();
if (snapshot) {
  renderAll(true);
} else {
  api('/api/bootstrap').then((s) => applySnapshot(s)).catch((err) => showToast(err.message));
}
connectLiveEvents();
setInterval(poll, 3500);
