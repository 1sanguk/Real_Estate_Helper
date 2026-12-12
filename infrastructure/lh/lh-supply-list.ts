import type { SheetRow } from '../documents/xlsx-sheet.ts';

// LH 매입임대 공고는 주택별 전용면적·방 수를 공고문이 아니라 첨부 "공급주택목록"(xlsx)에만 싣는다.

export type SupplyListUnit = {
  exclusiveAreaSqm: number;
  roomCount?: number;
  supplyType?: string;
};

const SUPPLY_LIST_NAME_PATTERN = /주택\s*목록/;

export function isSupplyListAttachment(name: string): boolean {
  return SUPPLY_LIST_NAME_PATTERN.test(name) && name.toLowerCase().endsWith('.xlsx');
}

const compact = (text: string) => text.replace(/\s+/g, '');

type SupplyListColumns = { area: string; rooms?: string; supplyType?: string };

/** 머리글 행에서 "전용면적"·"방수"·"공급형" 열을 찾는다. 머리글이 여러 줄로 나뉘어 있어 "전용면적" 셀이 있는 행을 머리글로 본다. */
function findColumns(rows: SheetRow[]): { columns: SupplyListColumns; headerIndex: number } | undefined {
  for (const [headerIndex, row] of rows.entries()) {
    const columnOf = (label: string) => Object.keys(row).find((column) => compact(row[column]!) === label);
    const area = columnOf('전용면적');
    if (area) return { headerIndex, columns: { area, rooms: columnOf('방수'), supplyType: columnOf('공급형') } };
  }
  return undefined;
}

function toPositiveNumber(value: string | undefined): number | undefined {
  const number = Number(value);
  return value && Number.isFinite(number) && number > 0 ? number : undefined;
}

export function parseSupplyListUnits(rows: SheetRow[]): SupplyListUnit[] {
  const header = findColumns(rows);
  if (!header) return [];
  const { columns } = header;
  return rows.slice(header.headerIndex + 1).flatMap((row) => {
    const exclusiveAreaSqm = toPositiveNumber(row[columns.area]);
    if (!exclusiveAreaSqm) return [];
    return [{
      exclusiveAreaSqm,
      roomCount: columns.rooms ? toPositiveNumber(row[columns.rooms]) : undefined,
      supplyType: columns.supplyType ? row[columns.supplyType] : undefined,
    }];
  });
}

/**
 * 주택 목록을 공고문 본문과 같은 형식의 문장으로 바꾼다.
 * 후보 판별은 이 문장에서 "전용면적 29.99㎡", "방 2개"를 읽어 평형을 판단한다.
 */
export function formatSupplyListText(units: SupplyListUnit[]): string {
  return units.map((unit) => [
    `전용면적 ${unit.exclusiveAreaSqm.toFixed(2)}㎡`,
    unit.roomCount ? `방 ${unit.roomCount}개` : '',
    unit.supplyType ? `(${unit.supplyType})` : '',
  ].filter(Boolean).join(' ')).join('\n');
}
