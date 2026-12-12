import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDailyReport, koreanDateString, type ReportNotification } from '../domain/daily-report.ts';
import {
  buildReportBlocks,
  NOTION_API_BASE_URL,
  NOTION_API_VERSION,
  NotionReportClient,
} from '../infrastructure/notion/notion-report-api.ts';

const NOW = new Date('2026-12-11T16:30:00Z');

const listing = {
  sourceListingId: 'LH-1',
  title: '서울 4차 청년 매입임대 예비입주자 모집',
  agency: 'LH',
  applicationPeriod: '2026-12-15~2026-12-17',
  status: '공고중',
  sourceUrl: 'https://apply.lh.or.kr/notice/1',
  matchStatus: '가능성 있음',
  matchReason: '나이와 무주택 조건을 충족합니다.',
};

const notifications: ReportNotification[] = [
  { kind: 'new_match', message: listing.title, listing },
  { kind: 'deadline', message: '행복주택 공고가 2일 후 마감됩니다.' },
];

void test('한국 시간 기준 날짜로 리포트를 만든다', () => {
  assert.equal(koreanDateString(NOW), '2026-12-12');
  const report = buildDailyReport({ now: NOW, syncStatus: 'succeeded', notifications, activeListingAgencies: ['LH', 'LH', 'SH'] });
  assert.equal(report.title, '2026-12-12 공공주택 리포트');
  assert.deepEqual(report.counts, { deadline: 1, new_match: 1, listing_changed: 0 });
  assert.deepEqual(report.agencyCounts, [
    { agency: 'LH', activeCount: 2 },
    { agency: 'SH', activeCount: 1 },
    { agency: 'HUG', activeCount: 0 },
  ]);
  assert.deepEqual(report.sections.map((section) => section.kind), ['deadline', 'new_match', 'listing_changed']);
});

void test('리포트 블록에 공고 원문 링크와 판정 근거를 넣는다', () => {
  const report = buildDailyReport({ now: NOW, syncStatus: 'succeeded', notifications, activeListingAgencies: [] });
  const blocks = buildReportBlocks(report);
  const serialized = JSON.stringify(blocks);
  assert.ok(serialized.includes('"url":"https://apply.lh.or.kr/notice/1"'));
  assert.ok(serialized.includes('판정 근거: 나이와 무주택 조건을 충족합니다.'));
  assert.ok(serialized.includes('마감 임박 (1)'));
  assert.ok(!serialized.includes('관심 공고 변경'));
});

void test('알림이 없는 날도 수집 현황과 안내를 남긴다', () => {
  const report = buildDailyReport({ now: NOW, syncStatus: 'failed', notifications: [], activeListingAgencies: [] });
  const serialized = JSON.stringify(buildReportBlocks(report));
  assert.ok(serialized.includes('수집 상태: 실패'));
  assert.ok(serialized.includes('오늘은 새 알림이 없습니다.'));
});

void test('같은 날짜 리포트를 보관 처리한 뒤 새 페이지를 만든다', async () => {
  const requests: Array<{ url: string; method: string; body: Record<string, unknown>; headers: Record<string, string> }> = [];
  const responses = [
    { results: [{ id: 'old-page' }] },
    { id: 'old-page' },
    { url: 'https://www.notion.so/new-page' },
  ];
  const client = new NotionReportClient({
    token: 'secret',
    databaseId: 'db-1',
    fetchImpl: (async (input: string | URL, init?: RequestInit) => {
      requests.push({
        url: input.toString(),
        method: init?.method ?? 'GET',
        body: JSON.parse(init?.body as string) as Record<string, unknown>,
        headers: init?.headers as Record<string, string>,
      });
      return new Response(JSON.stringify(responses.shift()), { status: 200 });
    }) as typeof fetch,
  });
  const report = buildDailyReport({ now: NOW, syncStatus: 'succeeded', notifications, activeListingAgencies: [] });
  const url = await client.publishDailyReport(report);

  assert.equal(url, 'https://www.notion.so/new-page');
  assert.equal(requests[0]?.url, `${NOTION_API_BASE_URL}/databases/db-1/query`);
  assert.deepEqual(requests[0]?.body, { filter: { property: '날짜', date: { equals: '2026-12-12' } } });
  assert.equal(requests[0]?.headers['notion-version'], NOTION_API_VERSION);
  assert.deepEqual([requests[1]?.method, requests[1]?.url, requests[1]?.body], ['PATCH', `${NOTION_API_BASE_URL}/pages/old-page`, { archived: true }]);
  const createBody = requests[2]!.body;
  assert.deepEqual(createBody.parent, { database_id: 'db-1' });
  assert.deepEqual((createBody.properties as Record<string, unknown>)['새 공고'], { number: 1 });
});
