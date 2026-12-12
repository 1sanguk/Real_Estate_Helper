import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchAllRows } from '../infrastructure/supabase/fetch-all-rows.ts';

function pagedSource(total: number) {
  const requested: Array<[number, number]> = [];
  const rows = Array.from({ length: total }, (_, index) => ({ id: index }));
  const fetchPage = async (from: number, to: number) => {
    requested.push([from, to]);
    return { data: rows.slice(from, to + 1), error: null };
  };
  return { requested, fetchPage };
}

void test('한 페이지 크기를 넘는 행을 이어서 모두 읽는다', async () => {
  const { requested, fetchPage } = pagedSource(7);
  const rows = await fetchAllRows(fetchPage, 3);
  assert.equal(rows.length, 7);
  assert.deepEqual(requested, [[0, 2], [3, 5], [6, 8]]);
});

void test('행 수가 페이지 크기로 나눠떨어지면 빈 페이지를 확인하고 멈춘다', async () => {
  const { requested, fetchPage } = pagedSource(6);
  const rows = await fetchAllRows(fetchPage, 3);
  assert.equal(rows.length, 6);
  assert.equal(requested.length, 3);
});

void test('조회 오류는 숨기지 않고 던진다', async () => {
  const failure = new Error('조회 실패');
  await assert.rejects(fetchAllRows(async () => ({ data: null, error: failure }), 3), failure);
});
