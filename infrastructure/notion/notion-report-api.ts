import { PREFERRED_AREA_LABELS, type ApplicationCandidate } from '../../domain/application-candidates.ts';
import { createRetryingFetch } from '../http/retrying-fetch.ts';
import { PREFERENCE_SUMMARY, type DailyReport } from '../../domain/daily-report.ts';

export const NOTION_API_BASE_URL = 'https://api.notion.com/v1';
export const NOTION_API_VERSION = '2022-06-28';

const REQUEST_TIMEOUT_MS = 20_000;
const MAX_RICH_TEXT_LENGTH = 2_000;
// Notion은 페이지 생성 요청 하나에 블록을 100개까지만 받는다.
const MAX_ITEMS_PER_SECTION = 25;

type FetchLike = typeof fetch;

type RichText = {
  type: 'text';
  text: { content: string; link: { url: string } | null };
  annotations?: { bold?: boolean; color?: string };
};

export type NotionBlock = Record<string, unknown> & { object: 'block'; type: string };

export type NotionReportClientOptions = {
  token: string;
  databaseId: string;
  fetchImpl?: FetchLike;
  /** 일시적 오류 재시도 대기 시간 기준(테스트용) */
  retryBaseDelayMs?: number;
};

export class NotionApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'NotionApiError';
    this.status = status;
  }
}

function text(content: string, options: { url?: string; bold?: boolean; color?: string } = {}): RichText {
  return {
    type: 'text',
    text: { content: content.slice(0, MAX_RICH_TEXT_LENGTH), link: options.url ? { url: options.url } : null },
    annotations: { bold: options.bold ?? false, color: options.color ?? 'default' },
  };
}

function block(type: string, richText: RichText[]): NotionBlock {
  return { object: 'block', type, [type]: { rich_text: richText } };
}

function areaDetail(candidate: ApplicationCandidate): string {
  if (candidate.maxExclusiveAreaSqm !== undefined) return `최대 전용 ${candidate.maxExclusiveAreaSqm}㎡`;
  return candidate.roomFit === 'fits' ? '공고문에 방 2개 이상 표기' : '평형 미확인';
}

function candidateDetails(candidate: ApplicationCandidate): string {
  return ` — ${[
    candidate.agency,
    candidate.program,
    PREFERRED_AREA_LABELS[candidate.preferredArea],
    areaDetail(candidate),
    candidate.applicationPeriod ? `접수 ${candidate.applicationPeriod}` : '접수기간 미확인',
    `판정: ${candidate.matchStatus}`,
  ].join(' · ')}`;
}

function candidateBlock(candidate: ApplicationCandidate): NotionBlock {
  const richText: RichText[] = [];
  if (candidate.isNew) richText.push(text('NEW ', { bold: true, color: 'red' }));
  richText.push(text(candidate.title, { url: candidate.sourceUrl, bold: true }), text(candidateDetails(candidate)));
  if (candidate.matchReason) richText.push(text(`\n판정 근거: ${candidate.matchReason}`, { color: 'gray' }));
  return block('bulleted_list_item', richText);
}

/** 상세 리포트를 Notion 페이지 본문 블록으로 바꾼다. */
export function buildReportBlocks(report: DailyReport): NotionBlock[] {
  const agencySummary = report.agencyCounts.map((item) => `${item.agency} ${item.activeCount}건`).join(' · ');
  const blocks: NotionBlock[] = [
    block('heading_2', [text('수집 현황')]),
    block('bulleted_list_item', [text(`수집 상태: ${report.syncStatusLabel}`, { bold: report.syncStatus !== 'succeeded', color: report.syncStatus === 'succeeded' ? 'default' : 'red' })]),
    block('bulleted_list_item', [text(`기관별 진행 중 주택 공고: ${agencySummary}`)]),
    block('bulleted_list_item', [text(`지원 조건: ${PREFERENCE_SUMMARY}, 자격 판정 "가능성 있음"·"추가 확인"`)]),
  ];

  const hasCandidates = report.sections.some((section) => section.items.length);
  if (!hasCandidates) {
    blocks.push(block('paragraph', [text('오늘은 조건에 맞는 지원 후보가 없습니다.')]));
    return blocks;
  }

  for (const section of report.sections) {
    if (!section.items.length) continue;
    blocks.push(block('heading_2', [text(`${section.heading} (${section.items.length})`)]));
    blocks.push(block('paragraph', [text(section.description, { color: 'gray' })]));
    blocks.push(...section.items.slice(0, MAX_ITEMS_PER_SECTION).map(candidateBlock));
    const hidden = section.items.length - MAX_ITEMS_PER_SECTION;
    if (hidden > 0) blocks.push(block('paragraph', [text(`외 ${hidden}건은 사이트 공고 목록에서 확인하세요.`, { color: 'gray' })]));
  }
  return blocks;
}

function reportProperties(report: DailyReport) {
  return {
    제목: { title: [text(report.title)] },
    날짜: { date: { start: report.reportDate } },
    '수집 상태': { select: { name: report.syncStatusLabel } },
    추천: { number: report.counts.recommended },
    '확인 필요': { number: report.counts.needsCheck },
    '새 공고': { number: report.counts.newCandidates },
  };
}

export class NotionReportClient {
  readonly #token: string;
  readonly #databaseId: string;
  readonly #fetch: FetchLike;

  constructor({ token, databaseId, fetchImpl = fetch, retryBaseDelayMs }: NotionReportClientOptions) {
    this.#token = token;
    this.#databaseId = databaseId;
    this.#fetch = createRetryingFetch(fetchImpl, { timeoutMs: REQUEST_TIMEOUT_MS, baseDelayMs: retryBaseDelayMs });
  }

  async #request<T>(method: 'POST' | 'PATCH', path: string, body: unknown): Promise<T> {
    const response = await this.#fetch(`${NOTION_API_BASE_URL}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.#token}`,
        'content-type': 'application/json',
        'notion-version': NOTION_API_VERSION,
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => ({})) as { code?: string; message?: string };
      throw new NotionApiError(`Notion API 실패(${path}): ${[detail.code, detail.message].filter(Boolean).join(' ') || `HTTP ${response.status}`}`, response.status);
    }
    return (await response.json()) as T;
  }

  async #archiveReportsOfDate(reportDate: string): Promise<void> {
    const existing = await this.#request<{ results: Array<{ id: string }> }>('POST', `/databases/${this.#databaseId}/query`, {
      filter: { property: '날짜', date: { equals: reportDate } },
    });
    for (const page of existing.results) await this.#request('PATCH', `/pages/${page.id}`, { archived: true });
  }

  /** 같은 날짜 리포트가 이미 있으면(재실행) 보관 처리하고 새로 만든 뒤 페이지 주소를 돌려준다. */
  async publishDailyReport(report: DailyReport): Promise<string> {
    await this.#archiveReportsOfDate(report.reportDate);
    const page = await this.#request<{ url: string }>('POST', '/pages', {
      parent: { database_id: this.#databaseId },
      properties: reportProperties(report),
      children: buildReportBlocks(report),
    });
    return page.url;
  }
}
