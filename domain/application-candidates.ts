import { assessHousingPreference, type PreferenceApplicant, type PreferenceListing, type PreferredArea, type RoomFit } from './housing-preference.ts';
import { koreanTodayDigits, toDateDigits } from './listing-lifecycle.ts';

// 자격 판정 결과와 선호 조건(서울·판교, 투룸 이상)을 합쳐 실제로 지원할 후보만 고른다.

export const ELIGIBLE_MATCH_STATUS = '가능성 있음';
export const NEEDS_CHECK_MATCH_STATUS = '추가 확인';

export type CandidateTier = 'recommended' | 'needs-check';

export const CANDIDATE_TIER_LABELS: Record<CandidateTier, string> = {
  recommended: '추천',
  'needs-check': '확인 필요',
};

export const PREFERRED_AREA_LABELS: Record<PreferredArea, string> = {
  seoul: '서울',
  pangyo: '판교',
};

export type CandidateSource = PreferenceListing & {
  sourceListingId: string;
  agency: string;
  program: string;
  status: string;
  applicationPeriod?: string;
  publishedAt?: string;
  sourceUrl: string;
  matchStatus: string;
  matchReason?: string;
};

export type ApplicationCandidate = Omit<CandidateSource, 'addresses' | 'areaTexts' | 'documentTexts' | 'region'> & {
  tier: CandidateTier;
  preferredArea: PreferredArea;
  roomFit: RoomFit;
  maxExclusiveAreaSqm?: number;
  /** 지난 요약 이후 새로 게시된 공고 */
  isNew: boolean;
};

/**
 * 자격이 "가능성 있음"이고 투룸 평형이 확인되면 추천,
 * 자격이나 평형 중 하나라도 확인이 더 필요하면 확인 필요로 둔다. 투룸보다 작거나 자격이 어려우면 제외한다.
 */
export function classifyCandidateTier(matchStatus: string, roomFit: RoomFit): CandidateTier | undefined {
  if (roomFit === 'too-small') return undefined;
  if (matchStatus === ELIGIBLE_MATCH_STATUS) return roomFit === 'fits' ? 'recommended' : 'needs-check';
  if (matchStatus === NEEDS_CHECK_MATCH_STATUS) return 'needs-check';
  return undefined;
}

// 게시일은 날짜만 있으므로 지난 요약을 보낸 날(한국 시간)부터 게시된 공고를 새 공고로 본다.
function isPublishedSince(publishedAt: string | undefined, since: Date): boolean {
  const published = toDateDigits(publishedAt);
  return Boolean(published && published >= koreanTodayDigits(since));
}

const TIER_ORDER: CandidateTier[] = ['recommended', 'needs-check'];

function compareCandidates(left: ApplicationCandidate, right: ApplicationCandidate): number {
  return TIER_ORDER.indexOf(left.tier) - TIER_ORDER.indexOf(right.tier)
    || Number(right.isNew) - Number(left.isNew)
    || left.title.localeCompare(right.title, 'ko');
}

/** 진행 중 공고 가운데 지원 후보만 골라 추천 → 새 공고 순으로 정렬한다. */
export function selectApplicationCandidates(sources: CandidateSource[], since: Date, applicant?: PreferenceApplicant): ApplicationCandidate[] {
  const candidates: ApplicationCandidate[] = [];
  for (const source of sources) {
    const preference = assessHousingPreference(source, applicant);
    if (!preference.preferredArea) continue;
    const tier = classifyCandidateTier(source.matchStatus, preference.roomFit);
    if (!tier) continue;
    const { addresses: _addresses, areaTexts: _areaTexts, documentTexts: _documentTexts, region: _region, ...listing } = source;
    candidates.push({
      ...listing,
      tier,
      preferredArea: preference.preferredArea,
      roomFit: preference.roomFit,
      maxExclusiveAreaSqm: preference.maxExclusiveAreaSqm,
      isNew: isPublishedSince(source.publishedAt, since),
    });
  }
  return candidates.sort(compareCandidates);
}
