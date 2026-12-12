// 공고문에서 자동으로 뽑은 자격 규칙 가운데 이 사용자에게 적용할 규칙과 소득 규칙 판정을 정한다.
// 공고문은 여러 공급 계층(청년·대학생·취업준비생·신혼부부 등)의 조건을 한 문서에 함께 적기 때문에,
// 다른 계층에만 붙는 조건을 모든 신청자의 필수 조건으로 보면 안 된다.
import { isWithinYouthAge } from './target-group.ts';
import { assessIncomePercent } from './urban-worker-income.ts';

const WON_PER_MANWON = 10_000;
const FAMILY_TARGET_KEYWORDS = ['신혼', '신생아', '한부모', '다자녀'];
const STUDENT_TARGET_KEYWORDS = ['대학생', '기숙사'];

type RuleIdentity = { rule_key: string; text_value?: string | null };

/**
 * 다른 공급 계층에만 붙는 조건이라 이 사용자 판정에서 빼야 하는지 본다.
 * - 졸업 후 기간·대학생/취업준비생 자격: 청년 나이(만 39세 이하)면 청년 계층으로 신청할 수 있다. 대학생 전용 공고는 제외.
 * - 자녀·태아 요건과 혼인 기간: 신혼·신생아·한부모·다자녀 공고가 아니면 함께 모집하는 신혼부부 계층이나 가산·우선순위 설명에서 뽑힌 것이다.
 */
export function isOtherTargetGroupRule(rule: RuleIdentity, listingTitle: string, age: number | null): boolean {
  if (rule.rule_key === 'graduation_years_max' || rule.rule_key === 'activity_status') {
    return isWithinYouthAge(age) && !STUDENT_TARGET_KEYWORDS.some((keyword) => listingTitle.includes(keyword));
  }
  if (rule.rule_key === 'children_required' || rule.rule_key === 'marriage_years_max') {
    return !FAMILY_TARGET_KEYWORDS.some((keyword) => listingTitle.includes(keyword));
  }
  return false;
}

export type IncomeRuleResult = {
  status: '충족' | '미충족' | '확인 필요';
  detail: string;
};

function formatManwon(won: number): string {
  return `${Math.round(won / WON_PER_MANWON).toLocaleString()}만원`;
}

/** "도시근로자 월평균소득 N% 이하"를 프로필의 월소득(만원)·가구원 수로 판정한다. */
export function evaluateIncomePercentRule(
  percent: number | null | undefined,
  monthlyIncomeManwon: number | null | undefined,
  householdSize: number | null | undefined,
): IncomeRuleResult {
  if (percent == null) return { status: '확인 필요', detail: '소득 기준 비율을 공고문에서 확인해야 합니다.' };
  if (monthlyIncomeManwon == null || householdSize == null) {
    return { status: '확인 필요', detail: '월평균소득과 가구원 수를 입력하면 기준과 비교합니다.' };
  }
  const result = assessIncomePercent(monthlyIncomeManwon * WON_PER_MANWON, householdSize, percent);
  if (!result) return { status: '확인 필요', detail: '가구원 수별 기준 금액을 계산할 수 없습니다.' };
  const income = `${monthlyIncomeManwon.toLocaleString()}만원`;
  const limit = formatManwon(result.limitWon);
  const limitWithBonus = formatManwon(result.limitWithBonusWon);
  if (result.verdict === 'meets') return { status: '충족', detail: `${income} / ${householdSize}인 가구 ${percent}% ${limit} 이하` };
  if (result.verdict === 'unmet') {
    return { status: '미충족', detail: `${income} / ${householdSize}인 가구 ${percent}% ${result.limitWithBonusWon === result.limitWon ? limit : `가산 포함 ${limitWithBonus}`} 초과` };
  }
  return { status: '확인 필요', detail: `${income} / ${householdSize}인 가구 ${percent}% ${limit} 초과, 소형 가구 가산 적용 시 ${limitWithBonus} 이하 — 공고의 가산 적용 여부 확인` };
}
