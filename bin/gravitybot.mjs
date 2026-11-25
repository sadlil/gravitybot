#!/usr/bin/env node
// GravityBot maintenance CLI (`sync-agents`, `status`, `run-routine`).

import { getDataDir, getSkillsDir, loadState, mutateState, resolveStudioProjectId, STUDIO_PROJECT_NAME } from '../src/store/index.mjs';
import { syncAllBotAgents } from '../src/runtime/agent_sync.mjs';

const cmd = process.argv[2] || 'sync-agents';

if (cmd === 'sync-agents') {
  const { state } = mutateState(() => {});
  const files = syncAllBotAgents(state);
  console.log(`[gravitybot] Synced ${files.length} agent profile(s):`, files.join(', ') || '(none)');
} else if (cmd === 'run-routine') {
  const routineId = String(process.argv[3] || '').trim();
  if (!routineId || !/^[a-zA-Z0-9_-]{1,128}$/.test(routineId)) {
    console.error('[gravitybot] Invalid routineId');
    process.exit(1);
  }
  const { runRoutineNow } = await import('../src/runtime/executor.mjs');
  const res = await runRoutineNow(routineId, { trigger: 'native_sidecar' });
  console.log(JSON.stringify(res));
} else if (cmd === 'status') {
  const state = loadState();
  console.log(
    JSON.stringify(
      {
        schemaVersion: state.schemaVersion,
        dataDir: getDataDir(),
        skillsDir: getSkillsDir(),
        studioProject: { name: STUDIO_PROJECT_NAME, projectId: resolveStudioProjectId() },
        sections: (state.sections || []).map((s) => ({ id: s.id, name: s.name })),
        bots: state.bots.map((b) => ({
          id: b.id,
          name: b.name,
          label: b.label,
          pinned: b.pinned,
          sectionId: b.sectionId,
          memories: b.memories?.length || 0
        })),
        groups: state.groups.map((g) => ({ id: g.id, name: g.name, members: g.memberIds.length })),
        routinesCount: state.routines?.length || 0,
        pendingApprovals: state.approvals.filter((a) => a.status === 'pending').length
      },
      null,
      2
    )
  );
}
