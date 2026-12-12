import type { LhApiRow } from '../../domain/dashboard.ts';

// LH 상세 API(dsSbd)의 단지 정보에서 위치·면적 문구를 꺼낸다. 공고 유형마다 필드 이름이 다르다.
const LOCATION_FIELDS = ['LCT_ARA_ADR', 'LCT_ARA_DTL_ADR', 'LGDN_ADR', 'LGDN_DTL_ADR', 'BZDT_NM', 'LCC_NT_NM'];
const AREA_FIELDS = ['MIN_MAX_RSDN_DDO_AR', 'DDO_AR'];

function fieldTexts(complexes: LhApiRow[], fields: string[]): string[] {
  return complexes.flatMap((complex) => fields.flatMap((field) => {
    const value = complex[field];
    return typeof value === 'string' && value.trim() ? [value.trim()] : [];
  }));
}

export function complexLocationTexts(complexes: LhApiRow[]): string[] {
  return fieldTexts(complexes, LOCATION_FIELDS);
}

export function complexAreaTexts(complexes: LhApiRow[]): string[] {
  return fieldTexts(complexes, AREA_FIELDS);
}
