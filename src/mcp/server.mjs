// GravityBot stdio JSON-RPC MCP server.

import { createInterface } from 'node:readline';
import { loadState } from '../store/persistence.mjs';
import { syncAllBotAgents } from '../runtime/agent_sync.mjs';
import { buildMcpTools } from './tools.mjs';

function extractAuthenticatedConversationId(params) {
  const meta = params?._meta && typeof params._meta === 'object' ? params._meta : {};
  return meta['antigravity.google/conversation_id'] || process.env.ANTIGRAVITY_CONVERSATION_ID || undefined;
}

function extractConversationId(params) {
  const authenticated = extractAuthenticatedConversationId(params);
  if (authenticated) return authenticated;
  const args = params?.arguments && typeof params.arguments === 'object' ? params.arguments : {};
  return args.conversationId || args.conversation_id || undefined;
}

export function createMcpDispatcher() {
  const tools = buildMcpTools();
  const toolMap = new Map(tools.map((t) => [t.name, t]));

  return async function handleJsonRpcMessage(msg) {
    if (!msg || typeof msg !== 'object') return null;
    const { id, method, params } = msg;
    if (method === 'notifications/initialized' || id === undefined) return null;
    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'gravitybot_mcp', version: '0.1.0' }
        }
      };
    }
    if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
    if (method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: { tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) }
      };
    }
    if (method === 'tools/call') {
      const tool = toolMap.get(params?.name);
      if (!tool)
        return { jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown GravityBot tool: ${params?.name}` } };
      try {
        const authenticatedConversationId = extractAuthenticatedConversationId(params);
        const result = await tool.handler(params?.arguments || {}, {
          conversationId: extractConversationId(params),
          authenticatedConversationId
        });
        return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] } };
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [
              { type: 'text', text: JSON.stringify({ error: err instanceof Error ? err.message : String(err) }) }
            ]
          }
        };
      }
    }
    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
  };
}

export function startMcpStdioServer() {
  process.env.GRAVITYBOT_MCP_PROCESS = '1';
  try {
    syncAllBotAgents(loadState());
  } catch {
    // ignore initial sync issues
  }

  const dispatch = createMcpDispatcher();
  const rl = createInterface({ input: process.stdin, terminal: false });

  const writeMessage = (obj) => {
    if (!obj) return;
    process.stdout.write(JSON.stringify(obj) + '\n');
  };

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('Content-Length:')) return;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      return;
    }
    // Dispatch concurrently so a slow/stalled tool call (e.g. browser or shell)
    // never head-of-line blocks other Bots or parallel MCP calls on this server.
    Promise.resolve()
      .then(() => dispatch(msg))
      .then((resp) => writeMessage(resp))
      .catch((err) => {
        if (msg?.id !== undefined) {
          writeMessage({
            jsonrpc: '2.0',
            id: msg.id,
            error: { code: -32603, message: err instanceof Error ? err.message : String(err) }
          });
        }
      });
  });
}
