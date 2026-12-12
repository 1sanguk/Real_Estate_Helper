import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDailyDigestText,
  KAKAO_TEXT_MAX_LENGTH,
  resolveDigestSyncStatus,
  type DigestNotification,
} from '../domain/daily-digest.ts';

const NOW = new Date('2026-12-12T00:30:00Z');

void test('알림이 없어도 매일 수신을 확인할 수 있는 요약을 만든다', () => {
  assert.equal(
    buildDailyDigestText({ now: NOW, notifications: [], syncStatus: 'succeeded' }),
    '[공공주택 알림] 12. 12.\n새 알림이 없습니다.',
  );
});

void test('수집 실패를 요약 맨 위에 알린다', () => {
  const text = buildDailyDigestText({ now: NOW, notifications: [], syncStatus: 'failed' });
  assert.match(text.split('\n')[1], /수집이 실패했습니다/);
});

void test('마감 임박 알림을 먼저 보여주고 종류별 건수를 센다', () => {
  const notifications: DigestNotification[] = [
    { kind: 'new_match', message: '청년 매입임대 입주자 모집' },
    { kind: 'deadline', message: '행복주택 공고가 2일 후 마감됩니다.' },
  ];
  const lines = buildDailyDigestText({ now: NOW, notifications, syncStatus: 'succeeded' }).split('\n');
  assert.equal(lines[1], '마감임박 1 · 새 공고 1 · 변경 0');
  assert.equal(lines[2], '- [마감임박] 행복주택 공고가 2일 후 마감됩니다.');
  assert.equal(lines[3], '- [새 공고] 청년 매입임대 입주자 모집');
});

void test('카카오 텍스트 한도를 넘으면 남은 건수로 줄인다', () => {
  const notifications: DigestNotification[] = Array.from({ length: 12 }, (_, index) => ({
    kind: 'new_match',
    message: `서울 지역 청년 매입임대주택 입주자 모집 공고 제${index + 1}차 추가 모집 및 예비입주자 모집`,
  }));
  const text = buildDailyDigestText({ now: NOW, notifications, syncStatus: 'succeeded' });
  assert.ok(text.length <= KAKAO_TEXT_MAX_LENGTH, `길이 ${text.length}`);
  assert.match(text.split('\n').at(-1) ?? '', /^외 \d+건$/);
  assert.ok(text.includes('…'));
});

void test('하루 넘게 수집 기록이 없으면 누락으로 본다', () => {
  assert.equal(resolveDigestSyncStatus(null, NOW), 'missing');
  assert.equal(resolveDigestSyncStatus({ status: 'succeeded', started_at: '2026-12-10T00:30:00Z' }, NOW), 'missing');
  assert.equal(resolveDigestSyncStatus({ status: 'failed', started_at: '2026-12-12T00:10:00Z' }, NOW), 'failed');
});
