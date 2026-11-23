// Active conversation header, transcript rendering, onboarding card, approvals, and composer.

const JOB_OPTIONS = [
  { key: 'A', label: 'Work & projects', prompt: 'Mostly help me with work & projects.' },
  { key: 'B', label: 'Writing & research', prompt: 'Mostly help me with writing & research.' },
  { key: 'C', label: 'Coding & reviews', prompt: 'Mostly help me with coding & reviews.' },
  { key: 'D', label: 'Life admin & follow-ups', prompt: 'Mostly help me with life admin & follow-ups.' }
];

function renderChatHead() {
  const cur = getSelected();
  if (!cur) return;
  const { type, item } = cur;
  const ownerBot = cur.bot || (type === 'bot' ? item : null);
  $('chatHeadAvatar').innerHTML = renderAvatar(ownerBot || item, type === 'subthread' ? 'bot' : type, 32);
  $('chatHeadName').textContent = type === 'subthread' ? item.title : item.name;
  const subEl = $('chatHeadSub');
  subEl.className = 'gb-head-sub';

  const pinBtn = $('btnHeadPin');
  const editBtn = $('btnHeadEdit');
  const newThreadBtn = $('btnHeadNewThread');

  if (type === 'group') {
    const names = (item.memberIds || []).map((id) => getBot(id)?.name).filter(Boolean);
    const modeTag =
      item.responderMode === 'lead'
        ? 'Lead'
        : item.responderMode === 'mentions'
          ? '@Mentions'
          : item.responderMode === 'everyone'
            ? 'Everyone'
            : 'Smart';
    subEl.textContent = `${modeTag} · ${names.join(', ')}`;
    if (pinBtn) {
      pinBtn.hidden = false;
      pinBtn.classList.toggle('pinned-on', Boolean(item.pinned));
      pinBtn.title = item.pinned ? 'Unpin group' : 'Pin & highlight group';
      pinBtn.innerHTML = iconSvg(item.pinned ? 'pinFilled' : 'pin', 16);
    }
    if (editBtn) editBtn.hidden = true;
    if (newThreadBtn) newThreadBtn.hidden = true;
  } else if (type === 'subthread' && ownerBot) {
    subEl.textContent = `${ownerBot.name} · ${item.kind === 'task' ? 'Task thread' : 'Topic thread'}`;
    if (pinBtn) pinBtn.hidden = true;
    if (editBtn) editBtn.hidden = false;
    if (newThreadBtn) newThreadBtn.hidden = false;
  } else {
    const pending = pendingApprovalsForBot(item.id).length;
    const sec = item.sectionId ? getSection(item.sectionId) : null;
    if (pending) {
      subEl.textContent = 'Needs your OK';
      subEl.classList.add('attention');
    } else if (item.status === 'working') {
      subEl.textContent = item.statusText || 'Working…';
      subEl.classList.add('working');
    } else {
      const parts = [item.label || (item.instructions ? 'Ready' : 'New Bot')];
      if (sec) parts.push(sec.name);
      if (item.subthreads?.length) parts.push(`${item.subthreads.length} thread${item.subthreads.length === 1 ? '' : 's'}`);
      subEl.textContent = parts.join(' · ');
    }
    if (pinBtn) {
      pinBtn.hidden = false;
      pinBtn.style.setProperty('--av-color', item.color || '#3B82F6');
      pinBtn.classList.toggle('pinned-on', Boolean(item.pinned));
      pinBtn.title = item.pinned ? 'Unpin Bot' : 'Pin & highlight Bot';
      pinBtn.innerHTML = iconSvg(item.pinned ? 'pinFilled' : 'pin', 16);
    }
    if (editBtn) editBtn.hidden = false;
    if (newThreadBtn) newThreadBtn.hidden = false;
  }

  const hasSkills = (snapshot?.skills || []).length > 0;
  const displayTarget = type === 'subthread' && ownerBot ? `${ownerBot.name} (${item.title})` : item.name;
  $('composerInput').placeholder =
    type === 'group'
      ? `Message ${item.name}… (@mention a Bot${hasSkills ? ', / for Skills' : ''})`
      : `Message ${displayTarget}…${hasSkills ? ' (/ for Skills)' : ''}`;

  const stopBtn = $('btnStopTurn');
  if (stopBtn) {
    const canStop =
      type === 'group'
        ? (item.memberIds || []).some((id) => {
            const mb = getBot(id);
            return mb && (mb.status === 'working' || pendingApprovalsForBot(id).length > 0);
          })
        : (ownerBot?.status === 'working' || pendingApprovalsForBot(ownerBot?.id || item.id).length > 0);
    stopBtn.hidden = !canStop;
  }
}

function renderActivityRow(m) {
  const act = m.activity || {};
  const working = act.state === 'working';
  const failed = act.state === 'failed';
  const steps = act.steps || [];
  const open = ui.expandedAct.has(m.id);
  const label = working
    ? 'Working…'
    : failed
      ? 'Stopped'
      : `Worked for ${durationText(act.startedAt || m.timestamp, act.finishedAt)}`;
  const latest = steps.length ? steps[steps.length - 1].label : '';
  return `
    <div class="gb-activity-card">
      <button type="button" class="gb-act-head" data-toggle-act="${esc(m.id)}" aria-expanded="${open}">
        <span class="gb-act-left">
          ${working ? '<span class="gb-spinner"></span>' : iconSvg(failed ? 'alert' : 'check', 13)}
          <span class="gb-act-summary">${esc(label)}</span>
          ${latest ? `<span class="gb-act-latest">${esc(latest)}</span>` : ''}
        </span>
        <span>${iconSvg(open ? 'chevronDown' : 'chevronRight', 13)}</span>
      </button>
      ${
        open
          ? `<div class="gb-act-steps">${
              steps.length
                ? steps.map((s) => `<div class="gb-act-step">${iconSvg('dot', 10)}<span>${esc(s.label)}</span></div>`).join('')
                : `<div class="gb-act-step"><span>${working ? 'Starting…' : 'No tool steps recorded.'}</span></div>`
            }</div>`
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
    ? 'Needs your OK'
    : a.status === 'allowed'
      ? a.decision === 'always' ? 'Always allowed' : 'Allowed'
      : a.status === 'denied' ? 'Denied' : 'Expired';

  return `
    <div class="gb-approval-card ${a.status}">
      <div class="gb-apr-head">
        <span class="gb-apr-title">${iconSvg('shield', 14)}<span>${esc(a.title)}</span></span>
        <span class="gb-apr-status ${a.status}">${esc(statusText)}</span>
      </div>
      <div class="gb-apr-body">
        ${a.warnings?.length ? `<div class="gb-apr-warnings">${a.warnings.map((w) => `<span class="gb-apr-warn">${esc(w)}</span>`).join('')}</div>` : ''}
        ${a.target ? `<div class="gb-apr-target">${esc(a.target)}</div>` : ''}
        ${a.reason ? `<div class="gb-apr-reason">${esc(a.reason)}</div>` : ''}
        ${
          pending
            ? `<div class="gb-apr-actions">
                <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-apr="${esc(a.id)}" data-choice="once">Allow once</button>
                ${a.canAlwaysAllow ? `<button type="button" class="gb-btn gb-btn-sm" data-apr="${esc(a.id)}" data-choice="always">Always allow</button>` : ''}
                <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-apr="${esc(a.id)}" data-choice="deny">Deny</button>
              </div>`
            : a.status === 'expired' && a.canAlwaysAllow && !a.savedRuleId
              ? `<div class="gb-apr-actions"><button type="button" class="gb-btn gb-btn-sm" data-apr="${esc(a.id)}" data-choice="always">Always allow next time</button></div>`
              : a.savedRuleId
                ? `<div class="gb-apr-reason">Rule saved — <a href="#" data-edit-rules="1">manage in Settings</a></div>`
                : ''
        }
      </div>
    </div>
  `;
}

function renderReceiptCard(m) {
  const r = (snapshot?.receipts || []).find((x) => x.id === m.receiptId);
  const summary = r?.summary || m.text || 'Configuration updated';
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
        ${
          !undone && rt
            ? `<button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-open-rt="${esc(rt.id)}">View</button>
               <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-rt-toggle="${esc(rt.id)}" data-on="${rt.enabled ? '1' : '0'}">${rt.enabled ? 'Pause' : 'Resume'}</button>`
            : ''
        }
        ${
          undone
            ? `<span class="gb-tpl-tag">Undone</span>`
            : r
              ? `<button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-undo-receipt="${esc(r.id)}">${iconSvg('undo', 12)}<span>Undo</span></button>`
              : ''
        }
      </div>
    </div>
  `;
}

function renderQuestionCard(m) {
  const q = (snapshot?.questions || []).find((x) => x.id === m.questionId);
  const questionText = q?.question || m.text || 'Question';
  const pending = !q || q.status === 'pending';
  const options = q?.options || [];
  const bot = getBot(q?.botId || m.fromBotId);

  return `
    <div class="gb-approval-card ${pending ? 'pending' : 'allowed'}">
      <div class="gb-apr-head">
        <span class="gb-apr-title">${iconSvg('sparkles', 14)}<span>${esc(bot ? `${bot.name} asks:` : 'Question')}</span></span>
        <span class="gb-apr-status ${pending ? 'pending' : 'allowed'}">${pending ? 'Waiting for answer' : 'Answered'}</span>
      </div>
      <div class="gb-apr-body">
        <div style="font-weight:500;color:var(--text-1)">${esc(questionText)}</div>
        ${q?.context ? `<div class="gb-apr-reason">${esc(q.context)}</div>` : ''}
        ${
          pending && q
            ? `
              ${
                options.length
                  ? `<div class="gb-apr-actions">
                      ${options
                        .map(
                          (opt) => `<button type="button" class="gb-btn gb-btn-sm" data-answer-q="${esc(q.id)}" data-q-val="${esc(opt)}">${esc(opt)}</button>`
                        )
                        .join('')}
                    </div>`
                  : ''
              }
              <form class="gb-select-row" data-q-form="${esc(q.id)}" style="margin-top:6px">
                <input type="text" class="gb-input" placeholder="Or type a custom answer…" aria-label="Custom answer" />
                <button type="submit" class="gb-btn gb-btn-primary gb-btn-sm">Reply</button>
              </form>
            `
            : q?.answer
              ? `<div class="gb-apr-reason">Answered: <strong>${esc(q.answer)}</strong></div>`
              : ''
        }
      </div>
    </div>
  `;
}

function renderTaskLinkCard(m) {
  const status = m.taskStatus || 'running';
  const pillCls = status === 'completed' ? 'succeeded' : status === 'failed' ? 'failed' : 'running';
  return `
    <div class="gb-receipt-card">
      <div class="gb-receipt-left">
        <span class="gb-receipt-icon">${iconSvg('layers', 12)}</span>
        <div class="gb-receipt-text">
          <div style="display:flex;align-items:center;gap:6px">
            <span class="gb-receipt-summary">${esc(m.subthreadTitle || 'Delegated task')}</span>
            <span class="gb-run-pill ${pillCls}">${esc(status)}</span>
          </div>
          <span class="gb-receipt-detail">${esc(m.summary || m.text || '')}</span>
        </div>
      </div>
      <div class="gb-receipt-actions">
        ${m.subthreadId ? `<button type="button" class="gb-btn gb-btn-sm" data-select-thread="${esc(m.subthreadId)}">Open thread →</button>` : ''}
      </div>
    </div>
  `;
}

function renderJobOnboardingCard(bot) {
  const options = snapshot?.onboardingOptions?.length ? snapshot.onboardingOptions : JOB_OPTIONS;
  return `
    <div class="gb-job-card">
      <div class="gb-job-head">
        <div>
          <h3>What should ${esc(bot.name)} help with?</h3>
          <p>Pick a complementary starting focus or describe the job in your own words.</p>
        </div>
        <button type="button" class="gb-icon-btn" data-dismiss-job="${esc(bot.id)}" title="Dismiss" aria-label="Dismiss">${iconSvg('close', 14)}</button>
      </div>
      <div class="gb-job-options">
        ${options
          .map(
            (o) => `<button type="button" class="gb-job-opt" data-job-prompt="${esc(o.prompt)}"><span class="gb-job-key">${o.key}</span><span>${esc(o.label)}</span></button>`
          )
          .join('')}
      </div>
      <form class="gb-composer" id="inlineJobForm">
        <label for="inlineJobInput" class="visually-hidden">Describe ${esc(bot.name)}'s job</label>
        <input type="text" id="inlineJobInput" class="gb-composer-input" placeholder="Or describe ${esc(bot.name)}'s job in your own words…" />
        <button type="submit" class="gb-send-btn" title="Send" aria-label="Send">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5" /><path d="m5 12 7-7 7 7" /></svg>
        </button>
      </form>
      <div class="gb-job-foot">
        <span class="gb-muted-copy">Configures itself automatically with Undo</span>
        <button type="button" class="gb-btn gb-btn-ghost gb-btn-sm" data-open-gallery="1">${iconSvg('sparkles', 12)}<span>Starter gallery</span></button>
      </div>
    </div>
  `;
}

function renderTranscript(forceScroll = false) {
  const cur = getSelected();
  if (!cur) return;
  const innerEl = $('transcriptInner');
  const scrollEl = $('transcriptScroll');
  if (!forceScroll && innerEl) {
    const activeEl = document.activeElement;
    if (activeEl && innerEl.contains(activeEl) && /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName)) {
      return;
    }
    const sel = window.getSelection ? window.getSelection() : null;
    if (sel && !sel.isCollapsed && sel.anchorNode && innerEl.contains(sel.anchorNode)) {
      return;
    }
  }
  const nearBottom = forceScroll || scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight < 90;
  const { type, item } = cur;
  const ownerBot = cur.bot || (type === 'bot' ? item : null);
  const msgs = item.messages || [];

  const aprSnap = (snapshot?.approvals || []).filter((a) => a.botId === ownerBot?.id || a.threadId === item.id);
  const qSnap = (snapshot?.questions || []).filter((q) => q.threadId === item.id || q.botId === ownerBot?.id);
  const rcptSnap = (snapshot?.receipts || []).filter((r) => r.botId === ownerBot?.id || r.threadId === item.id);
  const anchor = ui.unreadAnchor?.threadId === item.id ? ui.unreadAnchor : null;
  const sig = JSON.stringify([
    item.id,
    msgs,
    aprSnap.map((a) => [a.id, a.status, a.decision, a.savedRuleId]),
    qSnap.map((q) => [q.id, q.status, q.answer]),
    rcptSnap.map((r) => [r.id, r.undone]),
    [...ui.expandedAct],
    anchor,
    Boolean(ownerBot?.onboardingDismissed),
    Boolean(ownerBot?.instructions)
  ]);
  if (!forceScroll && ui.lastTranscriptSig === sig) {
    return;
  }
  ui.lastTranscriptSig = sig;

  let dividerIdx = -1;
  if (anchor) {
    if (anchor.afterMsgId) {
      const foundIdx = msgs.findIndex((m) => m.id === anchor.afterMsgId);
      if (foundIdx >= 0 && foundIdx < msgs.length - 1) dividerIdx = foundIdx + 1;
    } else if (typeof anchor.fallbackIndex === 'number' && anchor.fallbackIndex > 0 && anchor.fallbackIndex < msgs.length) {
      dividerIdx = anchor.fallbackIndex;
    }
  }

  let html = '';
  let lastDay = '';

  for (let idx = 0; idx < msgs.length; idx++) {
    const m = msgs[idx];
    if (idx === dividerIdx) {
      html += `<div class="gb-unread-divider"><span>New messages</span></div>`;
    }
    const dk = m.timestamp ? new Date(m.timestamp).toDateString() : '';
    if (dk && dk !== lastDay) {
      html += `<div class="gb-date-divider">${esc(dayLabel(m.timestamp))}</div>`;
      lastDay = dk;
    }

    if (m.role === 'activity') { html += renderActivityRow(m); continue; }
    if (m.role === 'approval') { html += renderApprovalCard(m); continue; }
    if (m.role === 'question') { html += renderQuestionCard(m); continue; }
    if (m.role === 'task_link') { html += renderTaskLinkCard(m); continue; }
    if (m.role === 'receipt') { html += renderReceiptCard(m); continue; }
    if (m.role === 'handoff') {
      const from = getBot(m.fromBotId);
      const to = getBot(m.toBotId);
      const jumpId = m.direction === 'outgoing' ? to?.id : from?.id;
      html += `
        <div class="gb-handoff-card" data-jump-thread="${esc(jumpId || '')}">
          <div class="gb-ho-head">${esc(from?.name || 'Bot')} → ${esc(to?.name || 'Bot')}</div>
          <div class="gb-ho-text">${esc(stripMd(m.text).slice(0, 220))}</div>
        </div>`;
      continue;
    }
    if (m.role === 'event') {
      html += `<div class="gb-event-pill ${m.kind === 'error' ? 'error' : ''}">${esc(m.text)}</div>`;
      continue;
    }

    const isUser = m.role === 'user';
    const sender = !isUser ? getBot(m.fromBotId) || ownerBot : null;
    const quoted = m.replyToId ? msgs.find((x) => x.id === m.replyToId) : null;
    const reactions = Array.isArray(m.reactions) ? m.reactions : [];

    html += `
      <div class="gb-msg ${isUser ? 'gb-msg-user' : 'gb-msg-bot'}" data-msg-id="${esc(m.id)}">
        ${!isUser && type === 'group' && sender ? renderAvatar(sender, 'bot', 26) : ''}
        <div class="gb-msg-col">
          ${!isUser && type === 'group' && sender ? `<div class="gb-msg-sender">${esc(sender.name)}</div>` : ''}
          ${quoted ? `<div class="gb-reply-quote">${esc(stripMd(quoted.text).slice(0, 80))}</div>` : ''}
          <div class="gb-bubble gb-md">${renderMd(m.text)}</div>
          ${
            reactions.length
              ? `<div class="gb-reactions">${reactions
                  .map(
                    (em) =>
                      `<button type="button" class="gb-react-pill" data-react-msg="${esc(m.id)}" data-emoji="${esc(em)}" aria-label="Toggle ${esc(em)} reaction">${esc(em)}</button>`
                  )
                  .join('')}</div>`
              : ''
          }
        </div>
        <div class="gb-msg-actions">
          <button type="button" class="gb-ma-btn" data-react-msg="${esc(m.id)}" data-emoji="👍" title="React 👍" aria-label="React thumbs up">👍</button>
          <button type="button" class="gb-ma-btn" data-reply-msg="${esc(m.id)}" title="Reply" aria-label="Reply to message">${iconSvg('reply', 13)}</button>
          <button type="button" class="gb-ma-btn" data-copy-msg="${esc(m.id)}" title="Copy" aria-label="Copy message">${iconSvg('copy', 13)}</button>
          <button type="button" class="gb-ma-btn danger" data-del-msg="${esc(m.id)}" title="Delete" aria-label="Delete message">${iconSvg('trash', 13)}</button>
        </div>
      </div>
    `;
  }

  if (type === 'bot' && !item.onboardingDismissed && !item.instructions && !msgs.some((m) => m.role === 'user')) {
    html += renderJobOnboardingCard(item);
  }

  $('transcriptInner').innerHTML = html;
  if (nearBottom) {
    scrollEl.scrollTop = scrollEl.scrollHeight;
    $('btnJumpLatest').hidden = true;
  }
}

function renderComposerChips() {
  const cur = getSelected();
  const chips = [];
  if (ui.skillSlug) {
    const sk = (snapshot?.skills || []).find((s) => s.slug === ui.skillSlug);
    chips.push(
      `<span class="gb-chip">Skill: ${esc(sk?.title || ui.skillSlug)} <button type="button" data-clear-skill="1" aria-label="Remove skill">${iconSvg('close', 12)}</button></span>`
    );
  }
  if (ui.replyToId && cur) {
    const q = (cur.item.messages || []).find((m) => m.id === ui.replyToId);
    if (q) {
      chips.push(`<span class="gb-chip">Replying: ${esc(stripMd(q.text).slice(0, 36))} <button type="button" data-clear-reply="1" aria-label="Clear reply">${iconSvg('close', 12)}</button></span>`);
    }
  }
  const el = $('composerChips');
  el.innerHTML = chips.join('');
  el.hidden = chips.length === 0;
  renderComposerQueue();
  syncComposerModelSelect();
}

function isThreadBusy(cur = getSelected()) {
  if (!cur) return false;
  if (cur.type === 'group') {
    return (cur.item.memberIds || []).some((id) => {
      const mb = getBot(id);
      return mb && (mb.status === 'working' || pendingApprovalsForBot(id).length > 0);
    });
  }
  const b = cur.bot || cur.item;
  return b.status === 'working' || pendingApprovalsForBot(b.id).length > 0;
}

function syncComposerModelSelect() {
  const sel = $('composerModelSelect');
  const cur = getSelected();
  if (!sel || !cur) return;
  const override = ui.threadModel?.[cur.item.id];
  const b = cur.bot || (cur.type === 'bot' ? cur.item : null);
  const knownModels = [
    'auto',
    'gemini-4-hydrogen-low',
    'gemini-4-hydrogen-medium',
    'gemini-4-hydrogen-high',
    'flash_lite',
    'flash',
    'pro'
  ];
  const fallback = b && knownModels.includes(b.model) ? b.model : 'auto';
  sel.value = override || fallback;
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
          <span class="gb-queue-text">Queued (${idx + 1}): ${esc(q.text)}</span>
          <div class="gb-queue-actions">
            <button type="button" class="gb-btn gb-btn-primary gb-btn-sm" data-queue-now="${idx}">Send now</button>
            <button type="button" class="gb-mini-btn" data-queue-rm="${idx}" aria-label="Remove queued message">${iconSvg('close', 12)}</button>
          </div>
        </div>
      `
    )
    .join('');
}

function updateMentions() {
  const ta = $('composerInput');
  const before = ta.value.slice(0, ta.selectionStart ?? ta.value.length);

  // Slash skill picker at start of message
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
            `<button type="button" class="gb-picker-item ${i === 0 ? 'selected' : ''}" data-mention-i="${i}"><span style="font-weight:600">/${esc(s.slug)}</span><span style="color:var(--text-2);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.title)}</span></button>`
        )
        .join('');
      return;
    }
  }

  const m = /(?:^|\s)@([a-z0-9_-]*)$/i.exec(before);
  if (!m) { $('mentionPicker').hidden = true; ui.mentionItems = []; return; }
  const q = m[1].toLowerCase();
  const cur = getSelected();
  const list = (cur?.type === 'group' ? cur.item.memberIds.map(getBot).filter(Boolean) : getBots().filter((b) => !b.hidden && b.id !== cur?.item?.id))
    .filter((b) => !q || b.name.toLowerCase().includes(q));
  if (!list.length) { $('mentionPicker').hidden = true; ui.mentionItems = []; return; }
  ui.mentionItems = list.map((b) => ({ kind: 'bot', bot: b }));
  ui.mentionIdx = 0;
  const el = $('mentionPicker');
  el.hidden = false;
  el.innerHTML = list.map((b, i) => `<button type="button" class="gb-picker-item ${i === 0 ? 'selected' : ''}" data-mention-i="${i}">${mascotSvg(b.mascot, b.color, 18)}<span>@${esc(b.name)}</span></button>`).join('');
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
  if (window.CSS?.supports?.('field-sizing', 'content')) return;
  const ta = $('composerInput');
  ta.style.height = '24px';
  if (ta.value) ta.style.height = `${Math.min(150, ta.scrollHeight)}px`;
}

function updateSendBtn() {
  const ta = $('composerInput');
  if (ta) $('btnSend').disabled = !ta.value.trim();
}

async function sendText(rawText, { forceNow = false } = {}) {
  const cur = getSelected();
  const text = String(rawText || '').trim();
  if (!cur || !text) return;

  const replyToId = ui.replyToId;
  const skillSlug = ui.skillSlug || null;
  const modelOverride = ui.threadModel?.[cur.item.id] || $('composerModelSelect')?.value || null;
  ui.replyToId = null;
  ui.skillSlug = null;
  if (ui.drafts?.[cur.item.id]) {
    delete ui.drafts[cur.item.id];
    savePref('drafts', ui.drafts);
  }
  if (ui.unreadAnchor?.threadId === cur.item.id) {
    ui.unreadAnchor = null;
  }
  $('composerInput').value = '';
  autosize();
  renderComposerChips();
  updateSendBtn();

  // Park in-flight follow-ups when the thread is busy so messages auto-drain cleanly when finished
  if (!forceNow && (ui.sending || isThreadBusy(cur))) {
    ui.chatQueue = ui.chatQueue || {};
    ui.chatQueue[cur.item.id] = ui.chatQueue[cur.item.id] || [];
    ui.chatQueue[cur.item.id].push({ text, replyToId, skillSlug, modelOverride });
    renderComposerQueue();
    showToast('Queued — will send when current run finishes');
    $('composerInput')?.focus();
    return;
  }

  ui.sending = true;
  try {
    await api('/api/chat/send', { threadId: cur.item.id, text, replyToId, skillSlug, modelOverride });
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
  }
}

async function sendQueuedNow(idx) {
  const cur = getSelected();
  if (!cur) return;
  const list = ui.chatQueue?.[cur.item.id] || [];
  const picked = list[idx];
  if (!picked) return;
  list.splice(idx, 1);
  renderComposerQueue();
  try {
    if (isThreadBusy(cur)) {
      await api('/api/chat/stop', { threadId: cur.item.id });
    }
    await api('/api/chat/send', {
      threadId: cur.item.id,
      text: picked.text,
      replyToId: picked.replyToId || null,
      skillSlug: picked.skillSlug || null,
      modelOverride: picked.modelOverride || null
    });
    renderTranscript(true);
  } catch (err) {
    showToast(err.message);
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
        modelOverride: first.modelOverride || null
      });
    } catch (err) {
      showToast(err.message);
    } finally {
      ui.sending = false;
    }
    break;
  }
}
