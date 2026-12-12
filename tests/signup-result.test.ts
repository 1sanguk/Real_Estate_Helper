import assert from 'node:assert/strict';
import test from 'node:test';
import { classifySignupResult } from '../features/auth/signup-result.ts';

void test('세션이 바로 생기면 가입과 로그인이 끝난 것으로 본다', () => {
  assert.equal(classifySignupResult({ user: { identities: [{}] }, session: {} }), 'signed-in');
});

void test('새 계정이 만들어지고 세션이 없으면 이메일 인증을 기다린다', () => {
  assert.equal(classifySignupResult({ user: { identities: [{}] }, session: null }), 'verify-email');
});

void test('identities가 비어 있으면 이미 가입된 이메일로 판단한다', () => {
  assert.equal(classifySignupResult({ user: { identities: [] }, session: null }), 'existing-email');
});
