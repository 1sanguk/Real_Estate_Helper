import { isActiveListingStatus, type LhApiRow } from './dashboard.ts';

// LH 공고 API는 상가·토지 공고도 함께 돌려준다. 공공주택 서비스 대상이 아니므로 수집에서 뺀다.
export const NON_HOUSING_LH_CATEGORIES = ['상가', '토지'] as const;
export const EXCLUDED_LISTING_STATUS = '수집 제외';
export const CLOSED_LISTING_STATUS = '접수마감';

const DATE_DIGITS_LENGTH = 8;

function textOf(row: LhApiRow, key: string): string {
  const value = row[key];
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

/** LH 상위 공고 유형(UPP_AIS_TP_NM)이 상가·토지면 주택 공고가 아니다. 유형이 비었으면 세부 유형 이름으로 판단한다. */
export function isHousingLhCategory(upperCategory: string, category = ''): boolean {
  const upper = upperCategory.trim();
  if (upper) return !NON_HOUSING_LH_CATEGORIES.some((name) => upper === name);
  return !/상가|토지|용지/.test(category);
}

export function isHousingAnnouncement(row: LhApiRow): boolean {
  return isHousingLhCategory(textOf(row, 'UPP_AIS_TP_NM'), textOf(row, 'AIS_TP_CD_NM'));
}

/** "2026.11.24", "20261124", "2026-11-24" 같은 날짜를 YYYYMMDD로 바꾼다. 알 수 없으면 undefined. */
export function toDateDigits(value: string | undefined | null): string | undefined {
  const digits = (value ?? '').replace(/\D/g, '');
  return digits.length === DATE_DIGITS_LENGTH ? digits : undefined;
}

/** "2026-12-15~2026-12-17" 같은 접수기간에서 마지막 날짜를 꺼낸다. */
export function applicationPeriodEnd(period: string | undefined | null): string | undefined {
  const parts = (period ?? '').split('~');
  return toDateDigits(parts.at(-1));
}

export type ListingDeadlineSource = {
  /** LH 공고 마감일(CLSG_DT) */
  closingDate?: string | null;
  applicationPeriod?: string | null;
};

/** 공고 마감일을 우선 쓰고, 없으면 접수기간 끝날을 마감일로 본다. */
export function resolveListingDeadline({ closingDate, applicationPeriod }: ListingDeadlineSource): string | undefined {
  return toDateDigits(closingDate) ?? applicationPeriodEnd(applicationPeriod);
}

/** 한국 시간 기준 오늘을 YYYYMMDD로 만든다. */
export function koreanTodayDigits(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(now)
    .replace(/\D/g, '');
}

/**
 * 기관이 알려준 상태가 진행 중이어도 마감일이 지났으면 접수마감으로 바꾼다.
 * 마감일 당일까지는 진행 중으로 둔다.
 */
export function resolveEffectiveStatus(status: string, deadline: string | undefined, todayDigits: string): string {
  if (!isActiveListingStatus(status) || !deadline) return status;
  return deadline < todayDigits ? CLOSED_LISTING_STATUS : status;
}

export type StoredListingState = ListingDeadlineSource & {
  sourceListingId: string;
  agency: string;
  status: string;
  upperCategory?: string | null;
  program?: string | null;
};

export type ListingStatusUpdate = { sourceListingId: string; status: string };

/**
 * 이번 수집에 들어오지 않은 기존 공고 중 진행 중으로 남은 것을 정리한다.
 * - LH 상가·토지 공고: 수집 제외
 * - 마감일이 지난 공고: 접수마감
 * 마감일을 모르거나 아직 남은 공고는 기관 응답에서 잠시 빠졌을 수 있으므로 그대로 둔다.
 */
export function reconcileMissingListings(
  stored: StoredListingState[],
  collectedIds: ReadonlySet<string>,
  todayDigits: string,
): ListingStatusUpdate[] {
  const updates: ListingStatusUpdate[] = [];
  for (const listing of stored) {
    if (collectedIds.has(listing.sourceListingId) || !isActiveListingStatus(listing.status)) continue;
    if (listing.agency === 'LH' && !isHousingLhCategory(listing.upperCategory ?? '', listing.program ?? '')) {
      updates.push({ sourceListingId: listing.sourceListingId, status: EXCLUDED_LISTING_STATUS });
      continue;
    }
    const nextStatus = resolveEffectiveStatus(listing.status, resolveListingDeadline(listing), todayDigits);
    if (nextStatus !== listing.status) updates.push({ sourceListingId: listing.sourceListingId, status: nextStatus });
  }
  return updates;
}
