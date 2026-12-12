// 공공임대 소득 기준인 "전년도 도시근로자 가구원수별 가구당 월평균소득"을 금액으로 바꾼다.
// 2026년 공고는 2025년 통계(아래 100% 금액)를 쓴다. 해마다 새 통계가 나오면 이 표를 바꾼다.
// 출처: LH·SH 2026년 하반기 입주자 모집공고문의 소득 기준표(예: 3인 8,168,429원, 7인 이상 1인당 579,278원 추가)

export const URBAN_WORKER_INCOME_YEAR = 2025;

/** 가구원 수(1~6인)별 월평균소득 100% 금액(원). */
const MONTHLY_INCOME_100_PERCENT_WON: Record<number, number> = {
  1: 3_813_363,
  2: 5_866_270,
  3: 8_168_429,
  4: 8_802_202,
  5: 9_326_985,
  6: 9_906_263,
};
const MAX_TABLE_HOUSEHOLD_SIZE = 6;
const EXTRA_MEMBER_WON = 579_278;

/** 1인 가구는 20%p, 2인 가구는 10%p를 기준 비율에 더한다(공공주택 특별법 시행규칙). 공고마다 적용 여부가 다를 수 있다. */
const SMALL_HOUSEHOLD_BONUS_PERCENT: Record<number, number> = { 1: 20, 2: 10 };

export function monthlyIncomeBaseWon(householdSize: number): number | undefined {
  if (!Number.isInteger(householdSize) || householdSize < 1) return undefined;
  if (householdSize <= MAX_TABLE_HOUSEHOLD_SIZE) return MONTHLY_INCOME_100_PERCENT_WON[householdSize];
  return MONTHLY_INCOME_100_PERCENT_WON[MAX_TABLE_HOUSEHOLD_SIZE]! + EXTRA_MEMBER_WON * (householdSize - MAX_TABLE_HOUSEHOLD_SIZE);
}

export type IncomePercentVerdict = 'meets' | 'needs-check' | 'unmet';

export type IncomePercentAssessment = {
  verdict: IncomePercentVerdict;
  /** 가산 없이 계산한 상한(원) */
  limitWon: number;
  /** 소형 가구 가산을 더한 상한(원). 가산이 없는 가구는 limitWon과 같다. */
  limitWithBonusWon: number;
};

/**
 * 월소득(원)이 "도시근로자 월평균소득 N% 이하"를 만족하는지 본다.
 * 가산 없이도 기준 이하면 충족, 가산을 더해도 넘으면 미충족,
 * 가산을 더해야만 들어오면 공고의 가산 적용 여부를 확인해야 하므로 확인 필요다.
 */
export function assessIncomePercent(monthlyIncomeWon: number, householdSize: number, percent: number): IncomePercentAssessment | undefined {
  const base = monthlyIncomeBaseWon(householdSize);
  if (base == null || !(percent > 0)) return undefined;
  // 공고문 금액은 원 단위 반올림이다(예: 1인 120% → 4,576,036원).
  const limitWon = Math.round(base * percent / 100);
  const limitWithBonusWon = Math.round(base * (percent + (SMALL_HOUSEHOLD_BONUS_PERCENT[householdSize] ?? 0)) / 100);
  const verdict = monthlyIncomeWon <= limitWon ? 'meets' : monthlyIncomeWon <= limitWithBonusWon ? 'needs-check' : 'unmet';
  return { verdict, limitWon, limitWithBonusWon };
}
