import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CLOSED_LISTING_STATUS,
  EXCLUDED_LISTING_STATUS,
  isHousingAnnouncement,
  koreanTodayDigits,
  reconcileMissingListings,
  resolveEffectiveStatus,
  resolveListingDeadline,
} from '../domain/listing-lifecycle.ts';

const TODAY = '20261212';

void test('LH 상가·토지 공고는 주택 공고가 아니다', () => {
  assert.equal(isHousingAnnouncement({ UPP_AIS_TP_NM: '상가', AIS_TP_CD_NM: '임대상가(추첨)' }), false);
  assert.equal(isHousingAnnouncement({ UPP_AIS_TP_NM: '토지', AIS_TP_CD_NM: '토지' }), false);
  assert.equal(isHousingAnnouncement({ UPP_AIS_TP_NM: '임대주택', AIS_TP_CD_NM: '국민임대' }), true);
  assert.equal(isHousingAnnouncement({ UPP_AIS_TP_NM: '주거복지', AIS_TP_CD_NM: '매입임대' }), true);
  assert.equal(isHousingAnnouncement({ AIS_TP_CD_NM: '근린상업시설용지' }), false);
});

void test('공고 마감일을 우선하고 없으면 접수기간 끝날을 쓴다', () => {
  assert.equal(resolveListingDeadline({ closingDate: '2026.11.24', applicationPeriod: '2026-12-01~2026-12-31' }), '20261124');
  assert.equal(resolveListingDeadline({ applicationPeriod: '2026-12-15~2026-12-17' }), '20261217');
  assert.equal(resolveListingDeadline({ applicationPeriod: '상시' }), undefined);
});

void test('마감일이 지난 진행 중 공고만 접수마감으로 바꾼다', () => {
  assert.equal(resolveEffectiveStatus('공고중', '20261211', TODAY), CLOSED_LISTING_STATUS);
  assert.equal(resolveEffectiveStatus('공고중', TODAY, TODAY), '공고중');
  assert.equal(resolveEffectiveStatus('공고중', undefined, TODAY), '공고중');
  assert.equal(resolveEffectiveStatus('접수마감', '20261101', TODAY), '접수마감');
});

void test('이번 수집에 없는 진행 중 공고를 정리한다', () => {
  const updates = reconcileMissingListings([
    { sourceListingId: 'collected', agency: 'LH', status: '공고중', closingDate: '2026.01.01' },
    { sourceListingId: 'shop', agency: 'LH', status: '공고중', upperCategory: '상가' },
    { sourceListingId: 'expired', agency: 'LH', status: '공고중', closingDate: '2026.10.21' },
    { sourceListingId: 'first-come', agency: 'LH', status: '공고중', closingDate: '2027.07.15' },
    { sourceListingId: 'unknown', agency: 'SH', status: '접수중' },
    { sourceListingId: 'done', agency: 'SH', status: '접수마감', applicationPeriod: '2026-01-01~2026-01-02' },
  ], new Set(['collected']), TODAY);
  assert.deepEqual(updates, [
    { sourceListingId: 'shop', status: EXCLUDED_LISTING_STATUS },
    { sourceListingId: 'expired', status: CLOSED_LISTING_STATUS },
  ]);
});

void test('마감일을 모르는 공고는 게시 후 30일이 지나야 접수마감으로 본다', () => {
  const updates = reconcileMissingListings([
    { sourceListingId: 'old', agency: 'SH', status: '공고중', publishedAt: '2026-11-11' },
    { sourceListingId: 'recent', agency: 'SH', status: '공고중', publishedAt: '2026-11-12' },
    { sourceListingId: 'no-date', agency: 'SH', status: '공고중' },
  ], new Set(), TODAY);
  assert.deepEqual(updates, [{ sourceListingId: 'old', status: CLOSED_LISTING_STATUS }]);
});

void test('한국 시간 기준 오늘 날짜를 쓴다', () => {
  assert.equal(koreanTodayDigits(new Date('2026-12-11T16:30:00Z')), '20261212');
});
