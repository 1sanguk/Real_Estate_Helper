import assert from 'node:assert/strict';
import test from 'node:test';
import { assessRoomFit } from '../domain/housing-preference.ts';
import { parseSharedStrings, parseSheetRows } from '../infrastructure/documents/xlsx-sheet.ts';
import { formatSupplyListText, isSupplyListAttachment, parseSupplyListUnits } from '../infrastructure/lh/lh-supply-list.ts';

const sharedStringsXml = `<sst><si><t>청년 매입임대주택 공급대상주택 목록</t></si><si><t>공급형</t></si>
<si><t xml:space="preserve">전용
면적</t></si><si><t>방수</t></si><si><t>단독(1인)</t></si><si><t>순번</t></si></sst>`;

const sheetXml = `<worksheet><sheetData>
<row r="1"><c r="A1" t="s"><v>0</v></c></row>
<row r="2"><c r="A2" t="s"><v>5</v></c><c r="J2" t="s"><v>1</v></c><c r="L2" t="s"><v>2</v></c><c r="O2" t="s"><v>3</v></c></row>
<row r="3"><c r="A3"><v>1</v></c><c r="J3" t="s"><v>4</v></c><c r="L3"><v>29.99</v></c><c r="O3"><v>2</v></c></row>
<row r="4"><c r="A4"><v>2</v></c><c r="J4" t="s"><v>4</v></c><c r="L4"><v>59.34</v></c><c r="O4"><v>3</v></c></row>
<row r="5"><c r="A5"/></row>
</sheetData></worksheet>`;

void test('xlsx 시트를 공유 문자열과 함께 행·열 표로 읽는다', () => {
  const rows = parseSheetRows(sheetXml, parseSharedStrings(sharedStringsXml));
  assert.equal(rows[1]?.L, '전용\n면적');
  assert.equal(rows[2]?.L, '29.99');
  assert.deepEqual(rows[4], {});
});

void test('공급주택목록에서 주택별 전용면적·방 수를 꺼내 평형 판단에 쓴다', () => {
  const units = parseSupplyListUnits(parseSheetRows(sheetXml, parseSharedStrings(sharedStringsXml)));
  assert.deepEqual(units, [
    { exclusiveAreaSqm: 29.99, roomCount: 2, supplyType: '단독(1인)' },
    { exclusiveAreaSqm: 59.34, roomCount: 3, supplyType: '단독(1인)' },
  ]);
  const text = formatSupplyListText(units);
  assert.equal(text.split('\n')[0], '전용면적 29.99㎡ 방 2개 (단독(1인))');
  assert.deepEqual(assessRoomFit([], [text]), { roomFit: 'fits', maxExclusiveAreaSqm: 59.34 });
  assert.equal(assessRoomFit([], [formatSupplyListText(units.slice(0, 1))]).roomFit, 'too-small', '방 2개여도 35㎡ 미만이면 제외');
});

void test('주택목록 xlsx 첨부만 공급주택목록으로 본다', () => {
  assert.equal(isSupplyListAttachment('26년_4차_청년매입임대_공급주택목록(서울지역본부).xlsx'), true);
  assert.equal(isSupplyListAttachment('26년_4차_청년매입임대_QnA(서울지역본부).hwpx'), false);
});
