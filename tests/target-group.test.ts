import assert from 'node:assert/strict';
import test from 'node:test';
import { assessTargetGroup } from '../domain/target-group.ts';

const singleYouth = { age: 32, is_married: false, has_children: false, is_pregnant: false };

void test('미혼 1인 가구는 신혼부부·신생아 공고 대상이 아니다', () => {
  const result = assessTargetGroup('[서울지역본부] 26년 4차 신혼·신생아 매입임대Ⅰ 예비입주자 모집공고', singleYouth);
  assert.equal(result?.verdict, 'unmet');
  assert.equal(assessTargetGroup('신혼·신생아 매입임대', { ...singleYouth, expected_marriage_date: '2027-03-01' })?.verdict, 'meets');
});

void test('고령자 공고는 만 65세 이상만 대상이다', () => {
  assert.equal(assessTargetGroup('고령자 매입임대주택 예비입주자 모집공고', singleYouth)?.verdict, 'unmet');
  assert.equal(assessTargetGroup('고령자 매입임대주택 예비입주자 모집공고', { age: 67 })?.verdict, 'meets');
});

void test('프로필로 알 수 없는 계층은 확인이 필요하다', () => {
  assert.equal(assessTargetGroup('자립준비청년 2026년 하반기 청년 매입임대주택 우선공급', singleYouth)?.verdict, 'unknown');
  assert.equal(assessTargetGroup('2026-2차 신내의료안심주택 잔여세대 입주자 모집공고', singleYouth)?.verdict, 'unknown');
});

void test('청년 공고는 나이로 판정하고 계층이 없는 공고는 판정하지 않는다', () => {
  assert.equal(assessTargetGroup('26년 4차 청년 매입임대주택', singleYouth)?.verdict, 'meets');
  assert.equal(assessTargetGroup('26년 4차 청년 매입임대주택', { age: 41 })?.verdict, 'unmet');
  assert.equal(assessTargetGroup('서울가좌,휘경 행복주택 예비입주자 모집공고', singleYouth), undefined);
});
