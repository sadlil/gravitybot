// GravityBot shared domain constants and defaults.

export const SCHEMA_VERSION = 4;
export const STUDIO_PROJECT_NAME = 'gravitybot/studio';
export const UI_LINK = 'sidecar://gravitybot/studio/';

export const MAX_THREAD_MESSAGES = 250;
export const MAX_GROUP_MEMBERS = 6;
export const MIN_GROUP_MEMBERS = 2;
export const MAX_ROUTINES_PER_BOT = 50;
export const MAX_RUN_HISTORY = 20;
export const MAX_SECTIONS = 30;
export const MAX_MEMORIES_PER_BOT = 200;
export const MAX_WORKLOG_ENTRIES = 150;
export const MAX_LIBRARY_ITEMS = 300;
export const MAX_AUDIT_ENTRIES = 200;
export const MAX_CONVERSATIONS_PER_BOT = 50;
export const MAX_CONVERSATION_BINDINGS = 150;
export const MAX_TURNS_PER_BINDING = 40;

export const BOT_MASCOTS = ['gemini', 'twin', 'nova', 'bloom', 'hex'];
export const BOT_COLORS = [
  '#3B82F6',
  '#8B5CF6',
  '#10B981',
  '#14B8A6',
  '#EC4899',
  '#F97316',
  '#EAB308',
  '#EF4444'
];

export const VALID_MODEL_TIERS = new Set(['auto', 'pro', 'flash', 'flash_lite']);
export const MEMORY_CATEGORIES = new Set(['preference', 'rule', 'fact']);
export const SHARED_CATEGORIES = new Set(['about-you', 'convention', 'resource', 'architecture', 'preference']);

export const DEFAULT_TOOLS = [
  'read_file',
  'write_file',
  'edit_file',
  'run_command',
  'search_web',
  'ask_question',
  'invoke_subagent',
  'send_message',
  'schedule'
];
