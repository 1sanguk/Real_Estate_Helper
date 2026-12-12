// 공고 제목에 드러난 공급 대상 계층(신혼부부, 고령자 등)이 사용자 조건과 맞는지 판정한다.
// 지역·무주택 조건이 맞아도 대상 계층이 다르면 신청할 수 없기 때문이다.

export type TargetGroupProfile = {
  age: number | null;
  is_married?: boolean | null;
  marriage_date?: string | null;
  expected_marriage_date?: string | null;
  has_children?: boolean | null;
  is_pregnant?: boolean | null;
};

export type TargetGroupVerdict = 'meets' | 'unmet' | 'unknown';

export type TargetGroupAssessment = {
  verdict: TargetGroupVerdict;
  label: string;
};

const ELDERLY_MIN_AGE = 65;
const YOUTH_MAX_AGE = 39;

type TargetGroupRule = {
  label: string;
  keywords: string[];
  assess: (profile: TargetGroupProfile) => TargetGroupVerdict;
};

/** 혼인 중이거나 결혼 예정, 또는 자녀·태아가 있으면 신혼부부·신생아·한부모 계층으로 본다. */
export function isCoupleOrNewbornHousehold(profile: TargetGroupProfile): boolean {
  return Boolean(profile.is_married || profile.marriage_date || profile.expected_marriage_date || profile.has_children || profile.is_pregnant);
}

// 프로필에 해당 정보를 담는 항목이 없는 계층은 'unknown'으로 두어 사용자가 직접 확인하게 한다.
const unknownGroup = () => 'unknown' as const;

// 위에서부터 먼저 맞는 규칙 하나만 적용한다. 더 좁은 대상(자립준비청년)을 넓은 대상(청년)보다 앞에 둔다.
const TARGET_GROUP_RULES: TargetGroupRule[] = [
  {
    label: '신혼부부·신생아 가구',
    keywords: ['신혼', '신생아'],
    assess: (profile) => (isCoupleOrNewbornHousehold(profile) ? 'meets' : 'unmet'),
  },
  {
    label: `만 ${ELDERLY_MIN_AGE}세 이상 고령자`,
    keywords: ['고령자'],
    assess: ({ age }) => (age == null ? 'unknown' : age >= ELDERLY_MIN_AGE ? 'meets' : 'unmet'),
  },
  { label: '자립준비청년(보호종료아동)', keywords: ['자립준비청년', '보호종료'], assess: unknownGroup },
  { label: '의료취약가구', keywords: ['의료안심'], assess: unknownGroup },
  {
    label: `만 ${YOUTH_MAX_AGE}세 이하 청년`,
    keywords: ['청년'],
    assess: ({ age }) => (age == null ? 'unknown' : age <= YOUTH_MAX_AGE ? 'meets' : 'unmet'),
  },
];

/** 제목에서 공급 대상 계층을 찾아 판정한다. 대상 계층이 드러나지 않은 공고는 undefined. */
export function assessTargetGroup(title: string, profile: TargetGroupProfile): TargetGroupAssessment | undefined {
  const rule = TARGET_GROUP_RULES.find((item) => item.keywords.some((keyword) => title.includes(keyword)));
  return rule ? { verdict: rule.assess(profile), label: rule.label } : undefined;
}

/**
 * 청년 계층 나이(만 39세 이하)인지 본다.
 * 청년 매입임대·행복주택 등은 청년·대학생·취업준비생 중 하나면 되고, "졸업 후 2년 이내"는 대학생·취업준비생 자격에만 붙는다.
 * 청년 나이면 졸업 시기는 따지지 않는다.
 */
export function isWithinYouthAge(age: number | null): boolean {
  return age != null && age <= YOUTH_MAX_AGE;
}
