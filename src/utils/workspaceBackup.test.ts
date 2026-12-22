import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatFirebaseAuthError,
  parseWorkspaceBackup,
  serializeWorkspaceBackup,
  validateEmailAuthInput,
} from './workspaceBackup.ts';

test('validateEmailAuthInput enforces email format and password length cleanly', () => {
  assert.ok(validateEmailAuthInput({ mode: 'login', email: '', password: 'secret' })?.includes('邮箱'));
  assert.ok(validateEmailAuthInput({ mode: 'login', email: 'not-an-email', password: 'secret' })?.includes('有效'));
  assert.ok(validateEmailAuthInput({ mode: 'login', email: 'a@b.com', password: '123' })?.includes('6'));
  assert.equal(validateEmailAuthInput({ mode: 'login', email: 'a@b.com', password: 'password123' }), null);
  assert.equal(validateEmailAuthInput({ mode: 'reset', email: 'a@b.com' }), null);
  assert.ok(
    validateEmailAuthInput({
      mode: 'register',
      email: 'a@b.com',
      password: 'password123',
      displayName: 'a'.repeat(50),
    })?.includes('40'),
  );
});

test('serializeWorkspaceBackup and parseWorkspaceBackup round-trip safely and reject invalid JSON', () => {
  const json = serializeWorkspaceBackup([
    {
      id: 'doc-1',
      title: '测试论文',
      content: '\\documentclass{article}\\begin{document}Hi\\end{document}',
      templateId: 'ctex-journal',
      updatedAtMs: 1700000000000,
    },
  ]);

  const parsed = parseWorkspaceBackup(json);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].title, '测试论文');
  assert.equal(parsed[0].id, 'doc-1');

  assert.throws(() => parseWorkspaceBackup('not json'));
  assert.throws(() => parseWorkspaceBackup(JSON.stringify({ documents: [] })));
});

test('formatFirebaseAuthError maps common auth errors into actionable Chinese guidance', () => {
  assert.ok(formatFirebaseAuthError({ code: 'auth/operation-not-allowed' }).includes('电子邮件/密码'));
  assert.ok(formatFirebaseAuthError({ code: 'auth/invalid-credential' }).includes('邮箱或密码'));
  assert.ok(formatFirebaseAuthError({ code: 'auth/email-already-in-use' }).includes('已注册'));
  assert.ok(formatFirebaseAuthError({ code: 'auth/network-request-failed' }).includes('网络'));
});
