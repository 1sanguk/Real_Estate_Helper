import type { ApplicationCandidate, CandidateTier } from './application-candidates.ts';
import type { DigestSyncStatus } from './daily-digest.ts';
import { TWO_ROOM_MIN_EXCLUSIVE_AREA_SQM } from './housing-preference.ts';

export type ReportSection = {
  tier: CandidateTier;
  heading: string;
  description: string;
  items: ApplicationCandidate[];
};

export type AgencyActiveCount = {
  agency: string;
  activeCount: number;
};

export type ReportCounts = {
  recommended: number;
  needsCheck: number;
  newCandidates: number;
};

export type DailyReport = {
  reportDate: string;
  title: string;
  syncStatus: DigestSyncStatus;
  syncStatusLabel: string;
  counts: ReportCounts;
  sections: ReportSection[];
  agencyCounts: AgencyActiveCount[];
};

export type DailyReportInput = {
  now: Date;
  syncStatus: DigestSyncStatus;
  candidates: ApplicationCandidate[];
  activeListingAgencies: string[];
};

export const REPORT_AGENCIES = ['LH', 'SH', 'HUG'] as const;

export const SYNC_STATUS_LABELS: Record<DigestSyncStatus, string> = {
  succeeded: '성공',
  failed: '실패',
  running: '진행중',
  missing: '기록없음',
};

export const PREFERENCE_SUMMARY = `서울·판교, 투룸(전용 ${TWO_ROOM_MIN_EXCLUSIVE_AREA_SQM}㎡) 이상`;

const SECTION_ORDER: Array<Omit<ReportSection, 'items'>> = [
  { tier: 'recommended', heading: '지원 추천', description: '자격 가능성이 있고 투룸 이상 평형이 확인된 공고' },
  { tier: 'needs-check', heading: '확인 필요', description: '자격 조건이나 평형을 공고문에서 더 확인해야 하는 공고' },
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

/** 지원 후보를 추천·확인 필요 섹션으로 묶어 상세 리포트 모델을 만든다. */
export function buildDailyReport({ now, syncStatus, candidates, activeListingAgencies }: DailyReportInput): DailyReport {
  const reportDate = koreanDateString(now);
  const sections = SECTION_ORDER.map((section) => ({
    ...section,
    items: candidates.filter((candidate) => candidate.tier === section.tier),
  }));
  return {
    reportDate,
    title: `${reportDate} 공공주택 리포트`,
    syncStatus,
    syncStatusLabel: SYNC_STATUS_LABELS[syncStatus],
    counts: {
      recommended: sections[0]!.items.length,
      needsCheck: sections[1]!.items.length,
      newCandidates: candidates.filter((candidate) => candidate.isNew).length,
    },
    sections,
    agencyCounts: countActiveListingsByAgency(activeListingAgencies),
  };
}
