import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { setupTestEnv, wait, waitFor } from './helpers.mjs';

const env = setupTestEnv('gb-e2e-');
test.after(() => env.cleanup());

const { createStudioServer } = await import('../src/studio/server.mjs');
const { bundleStudioJs, readStudioCss } = await import('../src/studio/assets.mjs');

test('Google Sans UI + Fira Code block typography & clean GravityBot brand identity across codebase', () => {
  const css = readStudioCss();
  assert.match(css, /'Google Sans'/);
  assert.match(css, /'Fira Code'/);
  // Ensure no competing legacy font families remain in Studio styles
  assert.doesNotMatch(
    css,
    /\b(Inter|SF Pro|SF Mono|Segoe UI|Roboto|Menlo|Consolas|JetBrains Mono|ui-monospace|-apple-system|BlinkMacSystemFont)\b/i
  );

  const html = readFileSync(join(process.cwd(), 'sidecars', 'studio', 'public', 'index.html'), 'utf-8');
  assert.match(html, /family=Fira\+Code/);
  assert.match(html, /family=Google\+Sans/);

  // Ensure bundled JS compiles cleanly
  const js = bundleStudioJs();
  assert.doesNotThrow(() => new Function(js));

  // Verify zero third-party inspiration brand leakage in runtime source, UI, and plugin manifests
  const walk = (dir) => {
    const files = [];
    for (const entry of readdirSync(dir)) {
      if (['.git', 'node_modules', 'data', 'agents', 'skills'].includes(entry)) continue;
      const full = join(dir, entry);
      const st = statSync(full);
      if (st.isDirectory()) files.push(...walk(full));
      else if (/\.(mjs|js|css|html|json|md)$/.test(entry)) files.push(full);
    }
    return files;
  };
  const runtimeTargets = [
    'src',
    'sidecars',
    'hooks',
    'mcp',
    'bin',
    'rules',
    'plugin.json',
    'package.json',
    'studio.config.mjs',
    'hooks.json',
    'mcp_config.json'
  ];
  const filesToCheck = [];
  for (const rel of runtimeTargets) {
    const full = join(process.cwd(), rel);
    if (!existsSync(full)) continue;
    const st = statSync(full);
    if (st.isDirectory()) filesToCheck.push(...walk(full));
    else filesToCheck.push(full);
  }
  for (const f of filesToCheck) {
    const text = readFileSync(f, 'utf-8');
    assert.doesNotMatch(text, /\b(grok\s?bot|rakazo|openmausbot)\b/i, `Unexpected third-party brand reference in ${f}`);
  }
});

test('Studio HTTP API E2E: sections, pinned highlights, editing, chat onboarding, routines, approvals, and webhooks', async () => {
  const token = 'test-studio-token';
  const studio = createStudioServer({ port: 0, token });
  const { port } = await studio.start(0);
  const base = `http://127.0.0.1:${port}`;

  const get = async (path) => {
    const r = await fetch(`${base}${path}`, {
      headers: { 'X-Sidecar-Token': token }
    });
    return { status: r.status, data: await r.json() };
  };

  const post = async (path, body) => {
    const r = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': token },
      body: JSON.stringify(body)
    });
    return { status: r.status, data: await r.json() };
  };

  try {
    // 0. Security: unauthenticated GET /api/* is rejected, unauthenticated GET / leaks no token/state, and cross-origin CORS is blocked
    const unauthApi = await fetch(`${base}/api/bootstrap`, {
      headers: { Origin: 'https://evil.example', Cookie: 'agy_sidecar_=1' }
    });
    assert.equal(unauthApi.status, 401);
    assert.equal(unauthApi.headers.get('access-control-allow-origin'), null);

    const unauthHtml = await (await fetch(`${base}/`)).text();
    assert.doesNotMatch(unauthHtml, new RegExp(token));
    assert.match(unauthHtml, /window\.__INITIAL_BOOTSTRAP__ = null/);

    // 0b. First authenticated open seeds Atlas as the default bot with an enabled daily Morning Briefing routine
    const { data: firstBoot } = await get('/api/bootstrap');
    const defaultAtlas = firstBoot.bots.find((b) => b.id === 'bot-atlas');
    assert.ok(defaultAtlas, 'Expected Atlas to be seeded as the default bot on first open');
    assert.equal(defaultAtlas.name, 'Atlas');
    assert.equal(defaultAtlas.label, 'Chief of Staff');
    assert.match(defaultAtlas.messages[0].text, /Morning Briefing/i);
    const morningBrief = firstBoot.routines.find((r) => r.botId === 'bot-atlas' && r.name === 'Morning Briefing');
    assert.ok(morningBrief, 'Expected Atlas to have a Morning Briefing routine');
    assert.equal(morningBrief.cronExpression, '0 9 * * *');
    assert.equal(morningBrief.accessMode, 'read_only');
    assert.equal(morningBrief.enabled, true);
    assert.match(morningBrief.prompt, /top active needs/i);
    assert.match(morningBrief.scheduleText, /Every day at 9:00 AM/i);

    // 1. Create a section and a Bot assigned to it + pinned
    const { data: secRes } = await post('/api/sections/upsert', { name: 'Engineering' });
    assert.equal(secRes.section.name, 'Engineering');

    const { data: created } = await post('/api/bots/upsert', {
      name: 'Maya',
      mascot: 'twin',
      color: '#8B5CF6',
      sectionId: secRes.section.id,
      pinned: true
    });
    assert.equal(created.bot.pinned, true);
    assert.equal(created.bot.sectionId, secRes.section.id);
    assert.equal(created.snapshot.sections.length, 1);
    assert.equal(created.snapshot.studioProject.name, 'gravitybot/studio');

    // 2. Edit Bot name, icon shape, unpin, and toggle section collapse
    const { data: edited } = await post('/api/bots/upsert', {
      id: created.bot.id,
      name: 'Maya Dev',
      mascot: 'bloom',
      pinned: false
    });
    assert.equal(edited.bot.name, 'Maya Dev');
    assert.equal(edited.bot.mascot, 'bloom');
    assert.equal(edited.bot.pinned, false);

    // 3. First chat message self-configures Maya's role & instructions
    await post('/api/chat/send', { threadId: created.bot.id, text: 'Coding & reviews' });
    const maya1 = await waitFor(async () => {
      const { data: s } = await get('/api/bootstrap');
      const b = s.bots.find((x) => x.id === created.bot.id);
      return b?.label === 'Coding & reviews' && b?.status === 'idle' ? b : null;
    });
    assert.equal(maya1.label, 'Coding & reviews');
    assert.ok(maya1.instructions.includes('Coding & reviews'));

    // 4. Plain-English routine creation
    await post('/api/chat/send', { threadId: created.bot.id, text: 'Every weekday at 9am check open PRs' });
    const mayaRoutines = await waitFor(async () => {
      const { data: s } = await get('/api/bootstrap');
      const b = s.bots.find((x) => x.id === created.bot.id);
      const rts = s.routines.filter((r) => r.botId === created.bot.id);
      return rts.length === 1 && b?.status === 'idle' ? rts : null;
    });
    assert.equal(mayaRoutines.length, 1);

    // 5. Risky command triggers inline approval card -> Allow once
    await post('/api/chat/send', { threadId: created.bot.id, text: 'Deploy to production now' });
    const apr = await waitFor(
      async () => {
        const { data: s } = await get('/api/bootstrap');
        return s.approvals.find((a) => a.botId === created.bot.id && a.status === 'pending');
      },
      { timeoutMs: 5000, intervalMs: 30, message: 'Approval card was not posted' }
    );
    assert.ok(apr, 'Approval card posted');
    await post('/api/approvals/decide', { approvalId: apr.id, decision: 'once' });
    await waitFor(async () => {
      const { data: s } = await get('/api/bootstrap');
      return s.bots.find((x) => x.id === created.bot.id)?.status === 'idle';
    });

    // 6. Webhook rejects bad key, hides routine existence (uniform 401), caps payload size, and rate-limits brute force
    const rt = mayaRoutines[0];
    const unknownWh = await fetch(`${base}/api/webhook/routine_does_not_exist`, {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong', 'Content-Type': 'application/json' },
      body: '{}'
    });
    assert.equal(unknownWh.status, 401, 'Unknown webhook routine must return uniform 401 (no enumeration)');

    const badUriWh = await fetch(`${base}/api/webhook/%E0%A4%A`, {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong', 'Content-Type': 'application/json' },
      body: '{}'
    });
    assert.equal(badUriWh.status, 400, 'Malformed webhook URI must return 400');

    const badWh = await fetch(`${base}/api/webhook/${rt.id}`, {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong', 'Content-Type': 'application/json' },
      body: '{}'
    });
    assert.equal(badWh.status, 401);

    const okWh = await fetch(`${base}/api/webhook/${rt.id}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${rt.webhookKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'push' })
    });
    assert.equal(okWh.status, 200);

    // Oversized webhook payload (>256KB) is rejected
    const oversizedBody = JSON.stringify({ pad: 'a'.repeat(300 * 1024) });
    let oversizedRejected = false;
    try {
      const bigWh = await fetch(`${base}/api/webhook/${rt.id}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${rt.webhookKey}`, 'Content-Type': 'application/json' },
        body: oversizedBody
      });
      oversizedRejected = bigWh.status === 413;
    } catch {
      // Server destroyed socket immediately upon exceeding cap
      oversizedRejected = true;
    }
    assert.equal(oversizedRejected, true, 'Oversized webhook body must be rejected');

    // Repeated failed webhook attempts trigger 429 rate limit
    let rateLimited = false;
    for (let i = 0; i < 12; i++) {
      const r = await fetch(`${base}/api/webhook/${rt.id}`, {
        method: 'POST',
        headers: { Authorization: 'Bearer wrong-key', 'Content-Type': 'application/json' },
        body: '{}'
      });
      if (r.status === 429) {
        rateLimited = true;
        break;
      }
    }
    assert.equal(rateLimited, true, 'Repeated invalid webhook attempts must be rate-limited with 429');

    // 7. Memory, reactions, clone, webhook rotation, and modern HTML/CSS semantics
    const { data: memRes } = await post('/api/memories/upsert', {
      botId: created.bot.id,
      content: 'Prefer concise diffs',
      pinned: true
    });
    assert.equal(memRes.memory.pinned, true);

    const { data: sharedRes } = await post('/api/shared-memory/upsert', {
      key: 'style',
      content: 'Always link file paths'
    });
    assert.equal(sharedRes.sharedMemory.key, 'style');

    const firstMsgId = edited.bot.messages[0].id;
    const { data: reactRes } = await post('/api/messages/react', {
      threadId: created.bot.id,
      messageId: firstMsgId,
      emoji: '👍'
    });
    assert.deepEqual(reactRes.message.reactions, ['👍']);

    const { data: clonedRes } = await post('/api/bots/clone', { botId: created.bot.id, newName: 'Maya Clone' });
    assert.equal(clonedRes.bot.name, 'Maya Clone');

    // 7b. Starter Gallery template install, portable package export/import, and Undo receipt API
    const { data: tplList } = await get('/api/templates');
    assert.ok(tplList.templates.length >= 9);
    const eggTpl = tplList.templates.find((t) => t.id === 'bot-maker');
    assert.equal(eggTpl?.name, 'Dr Eggbot');
    assert.equal(eggTpl?.mascot, 'egg');
    const { data: fromEgg } = await post('/api/bots/from-template', { templateId: 'bot-maker' });
    assert.equal(fromEgg.bot.name, 'Dr Eggbot');
    assert.equal(fromEgg.bot.mascot, 'egg');
    const { data: fromTpl } = await post('/api/bots/from-template', {
      templateId: 'risk-auditor',
      sectionId: secRes.section.id
    });
    assert.equal(fromTpl.bot.mascot, 'shield');

    const { data: pkgExp } = await post('/api/packages/export', { botIds: [fromTpl.bot.id] });
    assert.match(pkgExp.markdown, /gravitybot-package/);
    const { data: pkgPreview } = await post('/api/packages/import', { markdown: pkgExp.markdown, dryRun: true });
    assert.equal(pkgPreview.botCount, 1);

    // Verify conversational setup emitted an inline undoable receipt
    const { data: snapRcpt } = await get('/api/bootstrap');
    const mayaProfileReceipt = snapRcpt.receipts.find((r) => r.botId === created.bot.id && r.kind === 'profile');
    assert.ok(mayaProfileReceipt, 'Expected conversational setup to emit an undoable profile receipt');
    const { data: promptPrev } = await get(`/api/bots/prompt-preview?botId=${created.bot.id}`);
    assert.ok(promptPrev.preview.sections.length >= 6);

    // 7c. Advanced mode, global rules, section memory, dry-run reset preview, and direct Antigravity models
    const { data: modelsRes } = await get('/api/models');
    assert.equal(modelsRes.ok, true);
    assert.ok(Array.isArray(modelsRes.models) && modelsRes.models.length > 0);
    assert.ok(modelsRes.models.some((m) => m.id === 'gemini-4-neon-medium' && m.label === 'Gemini 4 Neon (Medium)'));
    assert.ok(modelsRes.defaultModel);

    const { data: bootWithModels } = await get('/api/bootstrap');
    assert.ok(Array.isArray(bootWithModels.availableModels) && bootWithModels.availableModels.length > 0);
    assert.equal(bootWithModels.defaultModel, modelsRes.defaultModel);

    // Ensure drawer model picker references top-level getActiveBot() (not block-scoped activeBot)
    const mainJs = readFileSync(join(process.cwd(), 'sidecars', 'studio', 'public', 'js', 'main.js'), 'utf-8');
    const drawerModelFn = mainJs.match(/function openDrawerModelMenu[\s\S]*?^\}/m)?.[0] || '';
    assert.ok(drawerModelFn.includes('getActiveBot()'), 'openDrawerModelMenu must use top-level getActiveBot()');
    assert.ok(
      !drawerModelFn.includes('activeBot()'),
      'openDrawerModelMenu must not reference block-scoped activeBot()'
    );

    const { data: cfgUpd } = await post('/api/settings/update', {
      interfaceMode: 'advanced',
      everyBotRules: 'Always include runnable test commands.'
    });
    assert.equal(cfgUpd.settings.interfaceMode, 'advanced');
    assert.equal(cfgUpd.settings.everyBotRules, 'Always include runnable test commands.');

    const { data: secMem } = await post('/api/section-memory/upsert', {
      sectionId: secRes.section.id,
      content: 'Use strict ESM modules across src/'
    });
    assert.equal(secMem.sectionMemory.category, 'convention');

    const { data: rstPrev } = await get(`/api/bots/reset-preview?botId=${created.bot.id}`);
    assert.ok(rstPrev.preview.preservedMemories >= 1);
    assert.ok(rstPrev.preview.preservedRoutines >= 1);

    const { data: modelChat } = await post('/api/chat/send', {
      threadId: created.bot.id,
      text: 'Quick status check',
      modelOverride: 'claude-opus-5-5-high'
    });
    assert.equal(modelChat.launch.model, 'claude-opus-5-5-high');
    await waitFor(async () => {
      const { data: s } = await get('/api/bootstrap');
      return s.bots.find((x) => x.id === created.bot.id)?.status === 'idle';
    });

    // 7d. Sub-threads, QuestionCards, Group section & responderMode, 7-day timeline, and authenticated SSE live stream
    const unauthSse = await fetch(`${base}/api/events`);
    assert.equal(unauthSse.status, 401);

    const sseAbort = new AbortController();
    const sseRes = await fetch(`${base}/api/events?token=${token}`, { signal: sseAbort.signal });
    assert.equal(sseRes.status, 200);
    assert.match(sseRes.headers.get('content-type') || '', /text\/event-stream/);
    const reader = sseRes.body.getReader();
    const firstSseChunk = new TextDecoder().decode((await reader.read()).value);
    assert.match(firstSseChunk, /event: version/);

    const { data: subCreated } = await post('/api/subthreads/create', {
      botId: created.bot.id,
      title: 'Auth token refactor',
      kind: 'topic'
    });
    assert.equal(subCreated.subthread.title, 'Auth token refactor');

    // Verify SSE immediately pushed the new version after mutation
    const pushedChunk = new TextDecoder().decode((await reader.read()).value);
    assert.match(pushedChunk, /event: version/);
    sseAbort.abort();

    const { data: qCreated } = await post('/api/questions/ask', {
      botId: created.bot.id,
      question: 'Use JWT or opaque session cookies?',
      options: ['Opaque session cookies', 'Short-lived JWT']
    });
    assert.equal(qCreated.question.status, 'pending');
    const { data: qAns } = await post('/api/questions/answer', {
      questionId: qCreated.question.id,
      answer: 'Opaque session cookies'
    });
    assert.equal(qAns.question.status, 'answered');
    await waitFor(async () => {
      const { data: s } = await get('/api/bootstrap');
      return s.bots.find((x) => x.id === created.bot.id)?.status === 'idle';
    });

    const { data: smartGrp } = await post('/api/groups/upsert', {
      name: 'Core Platform',
      memberIds: [created.bot.id, fromTpl.bot.id],
      sectionId: secRes.section.id,
      responderMode: 'mentions',
      instructions: 'Coordinate platform reviews.'
    });
    assert.equal(smartGrp.group.sectionId, secRes.section.id);
    assert.equal(smartGrp.group.responderMode, 'mentions');

    const { data: tlRes } = await get('/api/routines/timeline?days=7');
    assert.equal(tlRes.ok, true);
    assert.ok(Array.isArray(tlRes.days));

    const { data: reorderRes } = await post('/api/threads/reorder', {
      draggedId: fromTpl.bot.id,
      orderedIds: [fromTpl.bot.id, fromEgg.bot.id],
      sectionId: null,
      pinned: false
    });
    assert.equal(reorderRes.ok, true);
    const orderedFirst = reorderRes.snapshot.bots.find((b) => b.id === fromTpl.bot.id);
    const orderedSecond = reorderRes.snapshot.bots.find((b) => b.id === fromEgg.bot.id);
    assert.equal(orderedFirst.order, 0);
    assert.equal(orderedSecond.order, 1);
    assert.equal(orderedFirst.sectionId, null);

    // 7d. Antigravity plugin-card API & brain-scoped artifact-embed guard
    const { data: instPlug } = await post('/api/plugins/install', {
      catalogId: 'antigravity-plugins-official/plugin/gdocs'
    });
    assert.equal(instPlug.ok, true);
    assert.equal(instPlug.info.displayName, 'Google Docs');
    assert.ok(instPlug.snapshot.installedPlugins.some((p) => p.name === 'gdocs' && p.enabled));

    // Plugin install/enable reject leading-dash flags and path traversal segments
    const badPlugFlag = await post('/api/plugins/install', { catalogId: '--help' });
    assert.equal(badPlugFlag.status, 400);
    const badPlugTrav = await post('/api/plugins/install', { catalogId: 'official/plugin/..evil' });
    assert.equal(badPlugTrav.status, 400);
    const badEnableFlag = await post('/api/plugins/enable', { name: '-v' });
    assert.equal(badEnableFlag.status, 400);

    // Sidecar get-conversation-metadata rejects leading-dash IDs and unbound conversations
    const badMetaFlag = await post('/_sidecar/get-conversation-metadata', { conversationId: '--help' });
    assert.equal(badMetaFlag.status, 400);
    const unboundMeta = await post('/_sidecar/get-conversation-metadata', {
      conversationId: 'conv-not-owned-by-gravitybot'
    });
    assert.equal(unboundMeta.status, 404);

    const forbiddenEmbed = await fetch(`${base}/api/artifact-embed?path=${encodeURIComponent('/etc/hosts')}`, {
      headers: { 'X-Sidecar-Token': token }
    });
    assert.equal(forbiddenEmbed.status, 403);

    // 7e. Security: POST rejects query-only tokens, non-JSON Content-Type, cross-origin/cross-site CSRF, and SVG embeds enforce strict CSP
    const queryPostRes = await fetch(`${base}/api/settings/update?token=${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoReview: false })
    });
    assert.equal(queryPostRes.status, 401, 'POST must never accept query-string tokens');

    const textPlainPostRes = await fetch(`${base}/api/settings/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', 'X-Sidecar-Token': token },
      body: JSON.stringify({ autoReview: false })
    });
    assert.equal(textPlainPostRes.status, 415, 'POST must require application/json Content-Type');

    const crossOriginPostRes = await fetch(`${base}/api/settings/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': token, Origin: 'https://evil.example' },
      body: JSON.stringify({ autoReview: false })
    });
    assert.equal(crossOriginPostRes.status, 403, 'POST must reject cross-origin Origin headers');

    const crossSitePostRes = await fetch(`${base}/api/settings/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': token, 'Sec-Fetch-Site': 'cross-site' },
      body: JSON.stringify({ autoReview: false })
    });
    assert.equal(crossSitePostRes.status, 403, 'POST must reject Sec-Fetch-Site: cross-site');

    // Scoped embedToken authenticates /api/artifact-embed (with strict SVG CSP) but CANNOT access /api/bootstrap or mutations
    const pageHtmlResp = await fetch(`${base}/?token=${token}`);
    const pageCsp = pageHtmlResp.headers.get('content-security-policy') || '';
    assert.match(pageCsp, /object-src 'none'/);
    assert.match(
      pageCsp,
      /img-src 'self' data: blob:;/,
      'Studio CSP img-src must not allow arbitrary external https: tracking pixels'
    );
    assert.equal(pageHtmlResp.headers.get('referrer-policy'), 'no-referrer');
    const pageHtml = await pageHtmlResp.text();
    const embedTokMatch = /window\.__EMBED_TOKEN__\s*=\s*"([^"]+)"/.exec(pageHtml);
    assert.ok(
      embedTokMatch && embedTokMatch[1] && embedTokMatch[1] !== token,
      'Embed token is distinct from master sidecar token'
    );
    const embedTok = embedTokMatch[1];

    const embedOnApi = await fetch(`${base}/api/bootstrap`, { headers: { 'X-Sidecar-Token': embedTok } });
    assert.equal(embedOnApi.status, 401, 'Embed token cannot authenticate API endpoints');

    const { writeFileSync, mkdirSync } = await import('node:fs');
    const svgPath = join(env.dataDir, 'computer', 'shared', 'chart.svg');
    mkdirSync(join(env.dataDir, 'computer', 'shared'), { recursive: true });
    writeFileSync(svgPath, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf-8');
    const svgRes = await fetch(
      `${base}/api/artifact-embed?path=${encodeURIComponent(svgPath)}&embedToken=${encodeURIComponent(embedTok)}`
    );
    assert.equal(svgRes.status, 200);
    assert.match(svgRes.headers.get('content-security-policy') || '', /script-src 'none'/);
    assert.match(svgRes.headers.get('content-security-policy') || '', /sandbox/);

    const bpSvgPath = join(env.dataDir, 'computer', 'bots', 'bot-maya', 'browser-profile', 'secret.svg');
    mkdirSync(join(env.dataDir, 'computer', 'bots', 'bot-maya', 'browser-profile'), { recursive: true });
    writeFileSync(bpSvgPath, '<svg/>', 'utf-8');
    const bpEmbedRes = await fetch(
      `${base}/api/artifact-embed?path=${encodeURIComponent(bpSvgPath)}&embedToken=${encodeURIComponent(embedTok)}`
    );
    assert.equal(bpEmbedRes.status, 403, 'Artifact embed blocks browser-profile directory');

    // Interactive HTML mockup hub: relative assets rewrite to /api/artifact-embed, link-open shim injected, and /api/artifact-info serves metadata
    const demoDir = join(env.dataDir, 'computer', 'shared', 'demo-site');
    mkdirSync(demoDir, { recursive: true });
    const hubHtmlPath = join(demoDir, 'index.html');
    const sampleHtmlPath = join(demoDir, 'sample.html');
    const styleCssPath = join(demoDir, 'styles.css');
    writeFileSync(styleCssPath, 'body { color: #111; }', 'utf-8');
    writeFileSync(sampleHtmlPath, '<!doctype html><html><body><h1>Sample Mockup</h1></body></html>', 'utf-8');
    writeFileSync(
      hubHtmlPath,
      '<!doctype html><html><head><link rel="stylesheet" href="styles.css"></head><body><a href="./sample.html">Open Sample</a><img src="../chart.svg" /></body></html>',
      'utf-8'
    );

    const hubRes = await fetch(
      `${base}/api/artifact-embed?path=${encodeURIComponent(hubHtmlPath)}&embedId=emb_test&embedToken=${encodeURIComponent(embedTok)}`
    );
    assert.equal(hubRes.status, 200);
    assert.equal(hubRes.headers.get('cross-origin-resource-policy'), 'cross-origin');
    assert.doesNotMatch(
      hubRes.headers.get('content-security-policy') || '',
      /frame-ancestors/i,
      'HTML embed must not set frame-ancestors so nested iframes render inside Antigravity sidecar webviews'
    );
    const hubBody = await hubRes.text();
    assert.match(hubBody, /gb-embed-open/, 'HTML embed injects mockup link-open interceptor');
    const { realpathSync } = await import('node:fs');
    assert.match(
      hubBody,
      new RegExp(
        `/api/artifact-embed\\?path=${encodeURIComponent(realpathSync(styleCssPath)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`
      ),
      'Relative stylesheet href is rewritten to /api/artifact-embed'
    );

    const cssRes = await fetch(
      `${base}/api/artifact-embed?path=${encodeURIComponent(styleCssPath)}&embedToken=${encodeURIComponent(embedTok)}`
    );
    assert.equal(cssRes.status, 200);
    assert.match(cssRes.headers.get('content-type') || '', /text\/css/);

    const infoRes = await fetch(`${base}/api/artifact-info?path=${encodeURIComponent(sampleHtmlPath)}`, {
      headers: { 'X-Sidecar-Token': token }
    });
    assert.equal(infoRes.status, 200);
    const infoJson = await infoRes.json();
    assert.equal(infoJson.ok, true);
    assert.equal(infoJson.file.kind, 'html');
    assert.equal(infoJson.file.name, 'sample.html');
    assert.match(infoJson.file.content, /Sample Mockup/);

    const forbiddenInfo = await fetch(`${base}/api/artifact-info?path=${encodeURIComponent('/etc/hosts')}`, {
      headers: { 'X-Sidecar-Token': token }
    });
    assert.equal(forbiddenInfo.status, 403);

    const embedTokOnInfo = await fetch(
      `${base}/api/artifact-info?path=${encodeURIComponent(sampleHtmlPath)}&embedToken=${encodeURIComponent(embedTok)}`
    );
    assert.equal(embedTokOnInfo.status, 401, 'Scoped embedToken must not authenticate /api/artifact-info');

    // Multi-file-type classification (SVG, CSV, JSON, extensionless text) & direct ?download=1 support
    const csvPath = join(demoDir, 'metrics.csv');
    const jsonPath = join(demoDir, 'config.json');
    const makefilePath = join(demoDir, 'Makefile');
    writeFileSync(csvPath, 'name,value,note\nAlpha,42,"Hello, world"\nBeta,99,OK\n', 'utf-8');
    writeFileSync(jsonPath, '{"project":"gravitybot","active":true,"count":3}', 'utf-8');
    writeFileSync(makefilePath, 'all:\n\techo "hello"\n', 'utf-8');

    const [svgInfo, csvInfo, jsonInfo, makeInfo, dlRes] = await Promise.all([
      fetch(`${base}/api/artifact-info?path=${encodeURIComponent(svgPath)}`, {
        headers: { 'X-Sidecar-Token': token }
      }).then((r) => r.json()),
      fetch(`${base}/api/artifact-info?path=${encodeURIComponent(csvPath)}`, {
        headers: { 'X-Sidecar-Token': token }
      }).then((r) => r.json()),
      fetch(`${base}/api/artifact-info?path=${encodeURIComponent(jsonPath)}`, {
        headers: { 'X-Sidecar-Token': token }
      }).then((r) => r.json()),
      fetch(`${base}/api/artifact-info?path=${encodeURIComponent(makefilePath)}`, {
        headers: { 'X-Sidecar-Token': token }
      }).then((r) => r.json()),
      fetch(
        `${base}/api/artifact-embed?path=${encodeURIComponent(sampleHtmlPath)}&download=1&embedToken=${encodeURIComponent(embedTok)}`
      )
    ]);
    assert.equal(svgInfo.file.kind, 'svg');
    assert.match(svgInfo.file.content, /<svg/);
    assert.equal(csvInfo.file.kind, 'csv');
    assert.equal(jsonInfo.file.kind, 'json');
    assert.equal(makeInfo.file.kind, 'text');
    assert.equal(dlRes.status, 200);
    assert.match(dlRes.headers.get('content-disposition') || '', /attachment;\s*filename="sample\.html"/);
    assert.equal(await dlRes.text(), '<!doctype html><html><body><h1>Sample Mockup</h1></body></html>');

    // 8. Rendered Studio HTML & public brand/app-icon assets resolve cleanly
    assert.match(pageHtml, /Google Sans/);
    assert.match(pageHtml, /Fira Code/);
    assert.match(pageHtml, /closedby="any"/);
    assert.match(pageHtml, /popover="auto"/);
    assert.match(pageHtml, /field-sizing:\s*content/);
    assert.match(pageHtml, /gravitybot-inline-app/);
    assert.match(pageHtml, /href="\/favicon\.svg"/);
    assert.match(pageHtml, /href="\/site\.webmanifest"/);

    for (const [assetPath, expectedType] of [
      ['/logo.svg', 'image/svg+xml'],
      ['/logo-mark.svg', 'image/svg+xml'],
      ['/favicon.svg', 'image/svg+xml'],
      ['/logo.png', 'image/png'],
      ['/apple-touch-icon.png', 'image/png'],
      ['/icons/icon-32.png', 'image/png'],
      ['/icons/icon-512.png', 'image/png'],
      ['/site.webmanifest', 'application/manifest+json']
    ]) {
      const assetRes = await fetch(`${base}${assetPath}`);
      assert.equal(assetRes.status, 200, `Expected 200 for ${assetPath}`);
      assert.ok(
        (assetRes.headers.get('content-type') || '').startsWith(expectedType),
        `Unexpected content-type for ${assetPath}: ${assetRes.headers.get('content-type')}`
      );
    }
  } finally {
    await studio.stop();
  }
});

test('MCP server exposes section and model self-configuration tools', async () => {
  const proc = spawn(process.execPath, [join(process.cwd(), 'mcp', 'server.mjs')], { env: { ...process.env } });
  const lines = [];
  let stdoutBuf = '';
  proc.stdout.on('data', (chunk) => {
    stdoutBuf += chunk.toString();
    const parts = stdoutBuf.split('\n');
    stdoutBuf = parts.pop() || '';
    for (const l of parts) {
      if (l.trim()) lines.push(JSON.parse(l));
    }
  });
  try {
    const send = (obj) => proc.stdin.write(JSON.stringify(obj) + '\n');
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
    send({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'bot_section_upsert', arguments: { name: 'Research' } }
    });
    send({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'bot_rule_upsert', arguments: { description: 'send emails', action: 'ask' } }
    });

    await waitFor(() => (lines.length >= 4 ? true : null), {
      timeoutMs: 10000,
      message: `MCP server returned only ${lines.length}/4 responses`
    });
  } finally {
    proc.kill();
  }

  const toolNames = lines.find((m) => m.id === 2).result.tools.map((t) => t.name);
  assert.ok(toolNames.includes('bot_section_upsert'));
  assert.ok(toolNames.includes('bot_section_delete'));
  assert.ok(toolNames.includes('bot_rule_upsert'));
  assert.ok(toolNames.includes('bot_routine_toggle'));

  const secCall = JSON.parse(lines.find((m) => m.id === 3).result.content[0].text);
  assert.equal(secCall.status, 'saved');
  assert.equal(secCall.section.name, 'Research');

  const ruleCall = JSON.parse(lines.find((m) => m.id === 4).result.content[0].text);
  assert.equal(ruleCall.status, 'saved');
});

test('Antigravity UI components render natively and self-referential GravityBot Studio links are stripped', async () => {
  const { cleanReplyText } = await import('../src/core/utils.mjs');
  const cleaned = cleanReplyText(
    [
      'Done updating your Bot.',
      '',
      '[Open GravityBot Studio](sidecar://gravitybot/studio/)',
      '',
      'You can also open [Calendar](sidecar://gcalendar/panel/).'
    ].join('\n')
  );
  assert.doesNotMatch(cleaned, /sidecar:\/\/gravitybot\/studio/i);
  assert.match(cleaned, /\[Calendar\]\(sidecar:\/\/gcalendar\/panel\/\)/);

  const mdSrc = readFileSync(join(process.cwd(), 'sidecars', 'studio', 'public', 'js', 'markdown.js'), 'utf-8');
  const iconsSrc = readFileSync(join(process.cwd(), 'sidecars', 'studio', 'public', 'js', 'icons.js'), 'utf-8');
  const fn = new Function(
    'document',
    'window',
    'snapshot',
    'withTokenUrl',
    `${iconsSrc}\n${mdSrc}\nreturn { renderMd, stripMd };`
  );
  const { renderMd, stripMd } = fn(
    { documentElement: { dataset: { theme: 'dark' } } },
    {},
    { installedPlugins: [{ name: 'gcalendar', enabled: true, description: 'Manage Google Calendar' }] },
    (p) => p
  );

  const sample = [
    'Use this plugin to edit Docs:',
    '',
    '<plugin-card catalog-id="antigravity-plugins-official/plugin/gdocs"></plugin-card>',
    '',
    '<plugin-card catalog-id="antigravity-plugins-official/plugin/gcalendar"></plugin-card>',
    '',
    'Open [Dashboard](sidecar://demo-plugin/panel/) or [notes.md](file:///tmp/notes.md#L1-L5) or [Mockup](/tmp/demo.html) or [prev chat](conversation://conv_123).',
    '',
    '<agent-embed src="/tmp/demo.html"></agent-embed>',
    '',
    '[Open GravityBot Studio](sidecar://gravitybot/studio/)',
    '',
    '> [!TIP]',
    '> Everything renders cleanly inline.',
    '',
    '- [x] Support plugin cards',
    '- [ ] More widgets'
  ].join('\n');

  const html = renderMd(sample);
  assert.match(html, /class="gb-plugin-card"/);
  assert.match(html, /Google Docs/);
  assert.match(html, /data-plugin-install="antigravity-plugins-official\/plugin\/gdocs"/);
  assert.match(html, /Google Calendar/);
  assert.match(html, /gb-plugin-status installed/);
  assert.match(html, /class="gb-ag-pill"[^>]*data-open-sidecar="sidecar:\/\/demo-plugin\/panel\/"/);
  assert.match(html, /class="gb-file-link"[^>]*data-open-file="file:\/\/\/tmp\/notes\.md#L1-L5"/);
  assert.match(html, /class="gb-file-link"[^>]*data-open-file="\/tmp\/demo\.html"/);
  assert.match(
    html,
    /class="gb-agent-embed"[^>]*sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"/
  );
  assert.match(html, /class="gb-conv-link"[^>]*data-open-conv="conv_123"/);
  assert.match(html, /class="gb-alert gb-alert-tip"/);
  assert.match(html, /class="gb-task-item done"/);
  assert.doesNotMatch(html, /Open GravityBot Studio/);
  assert.doesNotMatch(html, /sidecar:\/\/gravitybot\/studio/);

  const preview = stripMd(
    '<plugin-card catalog-id="antigravity-plugins-official/plugin/gdocs"></plugin-card>\n[Open GravityBot Studio](sidecar://gravitybot/studio/)'
  );
  assert.equal(preview, '[Plugin: Google Docs]');

  // Syntax highlighter + CSV parser + JSON tree renderer
  const hlSrc = readFileSync(join(process.cwd(), 'sidecars', 'studio', 'public', 'js', 'highlight.js'), 'utf-8');
  const hlFn = new Function(
    `${hlSrc}\nreturn { highlightCodeHtml, renderHighlightedCodeLines, parseDelimitedText, renderJsonTreeNode, detectCodeLang };`
  );
  const { highlightCodeHtml, renderHighlightedCodeLines, parseDelimitedText, renderJsonTreeNode, detectCodeLang } =
    hlFn();

  assert.equal(detectCodeLang('.tsx').label, 'TSX');
  assert.equal(detectCodeLang('', 'Dockerfile').label, 'Dockerfile');

  const hlHtml = highlightCodeHtml(
    '<style>body { color: #fff; }</style><script>const x = 42;</script><div class="hero">Hi &amp; <img /></div>',
    '.html'
  );
  assert.match(hlHtml, /class="hl-tag">style<\/span>/);
  assert.match(hlHtml, /class="hl-prop">color<\/span>/);
  assert.match(hlHtml, /class="hl-kw">const<\/span>/);
  assert.match(hlHtml, /class="hl-num">42<\/span>/);
  assert.match(hlHtml, /class="hl-attr">class<\/span>/);
  assert.doesNotMatch(hlHtml, /<script>/, 'Highlighted output must escape raw tags safely');

  const linesRes = renderHighlightedCodeLines('const a = 1;\nconst b = 2;\nreturn a + b;', '.js', {
    hash: '#L2-L3',
    searchQuery: 'const'
  });
  assert.equal(linesRes.lineCount, 3);
  assert.equal(linesRes.matchCount, 2);
  assert.equal(linesRes.highlightStart, 2);
  assert.match(linesRes.html, /gb-code-line is-hl has-hit" data-line="2"/);
  assert.match(linesRes.html, /<mark class="hl-find">const<\/mark>/);

  const csvRows = parseDelimitedText('Name,Notes\n"Alice, A","Line 1"\nBob,Plain', ',');
  assert.deepEqual(csvRows, [
    ['Name', 'Notes'],
    ['Alice, A', 'Line 1'],
    ['Bob', 'Plain']
  ]);

  const jtHtml = renderJsonTreeNode({ name: 'GravityBot', count: 7, active: true });
  assert.match(jtHtml, /class="hl-prop">"name"<\/span>/);
  assert.match(jtHtml, /class="hl-str">"GravityBot"<\/span>/);
  assert.match(jtHtml, /class="hl-num">7<\/span>/);
  assert.match(jtHtml, /class="hl-atom">true<\/span>/);
});

test('Studio SSE broadcasts out-of-process state updates and chat busy helper releases finished activity threads', async () => {
  const { writeFileSync } = await import('node:fs');
  const token = 'test-sse-token';
  const studio = createStudioServer({ port: 0, token });
  const { port } = await studio.start(0);
  const base = `http://127.0.0.1:${port}`;

  try {
    // Open SSE stream and capture emitted version events
    const ac = new AbortController();
    const res = await fetch(`${base}/api/events?token=${token}`, { signal: ac.signal });
    assert.equal(res.status, 200);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    // Read initial version event
    const firstChunk = await reader.read();
    buffer += decoder.decode(firstChunk.value, { stream: true });
    assert.match(buffer, /event:\s*version/);

    // Simulate an out-of-process Stop hook mutating gravitybot_state.json on disk directly
    const statePath = join(env.dataDir, 'gravitybot_state.json');
    const diskState = JSON.parse(readFileSync(statePath, 'utf-8'));
    const bumpedVersion = (Number(diskState.version) || 1) + 50;
    diskState.version = bumpedVersion;
    writeFileSync(statePath, JSON.stringify(diskState, null, 2) + '\n', 'utf-8');

    // External state watcher in server.mjs should push the new version over SSE within ~1.2s
    const pushedNewVersion = await Promise.race([
      (async () => {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) return false;
          buffer += decoder.decode(value, { stream: true });
          if (buffer.includes(`"version":${bumpedVersion}`)) return true;
        }
      })(),
      wait(6000).then(() => false)
    ]);
    ac.abort();
    assert.equal(pushedNewVersion, true, 'SSE stream broadcasts out-of-process state version updates');

    // Verify GET /api/bootstrap?sync=1 works cleanly
    const syncSnap = await fetch(`${base}/api/bootstrap?sync=1`, {
      headers: { 'X-Sidecar-Token': token }
    }).then((r) => r.json());
    assert.ok(syncSnap.version >= bumpedVersion);
  } finally {
    await studio.stop();
  }

  // Verify chat.js isThreadBusy releases a thread whose activity cards are all 'done'
  const chatSrc = readFileSync(join(process.cwd(), 'sidecars', 'studio', 'public', 'js', 'chat.js'), 'utf-8');
  const fn = new Function(
    'snapshot',
    'getSelected',
    'getBot',
    'getGroups',
    'pendingApprovalsForBot',
    `${chatSrc}\nreturn { isThreadBusy, isThreadWorkingNow };`
  );
  const finishedBot = {
    id: 'bot-atlas',
    status: 'working', // stale or background status
    subthreads: [],
    messages: [
      { id: 'm1', role: 'user', text: 'Check Google' },
      { id: 'm2', role: 'activity', activity: { state: 'done', steps: [] } },
      { id: 'm3', role: 'bot', text: 'Done!' }
    ]
  };
  const helpersFinished = fn(
    { approvals: [] },
    () => ({ type: 'bot', item: finishedBot, bot: finishedBot }),
    () => finishedBot,
    () => [],
    () => []
  );
  assert.equal(helpersFinished.isThreadBusy(), false, 'Thread with completed activity cards is not treated as busy');

  const workingBot = {
    id: 'bot-atlas',
    status: 'working',
    subthreads: [],
    messages: [
      { id: 'm1', role: 'user', text: 'Check Google' },
      { id: 'm2', role: 'activity', activity: { state: 'working', steps: [] } }
    ]
  };
  const helpersWorking = fn(
    { approvals: [] },
    () => ({ type: 'bot', item: workingBot, bot: workingBot }),
    () => workingBot,
    () => [],
    () => []
  );
  assert.equal(helpersWorking.isThreadBusy(), true, 'Thread with active working activity card is treated as busy');
});

test('Studio UI selects Atlas by default on first open and does not re-seed Atlas after deletion', async () => {
  const { existsSync } = await import('node:fs');
  const mainSrc = readFileSync(join(process.cwd(), 'sidecars', 'studio', 'public', 'js', 'main.js'), 'utf-8');
  const getDefaultMatch = mainSrc.match(/function getDefaultBot[\s\S]*?^function getSelected[\s\S]*?^\}/m);
  assert.ok(getDefaultMatch, 'Expected getDefaultBot and getSelected in main.js');

  const buildSelector = (bots, groups = [], selectedId = null) => {
    const fn = new Function(
      'bots',
      'groups',
      'initialSelectedId',
      `
      const ui = { selectedId: initialSelectedId };
      const getBots = () => bots;
      const getGroups = () => groups;
      const getBot = (id) => bots.find((b) => b.id === id) || null;
      const getGroup = (id) => groups.find((g) => g.id === id) || null;
      const resolveThreadById = (id) => {
        if (!id) return null;
        const g = getGroup(id);
        if (g) return { type: 'group', item: g, bot: null };
        const b = getBot(id);
        if (b) return { type: 'bot', item: b, bot: b };
        return null;
      };
      ${getDefaultMatch[0]}
      return { getDefaultBot, getSelected, ui };
      `
    );
    return fn(bots, groups, selectedId);
  };

  // Always selects the first pinned bot (by order), not Atlas when another bot is pinned first
  const selFirstPinned = buildSelector([
    { id: 'bot-atlas', name: 'Atlas', pinned: false, hidden: false, order: 0 },
    { id: 'bot-vera', name: 'Vera', pinned: true, hidden: false, order: 2 },
    { id: 'bot-maya', name: 'Maya', pinned: true, hidden: false, order: 1 }
  ]);
  assert.equal(selFirstPinned.getSelected().item.id, 'bot-maya');

  // Falls back to first visible bot by order when no bots are pinned
  const selNoPinned = buildSelector([
    { id: 'bot-atlas', name: 'Atlas', pinned: false, hidden: false, order: 1 },
    { id: 'bot-jarvis', name: 'Jarvis', pinned: false, hidden: false, order: 0 }
  ]);
  assert.equal(selNoPinned.getSelected().item.id, 'bot-jarvis');

  // Respects explicit user selection when already stored
  const selExplicit = buildSelector(
    [
      { id: 'bot-maya', name: 'Maya', pinned: false, hidden: false },
      { id: 'bot-atlas', name: 'Atlas', pinned: true, hidden: false }
    ],
    [],
    'bot-maya'
  );
  assert.equal(selExplicit.getSelected().item.id, 'bot-maya');

  // Falls back cleanly to pinned / first visible bot when another bot is hidden
  const selHiddenAtlas = buildSelector([
    { id: 'bot-atlas', name: 'Atlas', pinned: true, hidden: true, order: 0 },
    { id: 'bot-vera', name: 'Vera', pinned: true, hidden: false, order: 1 }
  ]);
  assert.equal(selHiddenAtlas.getSelected().item.id, 'bot-vera');

  // Fresh isolated Studio server: first open seeds Atlas + syncs bot-atlas.md, and deleting Atlas stays deleted
  const prevEnv = {
    GRAVITYBOT_DATA_DIR: process.env.GRAVITYBOT_DATA_DIR,
    GRAVITYBOT_AGENTS_DIR: process.env.GRAVITYBOT_AGENTS_DIR,
    GRAVITYBOT_SKILLS_DIR: process.env.GRAVITYBOT_SKILLS_DIR,
    GRAVITYBOT_BRAIN_DIR: process.env.GRAVITYBOT_BRAIN_DIR
  };
  const freshEnv = setupTestEnv('gb-default-atlas-');
  const studio = createStudioServer({ port: 0, token: 'fresh-atlas-token' });
  try {
    const { port } = await studio.start(0);
    const base = `http://127.0.0.1:${port}`;
    const headers = { 'Content-Type': 'application/json', 'X-Sidecar-Token': 'fresh-atlas-token' };

    const htmlRes = await fetch(`${base}/?token=fresh-atlas-token`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /"id":"bot-atlas"/);
    assert.match(html, /"name":"Morning Briefing"/);
    assert.equal(
      existsSync(join(freshEnv.agentsDir, 'bot-atlas.md')),
      true,
      'Expected bot-atlas.md to be synced on first open'
    );

    const delRes = await fetch(`${base}/api/bots/delete`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ botId: 'bot-atlas' })
    }).then((r) => r.json());
    assert.equal(delRes.ok, true);
    assert.equal(delRes.snapshot.bots.length, 0);

    const afterDeleteBoot = await fetch(`${base}/api/bootstrap`, { headers }).then((r) => r.json());
    assert.equal(afterDeleteBoot.bots.length, 0, 'Deleting default Atlas must not re-seed Atlas on subsequent opens');
    assert.equal(afterDeleteBoot.routines.length, 0);
  } finally {
    await studio.stop();
    freshEnv.cleanup();
    Object.assign(process.env, prevEnv);
  }
});

test('Studio transcript opens at the bottom (latest messages) on load, thread switch, and async reflow', () => {
  const chatSrc = readFileSync(join(process.cwd(), 'sidecars', 'studio', 'public', 'js', 'chat.js'), 'utf-8');
  const css = readStudioCss();
  assert.match(css, /\.gb-transcript\s*\{[\s\S]*overflow-anchor:\s*none;/);

  const rafQueue = [];
  const scrollEl = { scrollTop: 0, scrollHeight: 2400, clientHeight: 500 };
  const innerEl = { innerHTML: '', contains: () => false };
  const jumpBtn = { hidden: false };
  const els = { transcriptScroll: scrollEl, transcriptInner: innerEl, btnJumpLatest: jumpBtn };

  const makeBot = (id, count) => ({
    id,
    name: id === 'bot-atlas' ? 'Atlas' : 'Vera',
    instructions: 'Help user',
    onboardingDismissed: true,
    computer: { mode: 'workspace' },
    messages: Array.from({ length: count }, (_, i) => ({
      id: `${id}-m${i}`,
      role: i % 2 === 0 ? 'user' : 'bot',
      fromBotId: id,
      text: `Message ${i + 1}`,
      timestamp: '2026-11-25T10:00:00.000Z'
    }))
  });

  const atlas = makeBot('bot-atlas', 30);
  const vera = makeBot('bot-vera', 25);
  let active = { type: 'bot', item: atlas, bot: atlas };
  const ui = {
    expandedAct: new Set(),
    lastTranscriptSig: '',
    lastTranscriptThreadId: null,
    transcriptStickToBottom: true,
    lastTranscriptScrollTop: 0,
    programmaticScroll: false,
    scrollBottomRaf: 0,
    findQuery: '',
    findMatches: [],
    findIdx: 0,
    unreadAnchor: null
  };

  const fn = new Function(
    '$',
    'ui',
    'snapshot',
    'window',
    'document',
    'getSelected',
    'getBot',
    'getGroups',
    'esc',
    'dayLabel',
    'renderMd',
    'stripMd',
    'safeCssColor',
    'iconSvg',
    'renderAvatar',
    'mascotSvg',
    'durationText',
    `${chatSrc}\nreturn { renderTranscript, scrollTranscriptToBottom };`
  );

  const helpers = fn(
    (id) => els[id] || null,
    ui,
    { approvals: [], takeovers: [], questions: [], receipts: [] },
    {
      requestAnimationFrame: (cb) => {
        rafQueue.push(cb);
        return rafQueue.length;
      },
      cancelAnimationFrame: () => {},
      getSelection: () => null
    },
    { activeElement: null },
    () => active,
    (id) => (id === 'bot-atlas' ? atlas : vera),
    () => [],
    (s) => String(s || ''),
    () => 'Today',
    (s) => String(s || ''),
    (s) => String(s || ''),
    (c) => c || '#3B82F6',
    () => '',
    () => '',
    () => '',
    () => '1s'
  );

  // 1. Initial open (even without explicit forceScroll) scrolls immediately to the bottom
  helpers.renderTranscript(false);
  assert.equal(scrollEl.scrollTop, 2400);
  assert.equal(jumpBtn.hidden, true);
  assert.equal(ui.lastTranscriptThreadId, 'bot-atlas');

  // 2. Async font/image/layout growth followed by rAF frames keeps transcript pinned at the new bottom
  scrollEl.scrollHeight = 3100;
  while (rafQueue.length) rafQueue.shift()();
  assert.equal(scrollEl.scrollTop, 3100);
  assert.equal(jumpBtn.hidden, true);

  // 3. Switching to another thread while previously scrolled up at the top still opens the new thread at the bottom
  scrollEl.scrollTop = 0;
  ui.transcriptStickToBottom = false;
  active = { type: 'bot', item: vera, bot: vera };
  scrollEl.scrollHeight = 1800;
  helpers.renderTranscript(false);
  assert.equal(scrollEl.scrollTop, 1800);
  assert.equal(ui.transcriptStickToBottom, true);
  assert.equal(ui.lastTranscriptThreadId, 'bot-vera');
});
