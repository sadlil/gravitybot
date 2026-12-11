// Centered Floating Header Pill, Soft Message Cards, Inline Approval & Question Cards, Find-in-Chat, Capsule Composer.

function getJobOptions() {
  return [
    { key: 'A', label: t('starter.work.label'), prompt: t('starter.work.prompt') },
    { key: 'B', label: t('starter.writing.label'), prompt: t('starter.writing.prompt') },
    { key: 'C', label: t('starter.coding.label'), prompt: t('starter.coding.prompt') },
    { key: 'D', label: t('starter.life.label'), prompt: t('starter.life.prompt') }
  ];
}

const MODEL_EFFORT_ORDER = { low: 1, medium: 2, med: 2, high: 3, xhigh: 4, max: 5 };
const MODEL_EFFORT_SHORT = { low: 'Low', medium: 'Med', high: 'High', xhigh: 'XHigh', max: 'Max' };

function getAvailableModels() {
  return Array.isArray(snapshot?.availableModels) && snapshot.availableModels.length ? snapshot.availableModels : [];
}

function getDefaultModelLabel() {
  const defId = snapshot?.defaultModel || 'gemini-4-hydrogen-medium';
  const found = getAvailableModels().find((m) => m.id === defId);
  return found ? found.label : defId;
}

function friendlyModelLabel(modelId) {
  if (!modelId || modelId === 'default' || modelId === 'auto') return mdT('common.default', 'Default');
  const found = getAvailableModels().find((m) => m.id === modelId);
  return found ? found.label : modelId;
}

function groupAntigravityModels(models) {
  const groups = [];
  const byBase = new Map();
  for (const m of models || []) {
    const label = String(m.label || m.id || '').trim();
    const match = label.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
    if (match) {
      const base = match[1].trim();
      const variantRaw = match[2].trim();
      const key = variantRaw.toLowerCase();
      let grp = byBase.get(base);
      if (!grp) {
        grp = { base, variants: [] };
        byBase.set(base, grp);
        groups.push(grp);
      }
      grp.variants.push({
        id: m.id,
        label,
        variant: MODEL_EFFORT_SHORT[key] || variantRaw,
        rank: MODEL_EFFORT_ORDER[key] || 99
      });
    } else {
      groups.push({ base: label || m.id, id: m.id, variants: [] });
    }
  }
  for (const grp of groups) {
    if (grp.variants.length > 1 && grp.variants.every((v) => v.rank < 99)) {
      grp.variants.sort((a, b) => a.rank - b.rank);
    }
  }
  return groups;
}

function renderGroupedModelMenuHtml(activeId) {
  const models = getAvailableModels();
  const groups = groupAntigravityModels(models);

  const renderFlatOpt = (id, label, sub = '') => `
    <button type="button" class="gb-menu-item ${activeId === id ? 'active' : ''}" data-pick-model="${esc(id)}">
      <div style="display:flex;flex-direction:column;gap:1px;min-width:0">
        <span>${esc(label)}</span>
        ${sub ? `<span class="gb-menu-sub">${esc(sub)}</span>` : ''}
      </div>
      ${activeId === id ? iconSvg('check', 13) : ''}
    </button>
  `;

  const parts = [renderFlatOpt('default', t('common.default'), getDefaultModelLabel())];
  if (groups.length) {
    parts.push(`<div class="gb-menu-sep"></div><div class="gb-menu-heading">${esc(t('model.heading'))}</div>`);
    for (const grp of groups) {
      if (grp.variants.length > 1) {
        const isGroupActive = grp.variants.some((v) => v.id === activeId);
        const defaultVariant = grp.variants.find((v) => v.rank === 2) || grp.variants[0];
        parts.push(`
          <div class="gb-model-group-row ${isGroupActive ? 'active' : ''}">
            <button type="button" class="gb-model-group-name" data-pick-model="${esc(defaultVariant.id)}" title="${esc(defaultVariant.label)}">${esc(grp.base)}</button>
            <div class="gb-effort-pills" role="group" aria-label="${esc(t('model.optionsAria', { name: grp.base }))}">
              ${grp.variants
                .map(
                  (v) =>
                    `<button type="button" class="gb-effort-pill ${activeId === v.id ? 'active' : ''}" data-pick-model="${esc(v.id)}" title="${esc(v.label)}" aria-pressed="${activeId === v.id ? 'true' : 'false'}">${esc(v.variant)}</button>`
                )
                .join('')}
            </div>
          </div>
        `);
      } else if (grp.variants.length === 1) {
        const v = grp.variants[0];
        parts.push(renderFlatOpt(v.id, v.label));
      } else {
        parts.push(renderFlatOpt(grp.id, grp.base));
      }
    }
  }
  if (activeId && activeId !== 'default' && !models.some((m) => m.id === activeId)) {
    parts.push('<div class="gb-menu-sep"></div>');
    parts.push(renderFlatOpt(activeId, activeId, t('model.currentSetting')));
  }

  return parts.join('');
}

function getEffectiveModelForThread(cur = getSelected()) {
  if (!cur) return 'default';
  const override = ui.threadModel?.[cur.item.id];
  if (override) return override === 'auto' ? 'default' : override;
  const b = cur.bot || (cur.type === 'bot' ? cur.item : null);
  return !b?.model || b.model === 'auto' ? 'default' : b.model;
}

function getSimpleComputerChoices() {
  return [
    { id: 'off', label: mdT('computer.mode.off', 'Off') },
    { id: 'workspace', label: mdT('computer.mode.botComputer', 'Bot Computer') }
  ];
}

function friendlyComputerMode(mode) {
  if (mode === 'off') return mdT('computer.mode.off', 'Off');
  return mdT('computer.mode.botComputer', 'Bot Computer');
}

function renderChatMoreMenu(cur) {
  const menu = $('chatMoreMenu');
  if (!menu || !cur) return;
  const { type, item } = cur;
  const ownerBot = cur.bot || (type === 'bot' ? item : null);
  const rows = [];

  rows.push({ action: 'find-chat', icon: 'search', label: t('chat.findLabel'), kbd: '⌘F' });
  if (type !== 'group' && ownerBot) {
    rows.push({ action: 'open-computer', icon: 'monitor', label: t('chat.menu.computerFiles') });
    rows.push({ action: 'new-topic', icon: 'plus', label: t('dlg.topic.newTitle'), kbd: '⌘T' });
    rows.push({ action: 'schedule-bot', icon: 'clock', label: t('common.schedules') });
  }
  if (type === 'subthread' && ownerBot) {
    rows.push({ action: 'back-main', icon: 'reply', label: t('chat.menu.backTo', { name: ownerBot.name }) });
    rows.push({ action: 'rename-topic', icon: 'edit', label: t('dlg.topic.renameTitle') });
  } else {
    rows.push({
      action: 'toggle-pin',
      icon: item.pinned ? 'pinFilled' : 'pin',
      label: item.pinned ? t('common.unpin') : t('chat.menu.pinToTop')
    });
    rows.push({
      action: 'open-drawer',
      icon: 'edit',
      label: type === 'group' ? t('chat.menu.groupDetails') : t('chat.menu.botDetails'),
      kbd: '⌘⇧I'
    });
  }

  rows.push({ sep: true });
  rows.push({ action: 'new-section', icon: 'folder', label: t('dlg.section.newTitle') });
  if (getBots().length >= 2)
    rows.push({ action: 'new-group', icon: 'layers', label: t('dlg.group.title'), kbd: '⇧⌘N' });
  rows.push({
    action: 'toggle-sidebar',
    icon: 'layers',
    label: ui.sidebarCollapsed ? t('chat.showSidebarAria') : t('chat.menu.hideSidebar'),
    kbd: '⌘B'
  });
  rows.push({ sep: true });
  rows.push({ action: 'clear-chat', icon: 'refresh', label: t('chat.menu.clearMessages') });
  if (type === 'subthread') {
    rows.push({ action: 'delete-topic', icon: 'trash', label: t('chat.menu.deleteTopic'), danger: true });
  }

  menu.innerHTML = rows
    .map((r) =>
      r.sep
        ? '<div class="gb-menu-sep"></div>'
        : `<button type="button" class="gb-menu-item ${r.danger ? 'danger' : ''}" data-chat-more-action="${esc(r.action)}"><span class="gb-menu-label">${r.icon && r.icon !== 'search' ? iconSvg(r.icon, 14) : `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg>`}<span>${esc(r.label)}</span></span>${r.kbd ? `<kbd>${r.kbd}</kbd>` : ''}</button>`
    )
    .join('');
}

function renderComposerToolsMenu(cur) {
  const menu = $('composerToolsMenu');
  if (!menu || !cur) return;
  const ownerBot = cur.bot || (cur.type === 'bot' ? cur.item : null);
  const skills = snapshot?.skills || [];
  const isAdvanced = snapshot?.settings?.interfaceMode === 'advanced';
  const parts = [];

  if (ownerBot) {
    parts.push(
      `<button type="button" class="gb-menu-item" data-composer-tool="open-computer"><span class="gb-menu-label">${iconSvg('monitor', 14)}<span>${esc(t('chat.menu.computerFiles'))}</span></span></button>`
    );
    parts.push(
      `<button type="button" class="gb-menu-item" data-composer-tool="new-topic"><span class="gb-menu-label">${iconSvg('plus', 14)}<span>${esc(t('dlg.topic.newTitle'))}</span></span><kbd>⌘T</kbd></button>`
    );
    parts.push(
      `<button type="button" class="gb-menu-item" data-composer-tool="schedule"><span class="gb-menu-label">${iconSvg('clock', 14)}<span>${esc(t('chat.tools.scheduleCheckIn'))}</span></span></button>`
    );
  }
  if (ownerBot && cur.type !== 'group' && (isAdvanced || cur.item.computerOverride)) {
    const botMode = ownerBot.computer?.mode || 'workspace';
    const override = cur.item.computerOverride || '';
    const botOff = botMode === 'off';
    parts.push('<div class="gb-menu-sep"></div>');
    parts.push(`<div class="gb-menu-heading">${esc(t('chat.tools.worksOnHeading'))}</div>`);
    parts.push(
      `<button type="button" class="gb-menu-item ${!override ? 'active' : ''}" data-thread-comp="follow"><span class="gb-menu-label"><span>${esc(t('chat.tools.followBot', { name: ownerBot.name, mode: friendlyComputerMode(botMode) }))}</span></span>${!override ? iconSvg('check', 13) : ''}</button>`
    );
    for (const choice of getSimpleComputerChoices()) {
      if (choice.id === botMode) continue;
      const disabled = botOff && choice.id !== 'off';
      parts.push(
        `<button type="button" class="gb-menu-item ${override === choice.id ? 'active' : ''}" data-thread-comp="${esc(choice.id)}" ${disabled ? `disabled title="${esc(t('chat.tools.enableComputerFirst'))}"` : ''}><span class="gb-menu-label"><span>${esc(choice.label)}</span></span>${override === choice.id ? iconSvg('check', 13) : ''}</button>`
      );
    }
  }
  if (skills.length) {
    if (parts.length) parts.push('<div class="gb-menu-sep"></div>');
    parts.push(`<div class="gb-menu-heading">${esc(t('chat.tools.savedSkillsHeading'))}</div>`);
    for (const sk of skills.slice(0, 8)) {
      parts.push(
        `<button type="button" class="gb-menu-item" data-use-skill="${esc(sk.slug)}"><span class="gb-menu-label">${iconSvg('sparkles', 13)}<span>${esc(sk.title)}</span></span></button>`
      );
    }
  }
  if (!parts.length) {
    parts.push(`<div class="gb-menu-heading">${esc(t('chat.tools.mentionHint'))}</div>`);
  }
  menu.innerHTML = parts.join('');
}

function renderModelMenu(cur) {
  const menu = $('modelMenu');
  if (!menu || !cur) return;
  const activeId = getEffectiveModelForThread(cur);
  menu.innerHTML = renderGroupedModelMenuHtml(activeId);
}

function renderChatHead() {
  const cur = getSelected();
  if (!cur) return;
  const { type, item } = cur;
  const ownerBot = cur.bot || (type === 'bot' ? item : null);

  $('chatHeadAvatar').innerHTML = renderAvatar(ownerBot || item, type === 'subthread' ? 'bot' : type, 26);
  $('btnToggleDrawer')?.setAttribute('aria-expanded', String(Boolean(ui.drawerOpen)));

  const nameEl = $('chatHeadName');
  const roleEl = $('chatHeadRole');
  const statusEl = $('chatHeadStatus');

  if (type === 'subthread' && ownerBot) {
    nameEl.textContent = ownerBot.name;
    roleEl.textContent = `· ${item.title}`;
    roleEl.hidden = false;
  } else if (type === 'bot') {
    nameEl.textContent = item.name;
    if (item.label) {
      roleEl.textContent = `· ${item.label}`;
      roleEl.hidden = false;
    } else {
      roleEl.hidden = true;
    }
  } else {
    nameEl.textContent = item.name;
    const memberCount = (item.memberIds || []).length;
    if (memberCount > 0) {
      roleEl.textContent = `· ${tPlural('plural.bot', memberCount)}`;
      roleEl.hidden = false;
    } else {
      roleEl.hidden = true;
    }
  }

  statusEl.hidden = true;
  statusEl.className = 'gb-head-status-pill';
  const headWatchBtn = $('btnHeadWatchComp');
  if (headWatchBtn) headWatchBtn.hidden = true;
  if (ownerBot) {
    const pending =
      type === 'subthread'
        ? (snapshot?.approvals || []).filter((a) => a.status === 'pending' && a.threadId === item.id).length
        : pendingApprovalsForBot(ownerBot.id).length;
    const pendingTko = (snapshot?.takeovers || []).filter((tk) => tk.botId === ownerBot.id && tk.status === 'pending');
    const compMode = ownerBot.computer?.mode || 'workspace';
    const threadWorking = isThreadWorkingNow(cur);
    if (pendingTko.length) {
      statusEl.textContent = pendingTko[0].kind === 'payment' ? t('status.paymentNeeded') : t('status.signInNeeded');
      statusEl.classList.add('attention');
      statusEl.hidden = false;
      if (headWatchBtn && compMode !== 'off') {
        headWatchBtn.dataset.watchComp = ownerBot.id;
        headWatchBtn.innerHTML = `<span class="gb-comp-attn-dot"></span><span>${esc(t('common.signIn'))}</span>${iconSvg('expand', 10)}`;
        headWatchBtn.hidden = false;
      }
    } else if (pending) {
      statusEl.textContent = t('status.needsOk');
      statusEl.classList.add('attention');
      statusEl.hidden = false;
    } else if (threadWorking) {
      statusEl.textContent = t('status.working');
      statusEl.classList.add('working');
      statusEl.hidden = false;
    }
  } else if (type === 'group') {
    const groupPendingApr = (snapshot?.approvals || []).some((a) => a.status === 'pending' && a.threadId === item.id);
    if (groupPendingApr) {
      statusEl.textContent = t('status.needsOk');
      statusEl.classList.add('attention');
      statusEl.hidden = false;
    } else if (isThreadWorkingNow(cur)) {
      statusEl.textContent = t('status.working');
      statusEl.classList.add('working');
      statusEl.hidden = false;
    }
  }

  const targetLabel =
    type === 'subthread' && ownerBot
      ? `${ownerBot.name} · ${item.title}`
      : type === 'bot' && item.label
        ? `${item.name} · ${item.label}`
        : item.name;
  $('composerInput').placeholder = t('chat.messageTarget', { target: targetLabel });

  const stopBtn = $('btnStopTurn');
  if (stopBtn) {
    stopBtn.hidden = !isThreadBusy(cur);
  }

  const isAdvanced = snapshot?.settings?.interfaceMode === 'advanced';
  if ($('composerModelWrap')) {
    $('composerModelWrap').hidden = !isAdvanced || type === 'group';
  }

  renderChatMoreMenu(cur);
  renderComposerToolsMenu(cur);
  syncComposerModelSelect();
}

function resolveComputerFrameUrl(bot) {
  if (!bot) return '';
  if (ui.miniCompFrames?.[bot.id]) return ui.miniCompFrames[bot.id];
  const signUrl = typeof withEmbedTokenUrl === 'function' ? withEmbedTokenUrl : withTokenUrl;
  const pendingTko = (snapshot?.takeovers || []).find(
    (tk) => tk.botId === bot.id && tk.status === 'pending' && tk.screenshotPath
  );
  if (pendingTko?.screenshotPath) {
    return signUrl(`/api/artifact-embed?path=${encodeURIComponent(pendingTko.screenshotPath)}`);
  }
  const frames = Array.isArray(bot.computer?.screenHistory) ? bot.computer.screenHistory : [];
  const lastPath = frames.at(-1)?.path || bot.computer?.lastScreenPath || '';
  return lastPath ? signUrl(`/api/artifact-embed?path=${encodeURIComponent(lastPath)}`) : '';
}

function isBotActivelyUsingComputer(bot, { activity = null, overrideMode = null } = {}) {
  if (!bot) return false;
  const comp = bot.computer || { mode: 'workspace', status: 'idle' };
  const effectiveMode = overrideMode || comp.mode || 'workspace';
  if (effectiveMode === 'off') return false;
  const hasPendingTko = (snapshot?.takeovers || []).some((tk) => tk.botId === bot.id && tk.status === 'pending');
  if (hasPendingTko) return true;
  const cmds = Array.isArray(comp.recentCommands) ? comp.recentCommands : [];
  if (cmds.some((c) => c && c.status === 'running')) return true;
  if (activity) {
    const steps = Array.isArray(activity.steps) ? activity.steps : [];
    if (steps.some((s) => s && (s.kind === 'browser' || s.kind === 'command'))) return true;
    const startedMs = activity.startedAt ? Date.parse(activity.startedAt) : NaN;
    if (Number.isFinite(startedMs)) {
      if (comp.lastScreenAt && Date.parse(comp.lastScreenAt) >= startedMs) return true;
      if (cmds.some((c) => c?.timestamp && Date.parse(c.timestamp) >= startedMs)) return true;
    }
    return false;
  }
  if (bot.status !== 'working') return false;
  if (comp.currentUrl) return true;
  const workingActs = [
    ...(bot.messages || []),
    ...(bot.subthreads || []).flatMap((st) => st.messages || []),
    ...getGroups().flatMap((g) => g.messages || [])
  ].filter(
    (m) => m?.role === 'activity' && m.activity?.state === 'working' && (!m.fromBotId || m.fromBotId === bot.id)
  );
  return workingActs.some((m) =>
    (m.activity?.steps || []).some((s) => s && (s.kind === 'browser' || s.kind === 'command'))
  );
}

function renderComputerRunChip(bot, { activity = null, overrideMode = null, compact = false } = {}) {
  if (!bot) return '';
  const comp = bot.computer || { mode: 'workspace', status: 'idle' };
  const effectiveMode = overrideMode || comp.mode || 'workspace';
  if (effectiveMode === 'off') return '';
  const pendingTko = (snapshot?.takeovers || []).find((tk) => tk.botId === bot.id && tk.status === 'pending');
  const steps = activity?.steps || [];
  const latestStep = steps.length ? steps[steps.length - 1] : null;
  const lastCmd = (comp.recentCommands || []).at(-1)?.command || '';
  const rawUrl = pendingTko?.origin || comp.currentUrl || '';
  let cleanHost = '';
  if (rawUrl) {
    try {
      const u = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
      cleanHost = `${u.hostname.replace(/^www\./, '')}${u.pathname && u.pathname !== '/' ? u.pathname : ''}`;
    } catch {
      cleanHost = rawUrl;
    }
  }
  const subLine = pendingTko
    ? cleanHost || pendingTko.title || mdT('chat.compChip.actionNeeded', 'Action needed in browser')
    : cleanHost ||
      latestStep?.label ||
      bot.statusText ||
      (lastCmd ? `$ ${lastCmd}` : mdT('chat.compChip.runningTask', 'Running task…'));
  const frameSrc = resolveComputerFrameUrl(bot);
  const isTerminal = !rawUrl && (latestStep?.kind === 'command' || (!frameSrc && Boolean(lastCmd)));
  const modeLabel = friendlyComputerMode(effectiveMode);
  const ctaLabel = pendingTko ? mdT('common.signIn', 'Sign in') : mdT('chat.compChip.expand', 'Expand');

  return `
    <button
      type="button"
      class="gb-comp-chip ${compact ? 'is-compact' : ''} ${pendingTko ? 'is-attention' : ''}"
      data-watch-comp="${esc(bot.id)}"
      aria-label="${esc(mdT('chat.compChip.expandAria', "Expand {name}'s Computer ({mode})", { name: bot.name, mode: modeLabel }))}"
    >
      <span class="gb-comp-chip-vp" aria-hidden="true">
        <span class="gb-comp-mini-fallback ${frameSrc ? 'has-frame' : ''}">
          <span class="gb-comp-mini-bar"><i></i><i></i><i></i></span>
          <span class="gb-comp-mini-glyph">${iconSvg(isTerminal ? 'terminal' : 'globe', 11)}</span>
        </span>
        <img
          class="gb-comp-mini-img"
          data-comp-bot="${esc(bot.id)}"
          src="${esc(frameSrc)}"
          alt=""
          ${frameSrc ? '' : 'hidden'}
        />
        <span class="gb-comp-chip-zoom">${iconSvg('expand', 9)}</span>
      </span>
      <span class="gb-comp-chip-body">
        <span class="gb-comp-chip-top">
          <span class="gb-comp-chip-title">
            <span class="${pendingTko ? 'gb-comp-attn-dot' : 'gb-comp-live-dot'}"></span>
            <span>${esc(modeLabel)}</span>
          </span>
          <span class="gb-comp-chip-cta"><span>${esc(ctaLabel)}</span>${iconSvg('expand', 10)}</span>
        </span>
        <span class="gb-comp-chip-sub gb-mono">${esc(subLine)}</span>
      </span>
    </button>
  `;
}

function renderActivityRow(m, { allowCompChip = true } = {}) {
  const act = m.activity || {};
  const working = act.state === 'working';
  const failed = act.state === 'failed';
  const steps = act.steps || [];
  const open = ui.expandedAct.has(m.id);
  const cur = getSelected();
  const threadOverride = cur && cur.type !== 'group' ? cur.item.computerOverride : null;
  const actBot = m.fromBotId ? getBot(m.fromBotId) : cur?.bot || (cur?.type === 'bot' ? cur.item : null);
  const isGroupAct = cur?.type === 'group' && Boolean(actBot);
  const label = working
    ? isGroupAct
      ? mdT('status.botWorking', '{name} is working…', { name: actBot.name })
      : mdT('status.working', 'Working…')
    : failed
      ? isGroupAct
        ? mdT('status.botStopped', '{name} stopped', { name: actBot.name })
        : mdT('status.stopped', 'Stopped')
      : isGroupAct
        ? mdT('status.botDoneIn', '{name} · Done in {duration}', {
            name: actBot.name,
            duration: durationText(act.startedAt || m.timestamp, act.finishedAt)
          })
        : mdT('status.doneIn', 'Done in {duration}', {
            duration: durationText(act.startedAt || m.timestamp, act.finishedAt)
          });
  const latest = steps.length ? steps[steps.length - 1].label : '';
  const showCompViewport = Boolean(
    allowCompChip &&
      working &&
      actBot &&
      isBotActivelyUsingComputer(actBot, { activity: act, overrideMode: threadOverride })
  );
  return `
    <div class="gb-activity-card ${working ? 'is-working' : ''}">
      <button type="button" class="gb-act-head" data-toggle-act="${esc(m.id)}" aria-expanded="${open}">
        <span class="gb-act-left">
          ${working ? '<span class="gb-spinner"></span>' : iconSvg(failed ? 'alert' : 'check', 12)}
          <span class="gb-act-summary">${esc(label)}</span>
          ${latest ? `<span class="gb-act-latest">${esc(latest)}</span>` : ''}
        </span>
        <span class="gb-act-chevron">${iconSvg(open ? 'chevronDown' : 'chevronRight', 12)}</span>
      </button>
      ${
        open
          ? `<div class="gb-act-steps">${
              steps.length
                ? steps
                    .map((s) => {
                      const sIcon =
                        s.kind === 'browser'
                          ? 'globe'
                          : s.kind === 'command'
                            ? 'terminal'
                            : s.kind === 'file'
                              ? 'file'
                              : 'dot';
                      return `<div class="gb-act-step">${iconSvg(sIcon, sIcon === 'dot' ? 9 : 11)}<span>${esc(s.label)}</span></div>`;
                    })
                    .join('')
                : `<div class="gb-act-step"><span>${esc(working ? mdT('status.gettingStarted', 'Getting started…') : mdT('status.noStepsRecorded', 'No steps recorded.'))}</span></div>`
            }</div>`
          : ''
      }
      ${
        showCompViewport
          ? `<div class="gb-act-comp-slot">${renderComputerRunChip(actBot, { activity: act, overrideMode: threadOverride, compact: true })}</div>`
          : ''
      }
    </div>
  `;
}

function renderApprovalCard(m) {
  const a = (snapshot?.approvals || []).find((x) => x.id === m.approvalId);
  if (!a) return '';
  const pending = a.status === 'pending';
  const statusText = pending
    ? t('status.needsOk')
    : a.status === 'allowed'
      ? a.decision === 'always'
        ? t('card.approval.alwaysAllowed')
        : t('card.approval.allowed')
      : a.status === 'denied'
        ? t('card.approval.notAllowed')
        : t('card.approval.expired');

  return `
    <div class="gb-approval-card ${a.status}">
      <div class="gb-apr-head">
        <span class="gb-apr-title">${iconSvg('shield', 15)}<span>${esc(a.title)}</span></span>
        <span class="gb-apr-status ${a.status}">${esc(statusText)}</span>
      </div>
      <div class="gb-apr-body">
        ${a.warnings?.length ? `<div class="gb-apr-warnings">${a.warnings.map((w) => `<span class="gb-apr-warn">${esc(w)}</span>`).join('')}</div>` : ''}
        ${a.target ? `<div class="gb-apr-target">${esc(a.target)}</div>` : ''}
        ${a.reason ? `<div class="gb-apr-reason">${esc(a.reason)}</div>` : ''}
        ${
          pending
            ? `<div class="gb-apr-actions">
                <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-apr="${esc(a.id)}" data-choice="once">${esc(t('card.approval.allowOnce'))}</button>
                ${a.canAlwaysAllow ? `<button type="button" class="gb-btn gb-btn-sm" data-apr="${esc(a.id)}" data-choice="always">${esc(t('card.approval.alwaysAllow'))}</button>` : ''}
                <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-apr="${esc(a.id)}" data-choice="deny">${esc(t('card.approval.dontAllow'))}</button>
              </div>`
            : a.status === 'expired' && a.canAlwaysAllow && !a.savedRuleId
              ? `<div class="gb-apr-actions"><button type="button" class="gb-btn gb-btn-sm" data-apr="${esc(a.id)}" data-choice="always">${esc(t('card.approval.alwaysAllowNext'))}</button></div>`
              : a.savedRuleId
                ? `<div class="gb-apr-reason">${esc(t('card.approval.savedPrefix'))}<a href="#" data-edit-rules="1">${esc(t('card.approval.manage'))}</a></div>`
                : ''
        }
      </div>
    </div>
  `;
}

function renderReceiptCard(m) {
  const r = (snapshot?.receipts || []).find((x) => x.id === m.receiptId);
  const summary = r?.summary || m.text || t('card.receipt.updated');
  const undone = Boolean(r?.undone);
  const rt = r?.routineId ? (snapshot?.routines || []).find((x) => x.id === r.routineId) : null;
  const iconName = r?.kind === 'routine' ? 'clock' : 'check';

  return `
    <div class="gb-receipt-card ${undone ? 'undone' : ''}">
      <div class="gb-receipt-left">
        <span class="gb-receipt-icon">${iconSvg(iconName, 12)}</span>
        <div class="gb-receipt-text">
          <span class="gb-receipt-summary">${esc(summary)}</span>
          ${r?.detail ? `<span class="gb-receipt-detail">${esc(r.detail)}</span>` : ''}
        </div>
      </div>
      <div class="gb-receipt-actions">
        ${!undone && rt ? `<button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-open-rt="${esc(rt.id)}">${esc(t('card.receipt.view'))}</button>` : ''}
        ${
          undone
            ? `<span class="gb-tpl-tag">${esc(t('card.receipt.undone'))}</span>`
            : r
              ? `<button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-undo-receipt="${esc(r.id)}">${iconSvg('undo', 12)}<span>${esc(t('card.receipt.undo'))}</span></button>`
              : ''
        }
      </div>
    </div>
  `;
}

function renderTakeoverCard(m) {
  const tk = (snapshot?.takeovers || []).find((x) => x.id === m.takeoverId);
  if (!tk) return '';
  const pending = tk.status === 'pending';
  const statusLabel = pending
    ? t('card.takeover.waiting')
    : tk.status === 'dismissed'
      ? t('card.takeover.dismissed')
      : t('card.takeover.completed');
  const statusCls = pending ? 'pending' : tk.status === 'dismissed' ? 'denied' : 'allowed';
  const shotUrl = tk.screenshotPath
    ? (typeof withEmbedTokenUrl === 'function' ? withEmbedTokenUrl : withTokenUrl)(
        `/api/artifact-embed?path=${encodeURIComponent(tk.screenshotPath)}`
      )
    : '';

  return `
    <div class="gb-approval-card gb-takeover-card ${statusCls}">
      <div class="gb-apr-head">
        <span class="gb-apr-title">${iconSvg('globe', 15)}<span>${esc(tk.title || t('card.takeover.signInNeeded'))}</span></span>
        <span class="gb-apr-status ${statusCls}">${iconSvg(pending ? 'alert' : 'check', 11)}<span>${esc(statusLabel)}</span></span>
      </div>
      <div class="gb-apr-body">
        ${pending && shotUrl ? `<div class="gb-takeover-shot"><img src="${esc(shotUrl)}" alt="Paused browser view for ${esc(tk.origin || tk.title)}" loading="lazy" /></div>` : ''}
        ${tk.origin ? `<div class="gb-apr-target">${esc(tk.origin)}</div>` : ''}
        ${tk.reason ? `<div class="gb-apr-reason" dir="auto">${esc(tk.reason)}</div>` : ''}
        ${
          pending
            ? `<div class="gb-apr-actions">
                <button type="button" class="gb-btn gb-btn-sm" data-watch-comp="${esc(tk.botId)}">${iconSvg('monitor', 12)}<span>${esc(t('card.takeover.openControl'))}</span></button>
                <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-resolve-tko="${esc(tk.id)}" data-tko-status="completed">${esc(t('card.takeover.doneContinue'))}</button>
                <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-resolve-tko="${esc(tk.id)}" data-tko-status="dismissed">${esc(t('card.takeover.dismiss'))}</button>
              </div>`
            : ''
        }
      </div>
    </div>
  `;
}

function renderQuestionCard(m) {
  const q = (snapshot?.questions || []).find((x) => x.id === m.questionId);
  const questionText = q?.question || m.text || t('card.question.quick');
  const pending = !q || q.status === 'pending';
  const options = q?.options || [];
  const bot = getBot(q?.botId || m.fromBotId);

  return `
    <div class="gb-approval-card question ${pending ? 'pending' : 'allowed'}">
      <div class="gb-apr-head">
        <span class="gb-apr-title">${iconSvg('sparkles', 14)}<span>${esc(bot ? t('card.question.botHasQuestion', { name: bot.name }) : t('card.question.quick'))}</span></span>
        <span class="gb-apr-status ${pending ? 'pending' : 'allowed'}">${esc(pending ? t('card.takeover.waiting') : t('card.question.answered'))}</span>
      </div>
      <div class="gb-apr-body">
        <div style="font-weight:500;color:var(--text-1)" dir="auto">${esc(questionText)}</div>
        ${q?.context ? `<div class="gb-apr-reason" dir="auto">${esc(q.context)}</div>` : ''}
        ${
          pending && q
            ? `
              ${
                options.length
                  ? `<div class="gb-apr-actions">
                      ${options
                        .map(
                          (opt) =>
                            `<button type="button" class="gb-btn gb-btn-sm" data-answer-q="${esc(q.id)}" data-q-val="${esc(opt)}">${esc(opt)}</button>`
                        )
                        .join('')}
                    </div>`
                  : ''
              }
              <form class="gb-select-row" data-q-form="${esc(q.id)}" style="margin-top:4px">
                <input type="text" class="gb-input" dir="auto" placeholder="${esc(t('card.question.placeholder'))}" aria-label="${esc(t('card.question.customAria'))}" />
                <button type="submit" class="gb-btn gb-btn-primary gb-btn-sm">${esc(t('card.question.reply'))}</button>
              </form>
            `
            : q?.answer
              ? `<div class="gb-apr-reason">${esc(t('card.question.youAnswered'))} <strong>${esc(q.answer)}</strong></div>`
              : ''
        }
      </div>
    </div>
  `;
}

function renderErrorEventCard(m) {
  const raw = String(m.text || t('chat.error.generic')).trim();
  const isRawCmd = /^Command failed:/i.test(raw);
  let summary = raw;
  let hasDetails = false;
  if (isRawCmd) {
    const jsonErr = /"error"\s*:\s*"([^"]+)"/.exec(raw);
    summary = jsonErr
      ? jsonErr[1]
      : /ANTIGRAVITY_LS_ADDRESS/i.test(raw)
        ? t('chat.error.lsUnavailable')
        : t('chat.error.couldNotStart');
    hasDetails = true;
  } else if (raw.length > 150 || raw.includes('\n')) {
    const firstLine = raw.split(/\r?\n/).find((l) => l.trim()) || raw;
    summary = firstLine.length > 140 ? `${firstLine.slice(0, 137)}…` : firstLine;
    hasDetails = true;
  }
  return `
    <div class="gb-error-card" role="alert">
      <div class="gb-error-head">
        <span class="gb-error-icon" aria-hidden="true">${iconSvg('alert', 14)}</span>
        <span class="gb-error-summary" dir="auto">${esc(summary)}</span>
      </div>
      ${
        hasDetails
          ? `<details class="gb-error-details">
              <summary>${esc(t('common.details'))}</summary>
              <pre class="gb-error-raw">${esc(raw.slice(0, 1600))}${raw.length > 1600 ? '\n…' : ''}</pre>
            </details>`
          : ''
      }
    </div>
  `;
}

function renderHandoffPeerLink(peerId, fallbackName = t('chat.handoff.teammate')) {
  const peer = peerId ? getBot(peerId) : null;
  const label = peer?.name || fallbackName || t('chat.handoff.teammate');
  if (!peer) return `<span class="gb-handoff-bot-pill is-static">${esc(label)}</span>`;
  return `<button type="button" class="gb-handoff-bot-link" data-jump-thread="${esc(peer.id)}">${mascotSvg(peer.mascot, peer.color, 15)}<span>${esc(label)}</span></button>`;
}

function renderHandoffSummaryLine(direction, items) {
  const outgoing = direction === 'outgoing';
  const verb = outgoing ? t('chat.handoff.sentTo') : t('chat.handoff.receivedFrom');
  const dirIcon = outgoing ? iconSvg('sendOut', 11) : iconSvg('inboxIn', 11);
  const seen = new Set();
  const peers = [];
  for (const m of items) {
    const peerId = outgoing ? m.toBotId : m.fromBotId;
    const key = peerId || m.id;
    if (seen.has(key)) continue;
    seen.add(key);
    peers.push(renderHandoffPeerLink(peerId, peerId || t('chat.handoff.teammate')));
  }
  return `
    <div class="gb-handoff-row ${outgoing ? 'is-outgoing' : 'is-incoming'}">
      <span class="gb-handoff-label">
        <span class="gb-handoff-dir-badge" aria-hidden="true">${dirIcon}</span>
        <span class="gb-handoff-verb">${esc(verb)}</span>
      </span>
      <span class="gb-handoff-peers">${peers.join('')}</span>
    </div>
  `;
}

function renderHandoffCard(m) {
  return renderHandoffGroup([m]);
}

function renderHandoffGroup(items) {
  if (!items || !items.length) return '';
  const outgoing = items.filter((m) => m.direction === 'outgoing');
  const incoming = items.filter((m) => m.direction !== 'outgoing');
  const rows = [];
  if (outgoing.length) rows.push(renderHandoffSummaryLine('outgoing', outgoing));
  if (incoming.length) rows.push(renderHandoffSummaryLine('incoming', incoming));
  return `<div class="gb-handoff-card ${rows.length > 1 ? 'is-group' : ''}">${rows.join('')}</div>`;
}

function renderTaskLinkCard(m) {
  const status = m.taskStatus || 'running';
  const pillCls = status === 'completed' ? 'succeeded' : status === 'failed' ? 'failed' : 'running';
  const statusLabel =
    status === 'completed'
      ? t('chat.task.status.completed')
      : status === 'failed'
        ? t('chat.task.status.failed')
        : status === 'running'
          ? t('chat.task.status.running')
          : status;
  return `
    <div class="gb-receipt-card">
      <div class="gb-receipt-left">
        <span class="gb-receipt-icon">${iconSvg('layers', 12)}</span>
        <div class="gb-receipt-text">
          <div style="display:flex;align-items:center;gap:6px">
            <span class="gb-receipt-summary">${esc(m.subthreadTitle || t('chat.task.background'))}</span>
            <span class="gb-run-pill ${pillCls}">${esc(statusLabel)}</span>
          </div>
          <span class="gb-receipt-detail">${esc(m.summary || m.text || '')}</span>
        </div>
      </div>
      <div class="gb-receipt-actions">
        ${m.subthreadId ? `<button type="button" class="gb-btn gb-btn-sm" data-select-thread="${esc(m.subthreadId)}">${esc(t('chat.task.open'))}</button>` : ''}
      </div>
    </div>
  `;
}

function renderStarterChips() {
  const options = snapshot?.onboardingOptions?.length ? snapshot.onboardingOptions : getJobOptions();
  return `
    <div class="gb-chat-starter">
      <div class="gb-starter-pills">
        ${options.map((o) => `<button type="button" class="gb-starter-pill" data-job-prompt="${esc(o.prompt)}">${esc(o.label)}</button>`).join('')}
      </div>
    </div>
  `;
}

// Find-in-Chat helpers
function openFindInChat() {
  ui.findOpen = true;
  if ($('chatFindBar')) $('chatFindBar').hidden = false;
  $('chatFindInput')?.focus();
  $('chatFindInput')?.select();
  runFindInChat();
}

function closeFindInChat() {
  ui.findOpen = false;
  ui.findQuery = '';
  ui.findMatches = [];
  ui.findIdx = 0;
  if ($('chatFindBar')) $('chatFindBar').hidden = true;
  if ($('chatFindInput')) $('chatFindInput').value = '';
  if ($('chatFindCount')) $('chatFindCount').textContent = '';
  renderTranscript();
}

function runFindInChat(step = 0) {
  const q = ($('chatFindInput')?.value || '').trim().toLowerCase();
  ui.findQuery = q;
  const cur = getSelected();
  if (!cur || !q) {
    ui.findMatches = [];
    ui.findIdx = 0;
    if ($('chatFindCount')) $('chatFindCount').textContent = '';
    renderTranscript();
    return;
  }
  const matches = (cur.item.messages || [])
    .filter(
      (m) =>
        (m.role === 'user' || m.role === 'bot' || m.role === 'assistant' || m.role === 'handoff') &&
        String(m.text || '')
          .toLowerCase()
          .includes(q)
    )
    .map((m) => m.id);
  ui.findMatches = matches;
  if (!matches.length) {
    ui.findIdx = 0;
    if ($('chatFindCount')) $('chatFindCount').textContent = t('chat.findCount', { current: 0, total: 0 });
    renderTranscript();
    return;
  }
  if (step !== 0) ui.findIdx = (ui.findIdx + step + matches.length) % matches.length;
  else if (ui.findIdx >= matches.length) ui.findIdx = 0;
  if ($('chatFindCount'))
    $('chatFindCount').textContent = t('chat.findCount', { current: ui.findIdx + 1, total: matches.length });
  renderTranscript();
  const targetId = matches[ui.findIdx];
  $('transcriptInner')
    ?.querySelector(`[data-msg-id="${CSS.escape(targetId)}"]`)
    ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function scrollTranscriptToBottom(scrollEl = $('transcriptScroll')) {
  if (!scrollEl) return;
  ui.transcriptStickToBottom = true;
  const apply = () => {
    if (!ui.transcriptStickToBottom || ui.findQuery) return;
    ui.programmaticScroll = true;
    scrollEl.scrollTop = scrollEl.scrollHeight;
    ui.lastTranscriptScrollTop = scrollEl.scrollTop;
    const jumpBtn = $('btnJumpLatest');
    if (jumpBtn) jumpBtn.hidden = true;
    queueMicrotask(() => {
      ui.programmaticScroll = false;
    });
  };
  apply();
  if (typeof window.requestAnimationFrame === 'function') {
    if (ui.scrollBottomRaf) window.cancelAnimationFrame(ui.scrollBottomRaf);
    ui.scrollBottomRaf = window.requestAnimationFrame(() => {
      ui.scrollBottomRaf = 0;
      apply();
      // Second frame covers flex/font/hidden-to-visible reflow inside webviews
      window.requestAnimationFrame(apply);
    });
  }
}

function renderTranscript(forceScroll = false) {
  const cur = getSelected();
  if (!cur) return;
  const innerEl = $('transcriptInner');
  const scrollEl = $('transcriptScroll');
  const { type, item } = cur;
  const threadChanged = ui.lastTranscriptThreadId !== item.id;
  const shouldForceScroll = Boolean(forceScroll || threadChanged);
  if (!shouldForceScroll && innerEl) {
    const activeEl = document.activeElement;
    if (activeEl && innerEl.contains(activeEl) && /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName)) {
      ui.pendingTranscriptRender = true;
      return;
    }
    const sel = window.getSelection ? window.getSelection() : null;
    if (sel && !sel.isCollapsed && sel.anchorNode && innerEl.contains(sel.anchorNode)) {
      ui.pendingTranscriptRender = true;
      return;
    }
  }
  ui.pendingTranscriptRender = false;
  const nearBottom =
    shouldForceScroll ||
    ui.transcriptStickToBottom ||
    scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight < 90;
  const ownerBot = cur.bot || (type === 'bot' ? item : null);
  const msgs = item.messages || [];

  const aprSnap = (snapshot?.approvals || []).filter((a) => a.botId === ownerBot?.id || a.threadId === item.id);
  const tkoSnap = (snapshot?.takeovers || []).filter((t) => t.botId === ownerBot?.id || t.threadId === item.id);
  const qSnap = (snapshot?.questions || []).filter((q) => q.threadId === item.id || q.botId === ownerBot?.id);
  const rcptSnap = (snapshot?.receipts || []).filter((r) => r.botId === ownerBot?.id || r.threadId === item.id);
  const anchor = ui.unreadAnchor?.threadId === item.id ? ui.unreadAnchor : null;
  const relBots = (type === 'group' ? (item.memberIds || []).map(getBot) : [ownerBot]).filter(Boolean);
  const sig = JSON.stringify([
    typeof getLanguage === 'function' ? getLanguage() : 'en',
    item.id,
    msgs,
    aprSnap.map((a) => [a.id, a.status, a.decision, a.savedRuleId]),
    tkoSnap.map((t) => [t.id, t.status, t.screenshotPath]),
    qSnap.map((q) => [q.id, q.status, q.answer]),
    rcptSnap.map((r) => [r.id, r.undone]),
    relBots.map((b) => [
      b.id,
      b.status,
      b.statusText,
      b.computer?.mode,
      b.computer?.currentUrl,
      b.computer?.lastScreenPath
    ]),
    item.computerOverride || '',
    [...ui.expandedAct],
    anchor,
    ui.findQuery || '',
    ui.findIdx || 0,
    Boolean(ownerBot?.onboardingDismissed),
    Boolean(ownerBot?.instructions)
  ]);
  if (ui.lastTranscriptSig === sig) {
    if (shouldForceScroll && !ui.findQuery) scrollTranscriptToBottom(scrollEl);
    return;
  }
  ui.lastTranscriptSig = sig;
  ui.lastTranscriptThreadId = item.id;

  let dividerIdx = -1;
  if (anchor) {
    if (anchor.afterMsgId) {
      const foundIdx = msgs.findIndex((m) => m.id === anchor.afterMsgId);
      if (foundIdx >= 0 && foundIdx < msgs.length - 1) dividerIdx = foundIdx + 1;
    } else if (
      typeof anchor.fallbackIndex === 'number' &&
      anchor.fallbackIndex > 0 &&
      anchor.fallbackIndex < msgs.length
    ) {
      dividerIdx = anchor.fallbackIndex;
    }
  }

  const findSet = new Set(ui.findMatches || []);
  const activeFindId = ui.findMatches?.[ui.findIdx] || null;
  const isTextMsg = (m) => m && (m.role === 'user' || m.role === 'bot' || m.role === 'assistant');
  const senderKey = (m) => (m?.role === 'user' ? 'user' : `bot:${m?.fromBotId || ownerBot?.id || ''}`);

  const isSilentHandoffDoneActivity = (msg, msgIdx) => {
    if (!msg || msg.role !== 'activity') return false;
    const st = msg.activity?.state;
    if (st !== 'done') return false;
    if (msg.activity?.trigger === 'handoff_reply' || msg.activity?.trigger === 'handoff') return true;
    const prevMsg = msgIdx > 0 ? msgs[msgIdx - 1] : null;
    if (prevMsg && prevMsg.role === 'handoff' && prevMsg.direction === 'incoming') return true;
    return false;
  };

  // Only show the live Computer viewport chip once per Bot (on its latest working activity card)
  const latestWorkingActByBot = new Map();
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    if (m?.role === 'activity' && m.activity?.state === 'working') {
      const bKey = m.fromBotId || ownerBot?.id || '_';
      latestWorkingActByBot.set(bKey, m.id);
    }
  }

  let html = '';
  let lastDay = '';

  for (let idx = 0; idx < msgs.length; idx++) {
    const m = msgs[idx];
    if (isSilentHandoffDoneActivity(m, idx)) continue;
    if (idx === dividerIdx) html += `<div class="gb-unread-divider"><span>${esc(t('chat.newMessages'))}</span></div>`;
    const dk = m.timestamp ? new Date(m.timestamp).toDateString() : '';
    const newDay = Boolean(dk && dk !== lastDay);
    if (newDay) {
      html += `<div class="gb-date-divider">${esc(dayLabel(m.timestamp))}</div>`;
      lastDay = dk;
    }

    if (m.role === 'activity') {
      const bKey = m.fromBotId || ownerBot?.id || '_';
      html += renderActivityRow(m, { allowCompChip: latestWorkingActByBot.get(bKey) === m.id });
      continue;
    }
    if (m.role === 'approval') {
      html += renderApprovalCard(m);
      continue;
    }
    if (m.role === 'takeover') {
      html += renderTakeoverCard(m);
      continue;
    }
    if (m.role === 'question') {
      html += renderQuestionCard(m);
      continue;
    }
    if (m.role === 'task_link') {
      html += renderTaskLinkCard(m);
      continue;
    }
    if (m.role === 'receipt') {
      html += renderReceiptCard(m);
      continue;
    }
    if (m.role === 'handoff') {
      const batch = [m];
      while (idx + 1 < msgs.length) {
        const nxt = msgs[idx + 1];
        if (!nxt || idx + 1 === dividerIdx) break;
        if (isSilentHandoffDoneActivity(nxt, idx + 1)) {
          idx++;
          continue;
        }
        if (nxt.role !== 'handoff') break;
        const ndk = nxt.timestamp ? new Date(nxt.timestamp).toDateString() : '';
        if (ndk && ndk !== lastDay) break;
        batch.push(nxt);
        idx++;
      }
      html += renderHandoffGroup(batch);
      continue;
    }
    if (m.role === 'event') {
      if (m.kind === 'error') {
        html += renderErrorEventCard(m);
      } else {
        html += `<div class="gb-event-pill">${esc(m.text)}</div>`;
      }
      continue;
    }

    const prev = idx > 0 ? msgs[idx - 1] : null;
    const next = idx < msgs.length - 1 ? msgs[idx + 1] : null;
    const samePrev = !newDay && idx !== dividerIdx && isTextMsg(prev) && senderKey(prev) === senderKey(m);
    const sameNext =
      isTextMsg(next) &&
      senderKey(next) === senderKey(m) &&
      (!next.timestamp || new Date(next.timestamp).toDateString() === dk);

    const isUser = m.role === 'user';
    const sender = !isUser ? getBot(m.fromBotId) || ownerBot : null;
    const quoted = m.replyToId ? msgs.find((x) => x.id === m.replyToId) : null;
    const reactions = Array.isArray(m.reactions) ? m.reactions : [];
    const hitCls = m.id === activeFindId ? 'find-current' : findSet.has(m.id) ? 'find-hit' : '';
    const joinCls = `${samePrev ? 'joined-prev' : ''} ${sameNext ? 'joined-next' : ''}`.trim();

    html += `
      <div class="gb-msg ${isUser ? 'gb-msg-user' : 'gb-msg-bot'} ${joinCls} ${hitCls}" data-msg-id="${esc(m.id)}">
        ${!isUser && type === 'group' && sender ? (samePrev ? '<span style="width:28px;flex-shrink:0"></span>' : renderAvatar(sender, 'bot', 28)) : ''}
        <div class="gb-msg-col">
          ${!isUser && type === 'group' && sender && !samePrev ? `<div class="gb-msg-sender" style="--sender-color:${safeCssColor(sender.color, 'var(--text-2)')}">${esc(sender.name)}</div>` : ''}
          ${quoted ? `<div class="gb-reply-quote" dir="auto">${esc(stripMd(quoted.text).slice(0, 80))}</div>` : ''}
          <div class="gb-bubble gb-md" dir="auto">${renderMd(m.text)}</div>
          ${
            reactions.length
              ? `<div class="gb-reactions">${reactions
                  .map(
                    (em) =>
                      `<button type="button" class="gb-react-pill" data-react-msg="${esc(m.id)}" data-emoji="${esc(em)}" aria-label="${esc(t('chat.toggleReactionAria', { emoji: em }))}">${esc(em)}</button>`
                  )
                  .join('')}</div>`
              : ''
          }
        </div>
        <div class="gb-msg-actions">
          <button type="button" class="gb-ma-btn" data-react-msg="${esc(m.id)}" data-emoji="👍" title="${esc(t('chat.reactTitle'))}" aria-label="${esc(t('chat.reactAria'))}">👍</button>
          <button type="button" class="gb-ma-btn" data-reply-msg="${esc(m.id)}" title="${esc(t('chat.reply'))}" aria-label="${esc(t('chat.replyAria'))}">${iconSvg('reply', 13)}</button>
          <button type="button" class="gb-ma-btn" data-copy-msg="${esc(m.id)}" title="${esc(t('common.copy'))}" aria-label="${esc(t('chat.copyAria'))}">${iconSvg('copy', 13)}</button>
          <button type="button" class="gb-ma-btn danger" data-del-msg="${esc(m.id)}" title="${esc(t('common.delete'))}" aria-label="${esc(t('chat.deleteAria'))}">${iconSvg('trash', 13)}</button>
        </div>
      </div>
    `;
  }

  if (ownerBot && type !== 'group' && !hasWorkingActivity(item)) {
    if (isBotActivelyUsingComputer(ownerBot, { overrideMode: item.computerOverride })) {
      html += renderComputerRunChip(ownerBot, { overrideMode: item.computerOverride, compact: true });
    }
  }

  if (type === 'bot' && !item.onboardingDismissed && !item.instructions && !msgs.some((m) => m.role === 'user')) {
    html += renderStarterChips();
  }

  $('transcriptInner').innerHTML = html;
  if (nearBottom && !ui.findQuery) {
    scrollTranscriptToBottom(scrollEl);
  }
}

function renderComposerChips() {
  const cur = getSelected();
  const chips = [];
  if (cur && cur.type !== 'group' && cur.item.computerOverride) {
    const owner = cur.bot || cur.item;
    const modeName = friendlyComputerMode(cur.item.computerOverride);
    if (cur.item.computerOverride === 'off') {
      chips.push(
        `<span class="gb-chip">${iconSvg('monitor', 11)}<span class="gb-chip-text">${esc(t('chat.chip.computerOff'))}</span><button type="button" class="gb-chip-rm" data-clear-comp-override="1" aria-label="${esc(t('chat.chip.followComputerAria'))}">${iconSvg('close', 10)}</button></span>`
      );
    } else {
      chips.push(
        `<span class="gb-chip gb-chip-split"><button type="button" class="gb-chip-main" data-watch-comp="${esc(owner.id)}" title="${esc(t('chat.chip.openComputerTitle', { name: owner.name }))}">${iconSvg('monitor', 11)}<span class="gb-chip-text">${esc(modeName)}</span></button><button type="button" class="gb-chip-rm" data-clear-comp-override="1" aria-label="${esc(t('chat.chip.followComputerAria'))}">${iconSvg('close', 10)}</button></span>`
      );
    }
  }
  if (ui.skillSlug) {
    const sk = (snapshot?.skills || []).find((s) => s.slug === ui.skillSlug);
    chips.push(
      `<span class="gb-chip">${iconSvg('sparkles', 11)}<span class="gb-chip-text">${esc(sk?.title || ui.skillSlug)}</span><button type="button" class="gb-chip-rm" data-clear-skill="1" aria-label="${esc(t('chat.chip.removeSkillAria'))}">${iconSvg('close', 10)}</button></span>`
    );
  }
  if (ui.replyToId && cur) {
    const q = (cur.item.messages || []).find((m) => m.id === ui.replyToId);
    if (q) {
      chips.push(
        `<span class="gb-chip">${iconSvg('reply', 11)}<span class="gb-chip-text">${esc(stripMd(q.text).slice(0, 36))}</span><button type="button" class="gb-chip-rm" data-clear-reply="1" aria-label="${esc(t('chat.chip.clearReplyAria'))}">${iconSvg('close', 10)}</button></span>`
      );
    }
  }
  const el = $('composerChips');
  el.innerHTML = chips.join('');
  el.hidden = chips.length === 0;
  renderComposerQueue();
  syncComposerModelSelect();
}

function hasWorkingActivity(thread) {
  return Boolean((thread?.messages || []).some((m) => m.role === 'activity' && m.activity?.state === 'working'));
}

function isThreadWorkingNow(cur = getSelected()) {
  if (!cur) return false;
  if (cur.type === 'group') {
    return hasWorkingActivity(cur.item);
  }
  if (cur.type === 'subthread') {
    return hasWorkingActivity(cur.item);
  }
  const b = cur.bot || cur.item;
  if (hasWorkingActivity(b)) return true;
  if (b.status !== 'working') return false;
  // If another subthread or group room of this Bot owns the active working card, keep direct chat unblocked
  const busyElsewhere =
    (b.subthreads || []).some(hasWorkingActivity) ||
    getGroups().some((g) => (g.memberIds || []).includes(b.id) && hasWorkingActivity(g));
  if (busyElsewhere) return false;
  // If this thread already has activity cards and every single one finished ('done'/'failed'), treat it as finished
  const acts = (b.messages || []).filter((m) => m.role === 'activity');
  if (acts.length > 0 && acts.every((m) => m.activity?.state && m.activity.state !== 'working')) {
    return false;
  }
  return true;
}

function isThreadBusy(cur = getSelected()) {
  if (!cur) return false;
  if (cur.type === 'group') {
    const groupApr = (snapshot?.approvals || []).some((a) => a.status === 'pending' && a.threadId === cur.item.id);
    return groupApr || isThreadWorkingNow(cur);
  }
  if (cur.type === 'subthread') {
    const subApr = (snapshot?.approvals || []).some((a) => a.status === 'pending' && a.threadId === cur.item.id);
    return subApr || isThreadWorkingNow(cur);
  }
  const b = cur.bot || cur.item;
  return isThreadWorkingNow(cur) || pendingApprovalsForBot(b.id).length > 0;
}

function syncComposerModelSelect() {
  const cur = getSelected();
  if (!cur) return;
  const activeId = getEffectiveModelForThread(cur);
  if ($('modelPickLabel')) $('modelPickLabel').textContent = friendlyModelLabel(activeId);
  renderModelMenu(cur);
}

function renderComposerQueue() {
  const el = $('composerQueue');
  const cur = getSelected();
  if (!el || !cur) return;
  const list = ui.chatQueue?.[cur.item.id] || [];
  if (!list.length) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }
  el.hidden = false;
  el.innerHTML = list
    .map(
      (q, idx) => `
        <div class="gb-queue-row">
          <span class="gb-queue-text">${esc(t('chat.queue.upNext', { text: q.text }))}</span>
          <div class="gb-queue-actions">
            <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-queue-now="${idx}">${esc(t('chat.queue.sendNow'))}</button>
            <button type="button" class="gb-mini-btn" data-queue-rm="${idx}" aria-label="${esc(t('chat.queue.removeAria'))}">${iconSvg('close', 12)}</button>
          </div>
        </div>
      `
    )
    .join('');
}

function updateMentions() {
  const ta = $('composerInput');
  const before = ta.value.slice(0, ta.selectionStart ?? ta.value.length);

  const skMatch = /^\/([a-z0-9_-]*)$/i.exec(before);
  if (skMatch && (snapshot?.skills || []).length) {
    const sq = skMatch[1].toLowerCase();
    const skills = (snapshot.skills || []).filter(
      (s) => !sq || s.slug.toLowerCase().includes(sq) || s.title.toLowerCase().includes(sq)
    );
    if (skills.length) {
      ui.mentionItems = skills.map((s) => ({ kind: 'skill', skill: s }));
      ui.mentionIdx = 0;
      const el = $('mentionPicker');
      el.hidden = false;
      el.innerHTML = skills
        .map(
          (s, i) =>
            `<button type="button" class="gb-picker-item ${i === 0 ? 'selected' : ''}" data-mention-i="${i}"><span style="font-weight:600">${esc(s.title)}</span><span style="color:var(--text-3);font-size:12px">/${esc(s.slug)}</span></button>`
        )
        .join('');
      return;
    }
  }

  const m = /(?:^|\s)@([a-z0-9_-]*)$/i.exec(before);
  if (!m) {
    $('mentionPicker').hidden = true;
    ui.mentionItems = [];
    return;
  }
  const q = m[1].toLowerCase();
  const cur = getSelected();
  const list = (
    cur?.type === 'group'
      ? cur.item.memberIds.map(getBot).filter(Boolean)
      : getBots().filter((b) => !b.hidden && b.id !== cur?.item?.id)
  ).filter((b) => !q || b.name.toLowerCase().includes(q) || b.id.toLowerCase().includes(q));
  const items = [];
  if (cur?.type === 'group' && (!q || 'everyone'.startsWith(q))) {
    items.push({ kind: 'everyone' });
  }
  for (const b of list) items.push({ kind: 'bot', bot: b });
  if (!items.length) {
    $('mentionPicker').hidden = true;
    ui.mentionItems = [];
    return;
  }
  ui.mentionItems = items;
  ui.mentionIdx = 0;
  const el = $('mentionPicker');
  el.hidden = false;
  el.innerHTML = items
    .map((entry, i) =>
      entry.kind === 'everyone'
        ? `<button type="button" class="gb-picker-item ${i === 0 ? 'selected' : ''}" data-mention-i="${i}">${iconSvg('layers', 16)}<span>@everyone</span><span style="color:var(--text-3);font-size:12px">${esc(t('chat.mention.allInGroup'))}</span></button>`
        : `<button type="button" class="gb-picker-item ${i === 0 ? 'selected' : ''}" data-mention-i="${i}">${mascotSvg(entry.bot.mascot, entry.bot.color, 18)}<span>@${esc(entry.bot.name)}</span></button>`
    )
    .join('');
}

function insertMention(i) {
  const entry = ui.mentionItems[i];
  if (!entry) return;
  const ta = $('composerInput');
  if (entry.kind === 'skill') {
    ui.skillSlug = entry.skill.slug;
    ta.value = ta.value.replace(/^\/[a-z0-9_-]*\s*/i, '');
    $('mentionPicker').hidden = true;
    ui.mentionItems = [];
    renderComposerChips();
    autosize();
    updateSendBtn();
    ta.focus();
    return;
  }
  if (entry.kind === 'everyone') {
    const pos = ta.selectionStart ?? ta.value.length;
    const before = ta.value.slice(0, pos).replace(/@[a-z0-9_-]*$/i, '@everyone ');
    ta.value = before + ta.value.slice(pos);
    ta.setSelectionRange(before.length, before.length);
    $('mentionPicker').hidden = true;
    ui.mentionItems = [];
    updateSendBtn();
    ta.focus();
    return;
  }
  const b = entry.bot;
  if (!b) return;
  const pos = ta.selectionStart ?? ta.value.length;
  const before = ta.value.slice(0, pos).replace(/@[a-z0-9_-]*$/i, `@${b.name} `);
  ta.value = before + ta.value.slice(pos);
  ta.setSelectionRange(before.length, before.length);
  $('mentionPicker').hidden = true;
  ui.mentionItems = [];
  updateSendBtn();
  ta.focus();
}

function autosize() {
  const ta = $('composerInput');
  if (!ta) return;
  if (!window.CSS?.supports?.('field-sizing', 'content')) {
    ta.style.height = '24px';
    if (ta.value) ta.style.height = `${Math.min(168, ta.scrollHeight)}px`;
  }
  const isMulti = ta.value.includes('\n') || ta.scrollHeight > 44;
  $('composerForm')?.classList.toggle('multiline', isMulti);
}

function updateSendBtn() {
  const ta = $('composerInput');
  if (ta && $('btnSend')) $('btnSend').disabled = !ta.value.trim();
}

async function sendText(rawText, { forceNow = false } = {}) {
  const cur = getSelected();
  const text = String(rawText || '').trim();
  if (!cur || !text) return;

  const replyToId = ui.replyToId;
  const skillSlug = ui.skillSlug || null;
  const modelOverride = getEffectiveModelForThread(cur);
  ui.replyToId = null;
  ui.skillSlug = null;
  if (ui.drafts?.[cur.item.id]) {
    delete ui.drafts[cur.item.id];
    savePref('drafts', ui.drafts);
  }
  if (ui.unreadAnchor?.threadId === cur.item.id) ui.unreadAnchor = null;
  $('composerInput').value = '';
  autosize();
  renderComposerChips();
  updateSendBtn();

  const targetThreadId = cur.item.id;
  if (!forceNow && !ui.sending && isThreadBusy(cur)) {
    try {
      applySnapshot(await api('/api/bootstrap?sync=1'));
    } catch {
      // fall back to current snapshot if live sync refresh fails
    }
  }
  const freshCur = resolveThreadById(targetThreadId) || cur;

  if (!forceNow && (ui.sending || isThreadBusy(freshCur))) {
    ui.chatQueue = ui.chatQueue || {};
    ui.chatQueue[targetThreadId] = ui.chatQueue[targetThreadId] || [];
    ui.chatQueue[targetThreadId].push({ text, replyToId, skillSlug, modelOverride });
    renderComposerQueue();
    showToast(t('toast.queued'));
    $('composerInput')?.focus();
    return;
  }

  const hubConversationId = window.sidecar?.conversationId || null;
  ui.sending = true;
  try {
    await api('/api/chat/send', {
      threadId: targetThreadId,
      text,
      replyToId,
      skillSlug,
      modelOverride,
      hubConversationId
    });
    renderTranscript(true);
  } catch (err) {
    $('composerInput').value = text;
    ui.skillSlug = skillSlug;
    renderComposerChips();
    showToast(err.message);
  } finally {
    ui.sending = false;
    updateSendBtn();
    $('composerInput')?.focus();
    drainChatQueues().catch(() => {});
  }
}

async function sendQueuedNow(idx) {
  const cur = getSelected();
  if (!cur) return;
  const threadId = cur.item.id;
  const list = ui.chatQueue?.[threadId] || [];
  const picked = list[idx];
  if (!picked) return;
  list.splice(idx, 1);
  renderComposerQueue();
  ui.sending = true;
  try {
    if (isThreadBusy(cur)) await api('/api/chat/stop', { threadId });
    await api('/api/chat/send', {
      threadId,
      text: picked.text,
      replyToId: picked.replyToId || null,
      skillSlug: picked.skillSlug || null,
      modelOverride: picked.modelOverride || null,
      hubConversationId: window.sidecar?.conversationId || null
    });
    renderTranscript(true);
  } catch (err) {
    ui.chatQueue[threadId] = ui.chatQueue[threadId] || [];
    ui.chatQueue[threadId].unshift(picked);
    renderComposerQueue();
    showToast(err.message);
  } finally {
    ui.sending = false;
    drainChatQueues().catch(() => {});
  }
}

async function drainChatQueues() {
  if (ui.sending || !ui.chatQueue) return;
  for (const [threadId, list] of Object.entries(ui.chatQueue)) {
    if (!Array.isArray(list) || !list.length) continue;
    const target = resolveThreadById(threadId);
    if (!target || isThreadBusy(target)) continue;
    const batch = list.splice(0, list.length);
    renderComposerQueue();
    const mergedText = batch.map((b) => b.text).join('\n\n');
    const first = batch[0];
    ui.sending = true;
    try {
      await api('/api/chat/send', {
        threadId,
        text: mergedText,
        replyToId: first.replyToId || null,
        skillSlug: first.skillSlug || null,
        modelOverride: first.modelOverride || null,
        hubConversationId: window.sidecar?.conversationId || null
      });
      if (getSelected()?.item?.id === threadId) renderTranscript(true);
    } catch (err) {
      ui.chatQueue[threadId] = ui.chatQueue[threadId] || [];
      ui.chatQueue[threadId].unshift(...batch);
      renderComposerQueue();
      showToast(err.message);
    } finally {
      ui.sending = false;
      const hasMoreReady = Object.entries(ui.chatQueue || {}).some(([tid, q]) => {
        if (!Array.isArray(q) || !q.length) return false;
        const ref = resolveThreadById(tid);
        return Boolean(ref && !isThreadBusy(ref));
      });
      if (hasMoreReady) queueMicrotask(() => drainChatQueues().catch(() => {}));
    }
    break;
  }
}
