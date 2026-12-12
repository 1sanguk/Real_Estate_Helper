import { CANDIDATE_TIER_LABELS, type CandidateTier } from './application-candidates.ts';

export const KAKAO_TEXT_MAX_LENGTH = 200;

const ITEM_MAX_LENGTH = 34;
const ELLIPSIS = '…';
const NEW_BADGE = '·NEW';

export type DigestCandidate = {
  tier: CandidateTier;
  title: string;
  isNew: boolean;
};

export type DigestSyncStatus = 'succeeded' | 'failed' | 'running' | 'missing';

export type DailyDigestInput = {
  now: Date;
  /** 추천 → 확인 필요 순으로 정렬된 지원 후보 */
  candidates: DigestCandidate[];
  syncStatus: DigestSyncStatus;
  /** Notion 상세 리포트를 만들지 못했으면 false. 링크가 사이트로 대체됐음을 알린다. */
  reportPublished?: boolean;
};

export type LatestSyncRun = {
  status: 'running' | 'succeeded' | 'failed';
  started_at: string;
};

const SYNC_RUN_FRESHNESS_MS = 24 * 60 * 60 * 1000;

/** 하루 안에 실행된 수집 기록이 없으면 수집이 돌지 않은 것으로 본다. */
export function resolveDigestSyncStatus(latestRun: LatestSyncRun | null, now: Date): DigestSyncStatus {
  if (!latestRun) return 'missing';
  const age = now.getTime() - new Date(latestRun.started_at).getTime();
  return age > SYNC_RUN_FRESHNESS_MS ? 'missing' : latestRun.status;
}

const SYNC_STATUS_NOTICES: Record<DigestSyncStatus, string | null> = {
  succeeded: null,
  running: '※ 오늘 공고 수집이 아직 끝나지 않았습니다.',
  failed: '※ 오늘 공고 수집이 실패했습니다. Actions 로그를 확인하세요.',
  missing: '※ 공고 수집 기록을 찾지 못했습니다.',
};

const REPORT_FAILURE_NOTICE = '※ 노션 상세 리포트 생성에 실패했습니다.';
const NO_CANDIDATE_LINE = '서울·판교 투룸 이상 지원 후보가 없습니다.';

function formatKoreanDate(now: Date): string {
  return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric' }).format(now);
}

function truncate(text: string, maxLength: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength - 1)}${ELLIPSIS}` : normalized;
}

function overflowLine(count: number): string {
  return `외 ${count}건`;
}

function summaryLine(candidates: DigestCandidate[]): string {
  const recommended = candidates.filter((item) => item.tier === 'recommended').length;
  const newCount = candidates.filter((item) => item.isNew).length;
  return `서울·판교 투룸↑ 추천 ${recommended} · 확인 ${candidates.length - recommended} (새 ${newCount})`;
}

function candidateLine(candidate: DigestCandidate): string {
  const label = `${CANDIDATE_TIER_LABELS[candidate.tier]}${candidate.isNew ? NEW_BADGE : ''}`;
  return `- [${label}] ${truncate(candidate.title, ITEM_MAX_LENGTH)}`;
}

/**
 * 카카오톡 텍스트 템플릿(최대 200자)에 들어가는 지원 후보 요약을 만든다.
 * 후보가 없어도 매일 수신 여부를 확인할 수 있도록 빈 요약을 만든다.
 */
export function buildDailyDigestText({ now, candidates, syncStatus, reportPublished = true }: DailyDigestInput): string {
  const lines = [`[공공주택 알림] ${formatKoreanDate(now)}`];
  const syncNotice = SYNC_STATUS_NOTICES[syncStatus];
  if (syncNotice) lines.push(syncNotice);
  if (!reportPublished) lines.push(REPORT_FAILURE_NOTICE);

  if (!candidates.length) return [...lines, NO_CANDIDATE_LINE].join('\n');

  lines.push(summaryLine(candidates));
  for (const [index, candidate] of candidates.entries()) {
    const line = candidateLine(candidate);
    const remainingAfterLine = candidates.length - index - 1;
    // 뒤에 남는 항목이 있으면 "외 N건" 줄이 들어갈 자리를 미리 남겨 둔다.
    const reservedLength = remainingAfterLine ? overflowLine(remainingAfterLine).length + 1 : 0;
    if ([...lines, line].join('\n').length + reservedLength > KAKAO_TEXT_MAX_LENGTH) {
      lines.push(overflowLine(candidates.length - index));
      break;
    }
    lines.push(line);
  }
  return lines.join('\n');
}
