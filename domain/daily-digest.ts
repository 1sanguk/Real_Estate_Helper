export const KAKAO_TEXT_MAX_LENGTH = 200;

const ITEM_MAX_LENGTH = 38;
const ELLIPSIS = '…';

export type DigestNotificationKind = 'new_match' | 'deadline' | 'listing_changed';

export type DigestNotification = {
  kind: DigestNotificationKind;
  message: string;
};

export type DigestSyncStatus = 'succeeded' | 'failed' | 'running' | 'missing';

export type DailyDigestInput = {
  now: Date;
  notifications: DigestNotification[];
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

const KIND_LABELS: Record<DigestNotificationKind, string> = {
  deadline: '마감임박',
  new_match: '새 공고',
  listing_changed: '변경',
};

// 마감 임박이 가장 급하므로 먼저 보여준다.
const KIND_PRIORITY: DigestNotificationKind[] = ['deadline', 'new_match', 'listing_changed'];

const SYNC_STATUS_NOTICES: Record<DigestSyncStatus, string | null> = {
  succeeded: null,
  running: '※ 오늘 공고 수집이 아직 끝나지 않았습니다.',
  failed: '※ 오늘 공고 수집이 실패했습니다. Actions 로그를 확인하세요.',
  missing: '※ 공고 수집 기록을 찾지 못했습니다.',
};

const REPORT_FAILURE_NOTICE = '※ 노션 상세 리포트 생성에 실패했습니다.';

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

function countByKind(notifications: DigestNotification[]): string {
  return KIND_PRIORITY.map((kind) => `${KIND_LABELS[kind]} ${notifications.filter((item) => item.kind === kind).length}`).join(' · ');
}

function sortByPriority(notifications: DigestNotification[]): DigestNotification[] {
  return [...notifications].sort((left, right) => KIND_PRIORITY.indexOf(left.kind) - KIND_PRIORITY.indexOf(right.kind));
}

/**
 * 카카오톡 텍스트 템플릿(최대 200자)에 들어가는 하루치 공고 알림 요약을 만든다.
 * 알림이 없어도 매일 수신 여부를 확인할 수 있도록 빈 요약을 만든다.
 */
export function buildDailyDigestText({ now, notifications, syncStatus, reportPublished = true }: DailyDigestInput): string {
  const header = [`[공공주택 알림] ${formatKoreanDate(now)}`];
  const syncNotice = SYNC_STATUS_NOTICES[syncStatus];
  if (syncNotice) header.push(syncNotice);
  if (!reportPublished) header.push(REPORT_FAILURE_NOTICE);

  if (!notifications.length) return [...header, '새 알림이 없습니다.'].join('\n');

  header.push(countByKind(notifications));
  const lines = [...header];
  const items = sortByPriority(notifications);
  for (const [index, item] of items.entries()) {
    const line = `- [${KIND_LABELS[item.kind]}] ${truncate(item.message, ITEM_MAX_LENGTH)}`;
    const remainingAfterLine = items.length - index - 1;
    // 뒤에 남는 항목이 있으면 "외 N건" 줄이 들어갈 자리를 미리 남겨 둔다.
    const reservedLength = remainingAfterLine ? overflowLine(remainingAfterLine).length + 1 : 0;
    if ([...lines, line].join('\n').length + reservedLength > KAKAO_TEXT_MAX_LENGTH) {
      lines.push(overflowLine(items.length - index));
      break;
    }
    lines.push(line);
  }
  return lines.join('\n');
}
