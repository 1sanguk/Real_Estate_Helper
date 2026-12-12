import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyCandidateTier,
  selectApplicationCandidates,
  type CandidateSource,
} from '../domain/application-candidates.ts';
import {
  assessHousingPreference,
  assessRoomFit,
  parseDocumentExclusiveAreas,
  parseExclusiveAreas,
  parseRoomCounts,
  resolvePreferredArea,
} from '../domain/housing-preference.ts';

const SINCE = new Date('2026-12-11T07:00:00Z');

function source(overrides: Partial<CandidateSource>): CandidateSource {
  return {
    sourceListingId: 'L1',
    title: '공공임대 입주자 모집',
    agency: 'LH',
    program: '행복주택',
    region: '경기도',
    status: '공고중',
    sourceUrl: 'https://example.com/1',
    matchStatus: '가능성 있음',
    addresses: [],
    areaTexts: [],
    ...overrides,
  };
}

void test('서울 또는 판교 생활권만 선호 지역으로 본다', () => {
  assert.equal(resolvePreferredArea(['서울특별시', '마곡 공공임대']), 'seoul');
  assert.equal(resolvePreferredArea(['경기도', '성남판교 행복주택']), 'pangyo');
  assert.equal(resolvePreferredArea(['경기도 성남시 분당구 백현동']), 'pangyo');
  assert.equal(resolvePreferredArea(['경기도 부천시 대장동', '부천대장 A5블록']), undefined);
  assert.equal(resolvePreferredArea(['경기도 하남시']), undefined);
});

void test('전용면적 35㎡ 이상 평형이 있으면 투룸으로 본다', () => {
  assert.deepEqual(parseExclusiveAreas('전용 31.15~46.71㎡'), [31.15, 46.71]);
  assert.equal(assessRoomFit(['전용 35㎡']).roomFit, 'fits');
  assert.equal(assessRoomFit(['전용 34.9㎡']).roomFit, 'too-small');
  assert.deepEqual(assessRoomFit(['51.18 ~ 84.64']), { roomFit: 'fits', maxExclusiveAreaSqm: 84.64 });
  assert.deepEqual(assessRoomFit(['전용 16.5~29.9㎡']), { roomFit: 'too-small', maxExclusiveAreaSqm: 29.9 });
  assert.deepEqual(assessRoomFit([]), { roomFit: 'unknown' });
});

void test('면적이 없으면 공고문의 방 개수 표현으로 투룸 여부를 판단한다', () => {
  assert.deepEqual(parseRoomCounts('주택형 : 평균전용면적 + C 또는 E (C : 방 2개, E : 방 3개)'), [2, 3]);
  assert.deepEqual(parseRoomCounts('공급 호실 2룸 1실, 원룸 3실 / 10:00 2026.12.1'), [2, 1]);
  assert.equal(assessRoomFit([], ['C : 방 2개']).roomFit, 'fits');
  assert.equal(assessRoomFit(['전용 33.86㎡'], ['2룸']).roomFit, 'too-small', '면적을 알면 35㎡ 기준을 따른다');
  assert.equal(assessRoomFit([], ['원룸형 공공기숙사']).roomFit, 'too-small');
  assert.equal(assessRoomFit([], [], '[서울지역본부] 기숙사형 청년주택').roomFit, 'too-small');
  assert.equal(assessRoomFit([], ['방개수 표 참조']).roomFit, 'unknown');
});

void test('면적 문구가 없으면 공고문 표의 전용면적을 읽는다', () => {
  const text = `세대 전용면적${' '.repeat(29)}(원)         (월/ 원)      (월/ 원) 주2)   세대\n${' '.repeat(40)}(실사용 면적) 공용면적 공급면적 주1)\n47.28 63.14 1 2F 101호`;
  assert.deepEqual(parseDocumentExclusiveAreas(text), [47.28]);
  assert.deepEqual(parseDocumentExclusiveAreas('전용면적이 60제곱미터 이하인 주택으로서 그 취득가격이 2억원 이하'), []);
  assert.equal(assessRoomFit([], [text]).roomFit, 'fits');
});

void test('행복주택 36㎡ 이상 주택형은 신혼부부·한부모 계층에만 투룸으로 인정한다', () => {
  const listing = { region: '서울특별시', title: '서울가좌,휘경 행복주택 예비입주자 모집공고', program: '행복주택', addresses: [], areaTexts: ['16.19~36.39'] };
  assert.equal(assessHousingPreference(listing, { isCoupleOrNewbornHousehold: false }).roomFit, 'too-small');
  assert.equal(assessHousingPreference(listing, { isCoupleOrNewbornHousehold: true }).roomFit, 'fits');
  assert.equal(assessHousingPreference({ ...listing, title: '서울 국민임대', program: '국민임대' }, { isCoupleOrNewbornHousehold: false }).roomFit, 'fits');
});

void test('자격과 평형으로 추천·확인 필요를 나눈다', () => {
  assert.equal(classifyCandidateTier('가능성 있음', 'fits'), 'recommended');
  assert.equal(classifyCandidateTier('가능성 있음', 'unknown'), 'needs-check');
  assert.equal(classifyCandidateTier('추가 확인', 'fits'), 'needs-check');
  assert.equal(classifyCandidateTier('가능성 있음', 'too-small'), undefined);
  assert.equal(classifyCandidateTier('어려움', 'fits'), undefined);
});

void test('선호 지역 밖이거나 원룸인 공고는 빼고 추천·새 공고 순으로 정렬한다', () => {
  const candidates = selectApplicationCandidates([
    source({ sourceListingId: 'hanam', region: '경기도', addresses: ['경기도 하남시'], areaTexts: ['59.8'] }),
    source({ sourceListingId: 'seoul-small', region: '서울특별시', areaTexts: ['전용 26㎡'] }),
    source({ sourceListingId: 'seoul-check', region: '서울특별시', title: '가 서울 매입임대', matchStatus: '추가 확인', areaTexts: ['59.8'] }),
    source({ sourceListingId: 'pangyo-old', addresses: ['성남판교 A1블록'], title: '나 판교', areaTexts: ['51.18 ~ 84.64'], publishedAt: '2026-11-01' }),
    source({ sourceListingId: 'seoul-new', region: '서울특별시', title: '다 서울', areaTexts: ['전용 39~59㎡'], publishedAt: '2026-12-11' }),
  ], SINCE);
  assert.deepEqual(candidates.map((item) => [item.sourceListingId, item.tier, item.isNew]), [
    ['seoul-new', 'recommended', true],
    ['pangyo-old', 'recommended', false],
    ['seoul-check', 'needs-check', false],
  ]);
  assert.equal(candidates[1]?.preferredArea, 'pangyo');
  assert.equal('addresses' in candidates[0]!, false);
});
