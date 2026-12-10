// GravityBot shared domain constants and defaults.

export const SCHEMA_VERSION = 8;
export const STUDIO_PROJECT_NAME = 'gravitybot/studio';
export const UI_LINK = 'sidecar://gravitybot/studio/';

export const MAX_THREAD_MESSAGES = 250;
export const MAX_SUBTHREADS_PER_BOT = 25;
export const MAX_QUESTIONS = 80;
export const MAX_TAKEOVERS = 60;
export const MAX_COMPUTER_FRAMES = 12;
export const MAX_COMPUTER_ACTIVITY = 24;
export const MAX_COMPUTER_FILE_BYTES = 10 * 1024 * 1024;
export const COMPUTER_MODES = ['off', 'browser', 'workspace', 'host', 'container'];
export const COMPUTER_MODE_LABELS = {
  off: 'Chat only',
  browser: 'Browser & Drive',
  workspace: 'Bot Computer',
  host: 'This Mac',
  container: 'Container / SSH'
};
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
export const MAX_BOT_REVISIONS = 15;
export const MAX_RECEIPTS = 100;
export const MAX_MEMORY_JOURNAL = 50;
export const MAX_ARCHIVED_MEMORIES = 100;
export const MAX_FORGOTTEN_HASHES = 300;

export const BOT_MASCOTS = [
  'gemini',
  'twin',
  'nova',
  'bloom',
  'hex',
  'orb',
  'shield',
  'spark',
  'prism',
  'crown',
  'egg'
];
export const BOT_COLORS = [
  '#3B82F6',
  '#8B5CF6',
  '#10B981',
  '#14B8A6',
  '#EC4899',
  '#F97316',
  '#EAB308',
  '#EF4444',
  '#6366F1',
  '#06B6D4',
  '#84CC16',
  '#F43F5E'
];

export const STARTER_BOT_NAMES = [
  'Atlas',
  'Scout',
  'Nova',
  'Maya',
  'Pixel',
  'Vera',
  'Orion',
  'Miso',
  'Lumen',
  'Koda',
  'Iris',
  'Taro',
  'Zephyr',
  'Sage',
  'Echo',
  'Clio',
  'Juno',
  'Nori',
  'Soren',
  'Vesper',
  'Arlo',
  'Brio',
  'Cleo',
  'Delta',
  'Ember',
  'Fable',
  'Gale',
  'Halo',
  'Indigo',
  'Kestrel',
  'Lyra',
  'Maven',
  'Nimbus',
  'Onyx',
  'Pulse',
  'Quill',
  'Riven',
  'Sol',
  'Talon',
  'Uma',
  'Vale',
  'Wren',
  'Xeno',
  'Yara',
  'Zuri',
  'Cinder',
  'Drift',
  'Flint'
];

export const DEFAULT_BOT_MODEL = 'gemini-4-hydrogen-medium';
export const VALID_MODEL_TIERS = new Set([
  'default',
  'auto',
  'gemini-4-hydrogen-medium',
  'gemini-4-hydrogen-high',
  'gemini-4-hydrogen-xhigh',
  'gemini-4-hydrogen-low',
  'hydrogen',
  'hydrogen-mid',
  'flash_lite',
  'flash',
  'pro'
]);
export const MEMORY_CATEGORIES = new Set(['preference', 'rule', 'fact']);
export const SECTION_MEMORY_CATEGORIES = new Set(['person', 'decision', 'convention', 'resource', 'term']);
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
