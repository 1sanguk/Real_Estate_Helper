import assert from 'node:assert/strict';
import test from 'node:test';
import { assessIncomePercent, monthlyIncomeBaseWon } from '../domain/urban-worker-income.ts';

void test('공고문 소득 기준표와 같은 금액을 계산한다', () => {
  // 1인 120%(가산 포함) 4,576,036원, 2인 110% 6,452,897원, 1인 70%(가산 포함) 3,432,027원
  assert.equal(assessIncomePercent(0, 1, 100)?.limitWithBonusWon, 4_576_036);
  assert.equal(assessIncomePercent(0, 2, 100)?.limitWithBonusWon, 6_452_897);
  assert.equal(assessIncomePercent(0, 1, 70)?.limitWithBonusWon, 3_432_027);
  assert.equal(assessIncomePercent(0, 3, 100)?.limitWon, 8_168_429);
  assert.equal(monthlyIncomeBaseWon(7), 9_906_263 + 579_278);
});

void test('가산 없이 기준 이하면 충족, 가산을 더해야 들어오면 확인 필요, 넘으면 미충족이다', () => {
  assert.equal(assessIncomePercent(3_000_000, 1, 100)?.verdict, 'meets');
  assert.equal(assessIncomePercent(3_000_000, 1, 70)?.verdict, 'needs-check');
  assert.equal(assessIncomePercent(3_500_000, 1, 70)?.verdict, 'unmet');
  assert.equal(assessIncomePercent(3_000_000, 0, 70), undefined);
});
