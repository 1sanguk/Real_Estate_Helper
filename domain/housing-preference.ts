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
  /** 단지 주소 등 위치를 알려주는 문구 */
  addresses: string[];
  /** "전용 39.48~59.8㎡", "51.18 ~ 84.64" 같은 면적 문구 */
  areaTexts: string[];
  /** 공고문 본문(PDF 텍스트). 면적이 없을 때 방 개수 표현을 찾는 데 쓴다. */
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

type RoomFitAssessment = Pick<PreferenceAssessment, 'roomFit' | 'maxExclusiveAreaSqm'>;

function roomFitFromArea(areaTexts: string[]): RoomFitAssessment {
  const areas = areaTexts.flatMap(parseExclusiveAreas);
  if (!areas.length) return { roomFit: 'unknown' };
  const maxExclusiveAreaSqm = Math.max(...areas);
  return {
    roomFit: maxExclusiveAreaSqm >= TWO_ROOM_MIN_EXCLUSIVE_AREA_SQM ? 'fits' : 'too-small',
    maxExclusiveAreaSqm,
  };
}

/**
 * 투룸 이상 평형이 있는지 판단한다.
 * 1. 공고문에 방 2개 이상 표현이 있으면 투룸 이상
 * 2. 없으면 전용면적 기준(TWO_ROOM_MIN_EXCLUSIVE_AREA_SQM)
 * 3. 면적도 모르면 원룸 표현만 있거나 1인 거주용 제목일 때 제외, 그 밖에는 확인 필요
 */
export function assessRoomFit(areaTexts: string[], documentTexts: string[] = [], title = ''): RoomFitAssessment {
  const roomCounts = documentTexts.flatMap(parseRoomCounts);
  const byArea = roomFitFromArea(areaTexts);
  if (roomCounts.some((count) => count >= MIN_TWO_ROOM_COUNT)) return { ...byArea, roomFit: 'fits' };
  if (byArea.roomFit !== 'unknown') return byArea;
  if (roomCounts.length || SINGLE_OCCUPANCY_TITLE_WORDS.some((word) => title.includes(word))) return { roomFit: 'too-small' };
  return byArea;
}

export function assessHousingPreference(listing: PreferenceListing): PreferenceAssessment {
  return {
    preferredArea: resolvePreferredArea([listing.region, listing.title, ...listing.addresses]),
    ...assessRoomFit(listing.areaTexts, listing.documentTexts, listing.title),
  };
}
