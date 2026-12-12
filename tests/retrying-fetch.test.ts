import assert from 'node:assert/strict';
import test from 'node:test';
import { createRetryingFetch } from '../infrastructure/http/retrying-fetch.ts';

const noWait = async () => {};

function scriptedFetch(outcomes: Array<number | Error>) {
  const calls: Array<AbortSignal | null | undefined> = [];
  const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(init?.signal);
    const outcome = outcomes.shift();
    if (outcome instanceof Error) throw outcome;
    return new Response('{}', { status: outcome ?? 200 });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

void test('접속 오류가 나면 다시 시도해 성공 응답을 돌려준다', async () => {
  const { fetchImpl, calls } = scriptedFetch([new TypeError('fetch failed'), 200]);
  const response = await createRetryingFetch(fetchImpl, { timeoutMs: 1_000, wait: noWait })('https://example.test');
  assert.equal(response.status, 200);
  assert.equal(calls.length, 2);
  assert.notEqual(calls[0], calls[1], '시도마다 새 제한 시간을 적용한다');
});

void test('일시적 응답은 재시도하고 그 밖의 오류 응답은 바로 돌려준다', async () => {
  const retried = scriptedFetch([503, 429, 200]);
  assert.equal((await createRetryingFetch(retried.fetchImpl, { timeoutMs: 1_000, wait: noWait })('https://example.test')).status, 200);
  assert.equal(retried.calls.length, 3);

  const immediate = scriptedFetch([401]);
  assert.equal((await createRetryingFetch(immediate.fetchImpl, { timeoutMs: 1_000, wait: noWait })('https://example.test')).status, 401);
  assert.equal(immediate.calls.length, 1);
});

void test('마지막 시도까지 실패하면 그 오류를 그대로 던진다', async () => {
  const delays: number[] = [];
  const { fetchImpl, calls } = scriptedFetch([new TypeError('a'), new TypeError('b'), new TypeError('last')]);
  const retryingFetch = createRetryingFetch(fetchImpl, { timeoutMs: 1_000, baseDelayMs: 100, wait: async (ms) => { delays.push(ms); } });
  await assert.rejects(retryingFetch('https://example.test'), /last/);
  assert.equal(calls.length, 3);
  assert.deepEqual(delays, [100, 200]);
});
