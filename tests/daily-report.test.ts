import assert from 'node:assert/strict';
import test from 'node:test';
import type { ApplicationCandidate } from '../domain/application-candidates.ts';
import { buildDailyReport, koreanDateString } from '../domain/daily-report.ts';
import {
  buildReportBlocks,
  NOTION_API_BASE_URL,
  NOTION_API_VERSION,
  NotionReportClient,
} from '../infrastructure/notion/notion-report-api.ts';

const NOW = new Date('2026-12-11T16:30:00Z');

const recommended: ApplicationCandidate = {
  sourceListingId: 'LH-1',
  title: '성남판교 행복주택 입주자 모집',
  agency: 'LH',
  program: '행복주택',
  status: '공고중',
  applicationPeriod: '2026-12-15~2026-12-17',
  sourceUrl: 'https://apply.lh.or.kr/notice/1',
  matchStatus: '가능성 있음',
  matchReason: '나이와 무주택 조건을 충족합니다.',
  tier: 'recommended',
  preferredArea: 'pangyo',
  roomFit: 'fits',
  maxExclusiveAreaSqm: 59.8,
  isNew: true,
};

const needsCheck: ApplicationCandidate = {
  ...recommended,
  sourceListingId: 'SH-1',
  title: '서울 매입임대 입주자 모집',
  agency: 'SH',
  tier: 'needs-check',
  preferredArea: 'seoul',
  roomFit: 'unknown',
  maxExclusiveAreaSqm: undefined,
  isNew: false,
};

void test('한국 시간 기준 날짜로 리포트를 만든다', () => {
  assert.equal(koreanDateString(NOW), '2026-12-12');
  const report = buildDailyReport({ now: NOW, syncStatus: 'succeeded', candidates: [recommended, needsCheck], activeListingAgencies: ['LH', 'LH', 'SH'] });
  assert.equal(report.title, '2026-12-12 공공주택 리포트');
  assert.deepEqual(report.counts, { recommended: 1, needsCheck: 1, newCandidates: 1 });
  assert.deepEqual(report.agencyCounts, [
    { agency: 'LH', activeCount: 2 },
    { agency: 'SH', activeCount: 1 },
    { agency: 'HUG', activeCount: 0 },
  ]);
  assert.deepEqual(report.sections.map((section) => section.tier), ['recommended', 'needs-check']);
});

void test('리포트 블록에 원문 링크, 지역·평형, 판정 근거를 넣는다', () => {
  const report = buildDailyReport({ now: NOW, syncStatus: 'succeeded', candidates: [recommended, needsCheck], activeListingAgencies: [] });
  const serialized = JSON.stringify(buildReportBlocks(report));
  assert.ok(serialized.includes('"url":"https://apply.lh.or.kr/notice/1"'));
  assert.ok(serialized.includes('판교 · 최대 전용 59.8㎡'));
  assert.ok(serialized.includes('서울 · 평형 미확인'));
  assert.ok(serialized.includes('판정 근거: 나이와 무주택 조건을 충족합니다.'));
  assert.ok(serialized.includes('지원 추천 (1)'));
  assert.ok(serialized.includes('NEW '));
});

void test('후보가 없는 날도 수집 현황과 안내를 남긴다', () => {
  const report = buildDailyReport({ now: NOW, syncStatus: 'failed', candidates: [], activeListingAgencies: [] });
  const serialized = JSON.stringify(buildReportBlocks(report));
  assert.ok(serialized.includes('수집 상태: 실패'));
  assert.ok(serialized.includes('오늘은 조건에 맞는 지원 후보가 없습니다.'));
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
  const report = buildDailyReport({ now: NOW, syncStatus: 'succeeded', candidates: [recommended], activeListingAgencies: [] });
  const url = await client.publishDailyReport(report);

  assert.equal(url, 'https://www.notion.so/new-page');
  assert.equal(requests[0]?.url, `${NOTION_API_BASE_URL}/databases/db-1/query`);
  assert.deepEqual(requests[0]?.body, { filter: { property: '날짜', date: { equals: '2026-12-12' } } });
  assert.equal(requests[0]?.headers['notion-version'], NOTION_API_VERSION);
  assert.deepEqual([requests[1]?.method, requests[1]?.url, requests[1]?.body], ['PATCH', `${NOTION_API_BASE_URL}/pages/old-page`, { archived: true }]);
  const createBody = requests[2]!.body;
  assert.deepEqual(createBody.parent, { database_id: 'db-1' });
  const properties = createBody.properties as Record<string, unknown>;
  assert.deepEqual([properties['추천'], properties['확인 필요'], properties['새 공고']], [{ number: 1 }, { number: 0 }, { number: 1 }]);
});
