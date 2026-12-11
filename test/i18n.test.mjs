import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { bundleStudioJs, FRONTEND_MODULES } from '../src/studio/assets.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const I18N_PATH = join(__dirname, '..', 'sidecars', 'studio', 'public', 'js', 'i18n.js');

function loadI18nContext({ navigatorLanguage = 'en-US' } = {}) {
  const src = readFileSync(I18N_PATH, 'utf-8');
  const storage = new Map();
  const sandbox = {
    navigator: { language: navigatorLanguage, languages: [navigatorLanguage] },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v))
    },
    document: {
      documentElement: { lang: 'en' },
      querySelectorAll: () => []
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(
    `${src}\nthis.__exports = { SUPPORTED_LANGUAGES, LANGUAGE_META, I18N_MESSAGES, resolveLanguage, getLanguage, getLanguagePref, getLocale, setLanguage, t, tPlural };`,
    sandbox
  );
  return { ...sandbox.__exports, storage, document: sandbox.document };
}

function extractPlaceholders(str) {
  return Array.from(String(str).matchAll(/\{([a-zA-Z0-9_]+)\}/g), (m) => m[1]).sort();
}

test('i18n dictionaries: en and ru have full key and placeholder parity', () => {
  const { I18N_MESSAGES, SUPPORTED_LANGUAGES } = loadI18nContext();
  assert.ok(SUPPORTED_LANGUAGES.includes('en'));
  assert.ok(SUPPORTED_LANGUAGES.includes('ru'));

  const enKeys = Object.keys(I18N_MESSAGES.en)
    .filter((k) => !k.startsWith('plural.'))
    .sort();
  const ruKeys = Object.keys(I18N_MESSAGES.ru)
    .filter((k) => !k.startsWith('plural.'))
    .sort();

  assert.deepEqual(ruKeys, enKeys, 'ru and en must define the exact same non-plural keys');

  for (const key of enKeys) {
    assert.ok(I18N_MESSAGES.en[key].trim().length > 0, `en.${key} must not be empty`);
    assert.ok(I18N_MESSAGES.ru[key].trim().length > 0, `ru.${key} must not be empty`);
    assert.deepEqual(
      extractPlaceholders(I18N_MESSAGES.ru[key]),
      extractPlaceholders(I18N_MESSAGES.en[key]),
      `placeholder mismatch for key "${key}"`
    );
  }
});

test('i18n runtime: auto-detection, switching, interpolation, and Russian plurals', () => {
  const ctx = loadI18nContext({ navigatorLanguage: 'ru-RU' });
  assert.equal(ctx.getLanguage(), 'ru');
  assert.equal(ctx.getLocale(), 'ru-RU');
  assert.equal(ctx.t('common.settings'), 'Настройки');
  assert.equal(ctx.t('dlg.bot.editTitle', { name: 'Atlas' }), 'Редактировать: Atlas');

  assert.equal(ctx.tPlural('plural.bot', 1), '1 бот');
  assert.equal(ctx.tPlural('plural.bot', 2), '2 бота');
  assert.equal(ctx.tPlural('plural.bot', 5), '5 ботов');
  assert.equal(ctx.tPlural('plural.bot', 11), '11 ботов');
  assert.equal(ctx.tPlural('plural.bot', 21), '21 бот');
  assert.equal(ctx.tPlural('plural.bot', 24), '24 бота');

  ctx.setLanguage('en');
  assert.equal(ctx.getLanguage(), 'en');
  assert.equal(ctx.getLocale(), 'en-US');
  assert.equal(ctx.document.documentElement.lang, 'en');
  assert.equal(ctx.t('common.settings'), 'Settings');
  assert.equal(ctx.tPlural('plural.bot', 1), '1 Bot');
  assert.equal(ctx.tPlural('plural.bot', 3), '3 Bots');
  assert.equal(ctx.t('nonexistent.key'), 'nonexistent.key');
});

test('i18n references: every key used in Studio HTML and JS exists in en and ru', () => {
  const { I18N_MESSAGES } = loadI18nContext();
  const publicDir = join(__dirname, '..', 'sidecars', 'studio', 'public');
  const files = [
    join(publicDir, 'index.html'),
    ...FRONTEND_MODULES.filter((f) => f !== 'i18n.js').map((f) => join(publicDir, 'js', f))
  ];
  const missing = [];
  for (const file of files) {
    const src = readFileSync(file, 'utf-8');
    for (const m of src.matchAll(/\b(?:t|tr|mdT)\('([a-zA-Z0-9_.]+)'/g)) {
      const key = m[1];
      if (!(key in I18N_MESSAGES.en)) missing.push(`en:${key}`);
      if (!(key in I18N_MESSAGES.ru)) missing.push(`ru:${key}`);
    }
    for (const m of src.matchAll(/data-i18n(?:-[a-z]+)?="([a-zA-Z0-9_.]+)"/g)) {
      const key = m[1];
      if (!(key in I18N_MESSAGES.en)) missing.push(`en:${key}`);
      if (!(key in I18N_MESSAGES.ru)) missing.push(`ru:${key}`);
    }
    for (const m of src.matchAll(/\btPlural\('([a-zA-Z0-9_.]+)'/g)) {
      const base = m[1];
      for (const cat of ['one', 'other']) {
        if (!(`${base}.${cat}` in I18N_MESSAGES.en)) missing.push(`en:${base}.${cat}`);
      }
      for (const cat of ['one', 'few', 'many']) {
        if (!(`${base}.${cat}` in I18N_MESSAGES.ru)) missing.push(`ru:${base}.${cat}`);
      }
    }
  }
  assert.deepEqual(missing, [], `Missing i18n keys: ${missing.join(', ')}`);
});

test('i18n bundle ordering and backend settings persistence', async () => {
  const i18nIdx = FRONTEND_MODULES.indexOf('i18n.js');
  const apiIdx = FRONTEND_MODULES.indexOf('api.js');
  const mainIdx = FRONTEND_MODULES.indexOf('main.js');
  assert.ok(i18nIdx >= 0 && i18nIdx < apiIdx && i18nIdx < mainIdx);
  assert.ok(bundleStudioJs().includes('I18N_MESSAGES'));

  const tmpDir = mkdtempSync(join(tmpdir(), 'gb-i18n-test-'));
  const prevData = process.env.PLUGIN_DATA;
  process.env.PLUGIN_DATA = tmpDir;
  try {
    const { defaultSettings, loadState, updateSettings } = await import('../src/store/index.mjs');
    assert.equal(defaultSettings().language, 'auto');
    assert.equal(loadState().settings.language, 'auto');

    updateSettings({ language: 'ru' });
    assert.equal(loadState().settings.language, 'ru');

    updateSettings({ language: 'invalid-lang' });
    assert.equal(loadState().settings.language, 'ru');

    updateSettings({ language: 'en' });
    assert.equal(loadState().settings.language, 'en');
  } finally {
    if (prevData === undefined) delete process.env.PLUGIN_DATA;
    else process.env.PLUGIN_DATA = prevData;
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
