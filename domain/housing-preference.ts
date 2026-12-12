// 사용자가 실제로 지원하고 싶은 곳(서울 또는 판교, 투룸 이상)인지 판별한다.
// 공공 공고에는 방 개수가 없으므로 전용면적으로 투룸 여부를 추정한다.

/** 전용 35㎡ 이상이면 투룸 이상으로 본다(사용자 기준). */
export const TWO_ROOM_MIN_EXCLUSIVE_AREA_SQM = 35;

const SEOUL_KEYWORD = '서울';
const PANGYO_KEYWORD = '판교';
// 성남시 분당구의 판교 생활권 동. 다른 도시에도 같은 동 이름(예: 부천 대장동)이 있어 '성남'과 함께 나올 때만 인정한다.
const PANGYO_AREA_DONGS = ['삼평동', '백현동', '운중동', '대장동', '하산운동', '석운동'];
const SEONGNAM_KEYWORD = '성남';

export type RoomFit = 'fits' | 'too-small' | 'unknown';
export type PreferredArea = 'seoul' | 'pangyo';

export type PreferenceListing = {
  region: string;
  title: string;
  program?: string;
  /** 단지 주소 등 위치를 알려주는 문구 */
  addresses: string[];
  /** "전용 39.48~59.8㎡", "51.18 ~ 84.64" 같은 면적 문구 */
  areaTexts: string[];
  /** 공고문 본문(PDF 텍스트). 면적 문구가 없을 때 전용면적과 방 개수 표현을 찾는 데 쓴다. */
  documentTexts?: string[];
};

export type PreferenceAssessment = {
  preferredArea?: PreferredArea;
  roomFit: RoomFit;
  maxExclusiveAreaSqm?: number;
};

function includesPangyo(text: string): boolean {
  if (text.includes(PANGYO_KEYWORD)) return true;
  return text.includes(SEONGNAM_KEYWORD) && PANGYO_AREA_DONGS.some((dong) => text.includes(dong));
}

/** 서울 또는 판교 생활권이면 해당 지역을 돌려준다. */
export function resolvePreferredArea(texts: string[]): PreferredArea | undefined {
  const joined = texts.join(' ');
  if (joined.includes(SEOUL_KEYWORD)) return 'seoul';
  if (includesPangyo(joined)) return 'pangyo';
  return undefined;
}

// 주택 전용면적으로 볼 수 있는 범위. 면적 문구에 섞인 다른 숫자를 걸러낸다.
const MIN_PLAUSIBLE_AREA_SQM = 10;
const MAX_PLAUSIBLE_AREA_SQM = 300;

/** "전용 31.15~46.71㎡", "51.18 ~ 84.64" 같은 면적 문구에서 전용면적 숫자를 모두 꺼낸다. */
export function parseExclusiveAreas(text: string): number[] {
  return [...text.matchAll(/\d+(?:\.\d+)?/g)]
    .map((match) => Number(match[0]))
    .filter((value) => value >= MIN_PLAUSIBLE_AREA_SQM && value <= MAX_PLAUSIBLE_AREA_SQM);
}

// 공고문 표에서 "전용면적" 머리글 뒤 이 거리 안에 처음 나오는 소수 면적을 그 주택의 전용면적으로 본다.
const DOCUMENT_AREA_LOOKAHEAD_CHARS = 120;

/**
 * 공고문 본문에서 전용면적을 꺼낸다. 표가 깨져 숫자가 흩어지므로 "전용면적" 바로 뒤의 첫 소수(예: 47.28)만 쓰고,
 * "전용면적이 60제곱미터 이하" 같은 기준 문구의 정수는 면적으로 보지 않는다.
 */
export function parseDocumentExclusiveAreas(rawText: string): number[] {
  // PDF 표를 텍스트로 바꾸면 칸 사이가 긴 공백·줄바꿈이 되므로 하나로 줄여 거리를 잰다.
  const text = rawText.replace(/\s+/g, ' ');
  const areas: number[] = [];
  for (const match of text.matchAll(/전용\s*면적/g)) {
    const start = match.index + match[0].length;
    const area = text.slice(start, start + DOCUMENT_AREA_LOOKAHEAD_CHARS).match(/(?<![\d.,])\d{2,3}\.\d{1,2}(?![\d,])/);
    if (area) areas.push(Number(area[0]));
  }
  return areas.filter((value) => value >= MIN_PLAUSIBLE_AREA_SQM && value <= MAX_PLAUSIBLE_AREA_SQM);
}

const MIN_TWO_ROOM_COUNT = 2;
// 1인 단독 거주용(기숙사·창업자 주택)임을 제목에서 바로 알 수 있는 표현
const SINGLE_OCCUPANCY_TITLE_WORDS = ['기숙사', '도전숙'];
const ROOM_COUNT_WORDS: Record<string, number> = { 원룸: 1, 투룸: 2, 쓰리룸: 3 };
const MAX_PLAUSIBLE_ROOM_COUNT = 5;

/** 공고문 문구에서 "2룸", "방 2개", "투룸", "원룸" 같은 방 개수 표현을 모두 꺼낸다. */
export function parseRoomCounts(text: string): number[] {
  const counts: number[] = [];
  for (const match of text.matchAll(/(?<!\d)(\d)\s*룸|방\s*(\d)\s*개|원룸|투룸|쓰리룸/g)) {
    const digit = match[1] ?? match[2];
    const count = digit ? Number(digit) : ROOM_COUNT_WORDS[match[0]]!;
    if (count >= 1 && count <= MAX_PLAUSIBLE_ROOM_COUNT) counts.push(count);
  }
  return counts;
}

/**
 * 행복주택은 전용 36㎡ 이상 주택형을 신혼부부·한부모가족 계층에만 공급한다.
 * 그 계층이 아닌 사용자는 이보다 작은 주택형만 신청할 수 있다.
 */
export const HAPPY_HOUSING_COUPLE_UNIT_MIN_SQM = 36;

export function isHappyHousing(listing: Pick<PreferenceListing, 'title' | 'program'>): boolean {
  return listing.program === '행복주택' || listing.title.includes('행복주택');
}

type RoomFitAssessment = Pick<PreferenceAssessment, 'roomFit' | 'maxExclusiveAreaSqm'>;

function roomFitFromArea(areas: number[]): RoomFitAssessment {
  if (!areas.length) return { roomFit: 'unknown' };
  const maxExclusiveAreaSqm = Math.max(...areas);
  return {
    roomFit: maxExclusiveAreaSqm >= TWO_ROOM_MIN_EXCLUSIVE_AREA_SQM ? 'fits' : 'too-small',
    maxExclusiveAreaSqm,
  };
}

/**
 * 투룸 이상 평형이 있는지 판단한다. 사용자 기준이 면적이므로 면적을 먼저 본다.
 * 1. 전용면적 기준(TWO_ROOM_MIN_EXCLUSIVE_AREA_SQM). 면적 문구가 없으면 공고문·주택목록의 전용면적을 쓴다.
 * 2. 면적을 모르면 공고문에 방 2개 이상 표현이 있을 때 투룸 이상
 * 3. 그것도 없으면 원룸 표현만 있거나 1인 거주용 제목일 때 제외, 그 밖에는 확인 필요
 */
export function assessRoomFit(
  areaTexts: string[],
  documentTexts: string[] = [],
  title = '',
  /** 사용자가 신청할 수 있는 주택형의 전용면적 상한(이 값 미만만 신청 가능). 없으면 모든 주택형 */
  eligibleAreaLimitSqm?: number,
): RoomFitAssessment {
  const listedAreas = areaTexts.flatMap(parseExclusiveAreas);
  const areas = (listedAreas.length ? listedAreas : documentTexts.flatMap(parseDocumentExclusiveAreas))
    .filter((area) => eligibleAreaLimitSqm === undefined || area < eligibleAreaLimitSqm);
  const byArea = roomFitFromArea(areas);
  // 신청 가능한 주택형이 제한되면 공고문의 "방 2개"가 그 주택형 이야기인지 알 수 없으므로 면적만 본다.
  const roomCounts = eligibleAreaLimitSqm === undefined ? documentTexts.flatMap(parseRoomCounts) : [];
  if (byArea.roomFit !== 'unknown') return byArea;
  if (roomCounts.some((count) => count >= MIN_TWO_ROOM_COUNT)) return { roomFit: 'fits' };
  if (roomCounts.length || SINGLE_OCCUPANCY_TITLE_WORDS.some((word) => title.includes(word))) return { roomFit: 'too-small' };
  return byArea;
}

export type PreferenceApplicant = {
  /** 신혼부부·신생아·한부모 계층으로 신청할 수 있는지 */
  isCoupleOrNewbornHousehold: boolean;
};

export function assessHousingPreference(listing: PreferenceListing, applicant?: PreferenceApplicant): PreferenceAssessment {
  const eligibleAreaLimitSqm = isHappyHousing(listing) && applicant && !applicant.isCoupleOrNewbornHousehold
    ? HAPPY_HOUSING_COUPLE_UNIT_MIN_SQM
    : undefined;
  return {
    preferredArea: resolvePreferredArea([listing.region, listing.title, ...listing.addresses]),
    ...assessRoomFit(listing.areaTexts, listing.documentTexts, listing.title, eligibleAreaLimitSqm),
  };
}
