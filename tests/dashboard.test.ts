import assert from 'node:assert/strict';
import test from 'node:test';
import { assessListing, assessListingWithRules, calculateAge, getEligibilityChecks, isActiveListingStatus, mapLhApiResponse, mapOfficialListingRow, profileCompletion, type DashboardProfile } from '../domain/dashboard.ts';

const completeProfile: DashboardProfile = { birth_date:'1990-09-08', residence_region:'경기도', household_size:1, monthly_income:180, total_assets:2500, is_homeless:true, activity_status:'employed', household_type:'single', owns_car:false, car_value:null, profile_completed_at:'2026-09-08T00:00:00Z' };

void test('무주택 정보가 없으면 같은 지역이어도 가능성 있음으로 판정하지 않는다', () => {
  const listing = mapLhApiResponse([{ PAN_ID: 'missing', PAN_NM: '공고', CNP_CD_NM: '경기도' }], [])[0];
  assert.equal(assessListing({ ...completeProfile, is_homeless: null }, listing).status, '추가 확인');
});

void test('면적이 없는 공급정보를 0제곱미터로 표시하지 않는다', () => {
  const listing = mapLhApiResponse([{ PAN_ID: 'area', PAN_NM: '공고' }], [{ PAN_ID: 'area', HSH_CNT: '3' }])[0];
  assert.equal(listing.area, undefined);
});

void test('공고문 자산 기준을 초과하면 지원 어려움으로 판정한다', () => {
  const listing = mapLhApiResponse([{ PAN_ID: 'rule', PAN_NM: '공고', CNP_CD_NM: '경기도' }], [])[0];
  const result = assessListingWithRules(completeProfile, listing, [{ rule_key: 'total_assets_max', operator: 'lte', numeric_value: 2000, text_value: null, description: '총자산 2,000만원 이하' }]);
  assert.equal(result.status, '어려움');
});

test('LH 목록과 공급 모의 응답을 화면 공고 형식으로 결합한다',()=>{
  const listings=mapLhApiResponse([{PAN_ID:'P-100',PAN_NM:'테스트 국민임대 모집',AIS_TP_CD_NM:'국민임대',CNP_CD_NM:'경기도',PAN_NT_ST_DT:'20260908',PAN_SS:'공고중',DTL_URL:'https://apply.lh.or.kr/example'}],[{PAN_ID:'P-100',DDO_AR:'36.5',HSH_CNT:'20',LCC_NT_NM:'경기도 수원시'},{PAN_ID:'P-100',DDO_AR:'46.2',HSH_CNT:'10'}]);
  assert.equal(listings.length,1);assert.equal(listings[0].id,'P-100');assert.equal(listings[0].area,'전용 36.5~46.2㎡');assert.equal(listings[0].units,'공급 30명');assert.equal(listings[0].publishedAt,'2026-09-08');
});

test('필수 식별자가 없는 잘못된 API 행은 화면에서 제외한다',()=>{assert.deepEqual(mapLhApiResponse([{PAN_ID:'P-1'}],[]),[])});
test('생년월일로 기준일의 만 나이를 계산한다',()=>{assert.equal(calculateAge('1990-09-09',new Date('2026-09-08T12:00:00+09:00')),35);assert.equal(calculateAge('1990-09-08',new Date('2026-09-08T12:00:00+09:00')),36)});
test('저장된 월소득 180은 누락으로 판단하지 않는다',()=>{const result=profileCompletion(completeProfile);assert.equal(result.percent,100);assert.equal(completeProfile.monthly_income,180)});
test('무주택·동일 지역이면 가능성 있음으로, 유주택이면 어려움으로 판정한다',()=>{const listing=mapLhApiResponse([{PAN_ID:'P-2',PAN_NM:'경기 국민임대',CNP_CD_NM:'경기도'}],[])[0];assert.equal(assessListing(completeProfile,listing).status,'가능성 있음');assert.equal(assessListing({...completeProfile,is_homeless:false},listing).status,'어려움')});
test('누락된 프로필 항목 이름과 완성도를 반환한다',()=>{const result=profileCompletion({...completeProfile,birth_date:null,monthly_income:null});assert.equal(result.percent,78);assert.deepEqual(result.missing,['생년월일','월평균 소득'])});
test('공고 상세 조회를 위해 DB 행을 화면 공고 형식으로 변환한다',()=>{const listing=mapOfficialListingRow({source_listing_id:'P-3',agency:'LH',title:'상세 테스트 공고',program:'국민임대',region:'경기도',address:null,area:null,units:null,published_at:'2026-09-08',application_period:null,status:'공고중',minimum_age:null,source_url:'https://example.com'});assert.equal(listing.id,'P-3');assert.equal(listing.address,undefined);assert.equal(listing.publishedAt,'2026-09-08')});

test('진행 중 상태만 활성 공고로 구분한다', () => {
  assert.equal(isActiveListingStatus('공고중'), true);
  assert.equal(isActiveListingStatus('정정공고중'), true);
  assert.equal(isActiveListingStatus('접수중'), true);
  assert.equal(isActiveListingStatus('접수마감'), false);
});

test('공고 조건별 충족·미충족·확인 필요 근거를 반환한다', () => {
  const listing = mapLhApiResponse([{ PAN_ID: 'checks', PAN_NM: '경기 공고', CNP_CD_NM: '경기도' }], [])[0];
  const checks = getEligibilityChecks(completeProfile, listing, [
    { rule_key: 'total_assets_max', operator: 'lte', numeric_value: 2000, text_value: null, description: '총자산 2,000만원 이하' },
    { rule_key: 'income_percent_max', operator: 'lte', numeric_value: 100, text_value: null, description: '월평균소득 100% 이하' },
  ]);
  assert.equal(checks.find((check) => check.label === '무주택')?.status, '충족');
  assert.equal(checks.find((check) => check.label === '총자산')?.status, '미충족');
  // 1인 가구 월 180만원은 도시근로자 월평균소득 100%(약 381만원) 이하
  assert.equal(checks.find((check) => check.label === '소득')?.status, '충족');
});

void test('소득 비율 기준을 가구원 수별 금액으로 판정하고 표의 우선공급 구간 금액은 상한으로 쓰지 않는다', () => {
  const listing = mapLhApiResponse([{ PAN_ID: 'income', PAN_NM: '경기 의료안심주택 모집공고', CNP_CD_NM: '경기도' }], [])[0];
  const rules = [
    { rule_key: 'income_percent_max', operator: 'lte', numeric_value: 70, text_value: null, description: '도시근로자 월평균소득 70% 이하', confidence: 0.8 },
    { rule_key: 'monthly_income_max', operator: 'lte', numeric_value: 266, text_value: '1', description: '1인 가구 월평균소득 2,669,354원 이하', confidence: 0.8 },
  ];
  const general = { ...completeProfile, residence_region: '경기도' };
  assert.equal(assessListingWithRules({ ...general, monthly_income: 250 }, mapLhApiResponse([{ PAN_ID: 'g', PAN_NM: '경기 국민임대', CNP_CD_NM: '경기도' }], [])[0], rules).status, '가능성 있음');
  const needsCheck = assessListingWithRules({ ...general, monthly_income: 300 }, mapLhApiResponse([{ PAN_ID: 'g', PAN_NM: '경기 국민임대', CNP_CD_NM: '경기도' }], [])[0], rules);
  assert.equal(needsCheck.status, '추가 확인');
  assert.match(needsCheck.reason, /가산/);
  assert.equal(assessListingWithRules({ ...general, monthly_income: 400 }, listing, rules).status, '어려움');
});

void test('대상 계층 확인이 필요한 공고는 공고문 조건을 더 확인해야 해도 계층 확인 이유를 남긴다', () => {
  const listing = mapLhApiResponse([{ PAN_ID: 'medical', PAN_NM: '신내의료안심주택 잔여세대 모집공고', CNP_CD_NM: '경기도' }], [])[0];
  const rules = [{ rule_key: 'income_percent_max', operator: 'lte', numeric_value: 70, text_value: null, description: '도시근로자 월평균소득 70% 이하', confidence: 0.8 }];
  const result = assessListingWithRules({ ...completeProfile, monthly_income: 300 }, listing, rules);
  assert.equal(result.status, '추가 확인');
  assert.match(result.reason, /의료취약가구/);
  assert.match(result.reason, /가산/);
});

void test('신혼·신생아 공고가 아니면 자녀·태아 요건을 판정에 쓰지 않는다', () => {
  const childrenRule = { rule_key: 'children_required', operator: 'eq', numeric_value: null, text_value: 'true', description: '자녀 또는 태아 요건', confidence: 0.7 };
  const youthListing = mapLhApiResponse([{ PAN_ID: 'y', PAN_NM: '경기 청년 매입임대 모집공고', CNP_CD_NM: '경기도' }], [])[0];
  assert.equal(assessListingWithRules(completeProfile, youthListing, [childrenRule]).status, '가능성 있음');
});

void test('졸업 후 기간은 대학생·취업준비생 자격 조건이라 청년 나이면 따지지 않고 넘겨도 탈락시키지 않는다', () => {
  const graduationRule = { rule_key: 'graduation_years_max', operator: 'lte', numeric_value: 2, text_value: null, description: '졸업 또는 중퇴 후 2년 이내', confidence: 0.8 };
  const listing = mapLhApiResponse([{ PAN_ID: 'happy', PAN_NM: '경기 행복주택 예비입주자 모집공고', CNP_CD_NM: '경기도' }], [])[0];
  const youth = { ...completeProfile, graduation_date: '2015-02-20' };
  assert.equal(assessListingWithRules(youth, listing, [graduationRule]).status, '가능성 있음');
  assert.equal(getEligibilityChecks(youth, listing, [graduationRule]).some((check) => check.label === '졸업 후 기간'), false);
  const older = { ...youth, birth_date: '1980-01-01' };
  assert.equal(assessListingWithRules(older, listing, [graduationRule]).status, '추가 확인');
});

test('혼인 기간과 청약 납입 횟수를 실제 프로필 값으로 판정한다', () => {
  const listing = mapLhApiResponse([{ PAN_ID: 'family', PAN_NM: '신혼 공고', CNP_CD_NM: '경기도' }], [])[0];
  const profile = { ...completeProfile, marriage_date: '2024-01-01', subscription_payment_count: 12 };
  const result = assessListingWithRules(profile, listing, [
    { rule_key: 'marriage_years_max', operator: 'lte', numeric_value: 7, text_value: null, description: '혼인 7년 이내', confidence: 0.9 },
    { rule_key: 'subscription_payment_min', operator: 'gte', numeric_value: 24, text_value: null, description: '청약 24회 이상', confidence: 0.9 },
  ]);
  assert.equal(result.status, '어려움');
  assert.match(result.reason, /청약 24회 이상/);
});
