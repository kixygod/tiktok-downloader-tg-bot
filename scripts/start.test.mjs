import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

function runStart({ proxy = false, config = true, buildFails = false, legacy = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'downloader-start-'));
  try {
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    copyFileSync(new URL('../start.sh', import.meta.url), join(dir, 'start.sh'));
    writeFileSync(join(dir, '.env'), `BOT_TOKEN=test-token\nUSE_XRAY=${proxy}\n`);
    if (config) {
      mkdirSync(join(dir, 'xray'));
      for (const file of ['config.json', 'config-vless.json', 'config-shadowsocks.json']) {
        writeFileSync(join(dir, 'xray', file), '{}');
      }
    }
    const fakeDocker = `#!/bin/bash
printf '%s\\n' "$*" >> "$CALL_LOG"
if [[ "$*" == "compose version" && "$LEGACY" == 1 ]]; then exit 127; fi
if [[ "$*" == *"up "* && "$BUILD_FAILS" == 1 ]]; then exit 42; fi
`;
    writeFileSync(join(bin, 'docker'), fakeDocker, { mode: 0o755 });
    // Hide a host's legacy executable and keep every Docker operation inside the fixture.
    writeFileSync(join(bin, 'docker-compose'), legacy ? fakeDocker : '#!/bin/bash\nexit 127\n', { mode: 0o755 });
    writeFileSync(join(bin, 'sleep'), '#!/bin/bash\nexit 0\n', { mode: 0o755 });
    const result = spawnSync('bash', ['start.sh'], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}:/usr/bin:/bin`, CALL_LOG: join(dir, 'calls'), BUILD_FAILS: buildFails ? '1' : '0', LEGACY: legacy ? '1' : '0' },
    });
    const calls = (() => { try { return readFileSync(join(dir, 'calls'), 'utf8'); } catch { return ''; } })();
    return { ...result, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('starts direct mode without tearing down running services', () => {
  const result = runStart({ legacy: true });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.calls, /up -d --build postgres redis bot worker/);
  assert.doesNotMatch(result.calls, /\bdown\b/);
});

test('failed build propagates its exit code without stopping the existing stack', () => {
  const result = runStart({ buildFails: true, legacy: true });
  assert.equal(result.status, 42);
  assert.doesNotMatch(result.calls, /\bdown\b/);
  assert.doesNotMatch(result.stdout, /Бот запущен!/);
});

test('proxy mode rejects a missing config before calling Docker', () => {
  const result = runStart({ proxy: true, config: false });
  assert.notEqual(result.status, 0);
  assert.equal(result.calls, '');
  assert.match(result.stdout, /xray\/config.json/);
});

test('proxy mode starts the configured profile', () => {
  const result = runStart({ proxy: true, legacy: true });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.calls, /--profile xray up -d --build/);
  assert.doesNotMatch(result.calls, /\bdown\b/);
});

test('prefers modern Docker Compose when available', () => {
  const result = runStart();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.calls, /compose up -d --build postgres redis bot worker/);
  assert.doesNotMatch(result.calls, /\bdown\b/);
});
