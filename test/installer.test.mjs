import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { installPlugin, resolvePluginInstallDir, uninstallPlugin } from '../src/core/installer.mjs';

function makeTempConfigDir() {
  return mkdtempSync(join(tmpdir(), 'gb-installer-test-'));
}

test('installPlugin copy mode installs runtime files cleanly and omits test/docs/.git', () => {
  const cfgDir = makeTempConfigDir();
  try {
    const res = installPlugin({ mode: 'copy', configDir: cfgDir });
    assert.equal(res.ok, true);
    assert.equal(res.method, 'copy');
    assert.equal(res.replaced, false);
    assert.equal(res.targetDir, resolvePluginInstallDir(cfgDir));

    // Core runtime files exist
    assert.equal(existsSync(join(res.targetDir, 'plugin.json')), true);
    assert.equal(existsSync(join(res.targetDir, 'README.md')), true);
    assert.equal(existsSync(join(res.targetDir, 'mcp_config.json')), true);
    assert.equal(existsSync(join(res.targetDir, 'hooks.json')), true);
    assert.equal(existsSync(join(res.targetDir, 'src', 'core', 'connectors.mjs')), true);
    assert.equal(existsSync(join(res.targetDir, 'sidecars', 'studio', 'server.mjs')), true);
    assert.equal(existsSync(join(res.targetDir, 'skills', 'gravitybot', 'SKILL.md')), true);

    // Non-runtime repo folders are excluded
    assert.equal(existsSync(join(res.targetDir, '.git')), false);
    assert.equal(existsSync(join(res.targetDir, 'test')), false);
    assert.equal(existsSync(join(res.targetDir, 'docs')), false);
    assert.equal(existsSync(join(res.targetDir, 'data')), false);

    // Reinstalling replaces cleanly
    const res2 = installPlugin({ mode: 'copy', configDir: cfgDir });
    assert.equal(res2.ok, true);
    assert.equal(res2.replaced, true);

    // Uninstalling removes the directory cleanly
    const un = uninstallPlugin({ configDir: cfgDir, useAgy: false });
    assert.equal(un.ok, true);
    assert.equal(un.removed, true);
    assert.equal(existsSync(res.targetDir), false);
  } finally {
    rmSync(cfgDir, { recursive: true, force: true });
  }
});

test('installPlugin link mode creates a symlink and uninstall removes only the symlink', () => {
  const cfgDir = makeTempConfigDir();
  try {
    const res = installPlugin({ mode: 'link', configDir: cfgDir });
    assert.equal(res.ok, true);
    assert.equal(res.method, 'link');
    assert.equal(lstatSync(res.targetDir).isSymbolicLink(), true);
    assert.equal(realpathSync(res.targetDir), realpathSync(res.sourceDir));

    // Switching from link -> copy replaces symlink cleanly
    const copyRes = installPlugin({ mode: 'copy', configDir: cfgDir });
    assert.equal(copyRes.ok, true);
    assert.equal(copyRes.replaced, true);
    assert.equal(lstatSync(copyRes.targetDir).isSymbolicLink(), false);
    const manifest = JSON.parse(readFileSync(join(copyRes.targetDir, 'plugin.json'), 'utf-8'));
    assert.equal(manifest.name, 'gravitybot');

    const un = uninstallPlugin({ configDir: cfgDir, useAgy: false });
    assert.equal(un.removed, true);
    assert.equal(existsSync(copyRes.targetDir), false);
  } finally {
    rmSync(cfgDir, { recursive: true, force: true });
  }
});

test('CLI bin/gravitybot.mjs install & uninstall work end-to-end with --config-dir', () => {
  const cfgDir = makeTempConfigDir();
  try {
    const out = execFileSync(process.execPath, ['bin/gravitybot.mjs', 'install', '--copy', `--config-dir=${cfgDir}`], {
      encoding: 'utf-8'
    });
    assert.match(out, /Installed GravityBot/);
    assert.equal(existsSync(join(cfgDir, 'plugins', 'gravitybot', 'plugin.json')), true);

    const outUn = execFileSync(process.execPath, ['bin/gravitybot.mjs', 'uninstall', `--config-dir=${cfgDir}`], {
      encoding: 'utf-8'
    });
    assert.match(outUn, /Removed GravityBot/);
    assert.equal(existsSync(join(cfgDir, 'plugins', 'gravitybot')), false);
  } finally {
    rmSync(cfgDir, { recursive: true, force: true });
  }
});
