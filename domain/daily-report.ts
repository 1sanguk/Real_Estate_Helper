import type { DigestNotificationKind, DigestSyncStatus } from './daily-digest.ts';

export type ReportListing = {
  sourceListingId: string;
  title: string;
  agency: string;
  applicationPeriod?: string;
  status: string;
  sourceUrl: string;
  matchStatus?: string;
  matchReason?: string;
};

export type ReportNotification = {
  kind: DigestNotificationKind;
  message: string;
  listing?: ReportListing;
};

export type ReportSection = {
  kind: DigestNotificationKind;
  heading: string;
  items: ReportNotification[];
};

export type AgencyActiveCount = {
  agency: string;
  activeCount: number;
};

export type DailyReport = {
  reportDate: string;
  title: string;
  syncStatus: DigestSyncStatus;
  syncStatusLabel: string;
  counts: Record<DigestNotificationKind, number>;
  sections: ReportSection[];
  agencyCounts: AgencyActiveCount[];
};

export type DailyReportInput = {
  now: Date;
  syncStatus: DigestSyncStatus;
  notifications: ReportNotification[];
  activeListingAgencies: string[];
};

export const REPORT_AGENCIES = ['LH', 'SH', 'HUG'] as const;

export const SYNC_STATUS_LABELS: Record<DigestSyncStatus, string> = {
  succeeded: '성공',
  failed: '실패',
  running: '진행중',
  missing: '기록없음',
};

const SECTION_ORDER: Array<{ kind: DigestNotificationKind; heading: string }> = [
  { kind: 'deadline', heading: '마감 임박' },
  { kind: 'new_match', heading: '새로 조건에 맞는 공고' },
  { kind: 'listing_changed', heading: '관심 공고 변경' },
];

/** 한국 시간 기준 YYYY-MM-DD 날짜를 만든다. */
export function koreanDateString(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function countActiveListingsByAgency(agencies: string[]): AgencyActiveCount[] {
  return REPORT_AGENCIES.map((agency) => ({
    agency,
    activeCount: agencies.filter((item) => item === agency).length,
  }));
}

/** 하루치 알림을 종류별 섹션으로 묶어 상세 리포트 모델을 만든다. */
export function buildDailyReport({ now, syncStatus, notifications, activeListingAgencies }: DailyReportInput): DailyReport {
  const reportDate = koreanDateString(now);
  const sections = SECTION_ORDER.map(({ kind, heading }) => ({
    kind,
    heading,
    items: notifications.filter((item) => item.kind === kind),
  }));
  return {
    reportDate,
    title: `${reportDate} 공공주택 리포트`,
    syncStatus,
    syncStatusLabel: SYNC_STATUS_LABELS[syncStatus],
    counts: {
      deadline: sections[0]!.items.length,
      new_match: sections[1]!.items.length,
      listing_changed: sections[2]!.items.length,
    },
    sections,
    agencyCounts: countActiveListingsByAgency(activeListingAgencies),
  };
}
