import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import js from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier';
import nodePlugin from 'eslint-plugin-n';
import globals from 'globals';

const __dirname = dirname(fileURLToPath(import.meta.url));
const STUDIO_JS_DIR = join(__dirname, 'sidecars', 'studio', 'public', 'js');
const STUDIO_JS_FILES = [
  'icons.js',
  'i18n.js',
  'highlight.js',
  'markdown.js',
  'api.js',
  'sidebar.js',
  'chat.js',
  'drawer.js',
  'dialogs.js',
  'main.js'
];

function extractStudioTopLevelDecls(fileName) {
  const src = readFileSync(join(STUDIO_JS_DIR, fileName), 'utf-8');
  const decls = {};
  for (const line of src.split(/\r?\n/)) {
    const fnMatch = line.match(/^(?:async\s+)?function\s+([A-Za-z0-9_$]+)/);
    if (fnMatch) {
      decls[fnMatch[1]] = 'readonly';
      continue;
    }
    const constMatch = line.match(/^const\s+([A-Za-z0-9_$]+)/);
    if (constMatch) {
      decls[constMatch[1]] = 'readonly';
      continue;
    }
    const varMatch = line.match(/^(?:let|var)\s+([A-Za-z0-9_$]+)/);
    if (varMatch) {
      decls[varMatch[1]] = 'writable';
    }
  }
  return decls;
}

const studioDeclsByFile = Object.fromEntries(STUDIO_JS_FILES.map((file) => [file, extractStudioTopLevelDecls(file)]));

function siblingGlobalsExcluding(targetFile) {
  const merged = {};
  for (const file of STUDIO_JS_FILES) {
    if (file === targetFile) continue;
    Object.assign(merged, studioDeclsByFile[file]);
  }
  return merged;
}

const nodeRecommended = nodePlugin.configs['flat/recommended-module'];

export default [
  {
    ignores: ['node_modules/**', 'data/**', 'agents/**', 'skills/**']
  },
  {
    files: ['**/*.mjs'],
    ...js.configs.recommended,
    ...nodeRecommended,
    languageOptions: {
      ...nodeRecommended.languageOptions,
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...nodeRecommended.languageOptions?.globals,
        ...globals.node
      }
    },
    settings: {
      node: {
        version: '>=22.4.0'
      }
    },
    rules: {
      ...js.configs.recommended.rules,
      ...nodeRecommended.rules,
      'no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_'
        }
      ],
      'no-empty': ['error', { allowEmptyCatch: true }]
    }
  },
  {
    files: ['bin/gravitybot.mjs', 'hooks/hook_runner.mjs', 'mcp/server.mjs', 'sidecars/studio/server.mjs'],
    rules: {
      'n/hashbang': 'off',
      'n/no-process-exit': 'off'
    }
  },
  {
    files: ['eslint.config.mjs', 'test/**/*.mjs'],
    rules: {
      'n/no-unpublished-import': 'off'
    }
  },
  ...STUDIO_JS_FILES.map((file) => ({
    files: [`sidecars/studio/public/js/${file}`],
    ...js.configs.recommended,
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'script',
      globals: {
        ...globals.browser,
        ...siblingGlobalsExcluding(file)
      }
    },
    rules: {
      ...js.configs.recommended.rules,
      'no-unused-vars': [
        'error',
        {
          vars: 'local',
          argsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_'
        }
      ],
      'no-empty': ['error', { allowEmptyCatch: true }]
    }
  })),
  eslintConfigPrettier
];
