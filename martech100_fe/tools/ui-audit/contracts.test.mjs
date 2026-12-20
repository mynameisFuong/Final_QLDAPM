import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ts from 'typescript';
const source = await fs.readFile(new URL('../../src/lib/zalo-connection-status.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { resolveZaloConnected } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);

test('connected status from the live inbox DTO enables chat controls', () => {
  assert.equal(resolveZaloConnected({ status: 'connected' }), true);
  assert.equal(resolveZaloConnected({ status: 'CONNECTED' }), true);
});
test('explicit disconnected state cannot be overridden by a stale status', () => {
  assert.equal(resolveZaloConnected({ connected: false, status: 'connected' }), false);
});
test('unknown, absent and offline statuses never imply a connected account', () => {
  for (const account of [{}, { status: null }, { status: 'disconnected' }, { status: 'offline' }, { status: 'unknown' }]) {
    assert.equal(resolveZaloConnected(account), false);
  }
});
test('chat controls stay available while the socket reconnects unless explicitly disconnected', () => {
  assert.equal(resolveZaloConnected({ status: 'reconnecting' }), true);
  assert.equal(resolveZaloConnected({ connected: false, status: 'reconnecting' }), false);
});
test('the account-list boolean remains supported', () => {
  assert.equal(resolveZaloConnected({ connected: true }), true);
});
