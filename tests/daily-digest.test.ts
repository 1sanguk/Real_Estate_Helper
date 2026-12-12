import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDailyDigestText,
  KAKAO_TEXT_MAX_LENGTH,
  resolveDigestSyncStatus,
  type DigestCandidate,
} from '../domain/daily-digest.ts';

const NOW = new Date('2026-12-12T00:30:00Z');

void test('후보가 없어도 매일 수신을 확인할 수 있는 요약을 만든다', () => {
  assert.equal(
    buildDailyDigestText({ now: NOW, candidates: [], syncStatus: 'succeeded' }),
    '[공공주택 알림] 12. 12.\n서울·판교 투룸 이상 지원 후보가 없습니다.',
  );
});

void test('수집 실패를 요약 맨 위에 알린다', () => {
  const text = buildDailyDigestText({ now: NOW, candidates: [], syncStatus: 'failed' });
  assert.match(text.split('\n')[1], /수집이 실패했습니다/);
});

void test('추천·확인 필요 건수와 새 공고 표시를 보여준다', () => {
  const candidates: DigestCandidate[] = [
    { tier: 'recommended', title: '판교 행복주택 입주자 모집', isNew: true },
    { tier: 'needs-check', title: '서울 매입임대 예비입주자 모집', isNew: false },
  ];
  const lines = buildDailyDigestText({ now: NOW, candidates, syncStatus: 'succeeded' }).split('\n');
  assert.equal(lines[1], '서울·판교 투룸↑ 추천 1 · 확인 1 (새 1)');
  assert.equal(lines[2], '- [추천·NEW] 판교 행복주택 입주자 모집');
  assert.equal(lines[3], '- [확인 필요] 서울 매입임대 예비입주자 모집');
});

void test('카카오 텍스트 한도를 넘으면 남은 건수로 줄인다', () => {
  const candidates: DigestCandidate[] = Array.from({ length: 12 }, (_, index) => ({
    tier: 'recommended',
    title: `서울 지역 청년 매입임대주택 입주자 모집 공고 제${index + 1}차 추가 모집 및 예비입주자 모집`,
    isNew: false,
  }));
  const text = buildDailyDigestText({ now: NOW, candidates, syncStatus: 'succeeded' });
  assert.ok(text.length <= KAKAO_TEXT_MAX_LENGTH, `길이 ${text.length}`);
  assert.match(text.split('\n').at(-1) ?? '', /^외 \d+건$/);
  assert.ok(text.includes('…'));
});

void test('하루 넘게 수집 기록이 없으면 누락으로 본다', () => {
  assert.equal(resolveDigestSyncStatus(null, NOW), 'missing');
  assert.equal(resolveDigestSyncStatus({ status: 'succeeded', started_at: '2026-12-10T00:30:00Z' }, NOW), 'missing');
  assert.equal(resolveDigestSyncStatus({ status: 'failed', started_at: '2026-12-12T00:10:00Z' }, NOW), 'failed');
});
