// 외부 라이브러리 없이 xlsx 첫 시트의 셀 값을 읽는다. xlsx는 zip 안의 XML 묶음이므로
// 공유 문자열(sharedStrings.xml)과 시트(sheet1.xml)만 풀어 행·열 표로 바꾼다.

/** 한 행을 열 문자(A, B, …)별 셀 값으로 나타낸다. 빈 셀은 담지 않는다. */
export type SheetRow = Record<string, string>;

const XML_ENTITIES: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&apos;': "'" };

function decodeXml(text: string): string {
  return text.replace(/&(?:lt|gt|amp|quot|apos);/g, (entity) => XML_ENTITIES[entity]!);
}

export function parseSharedStrings(xml: string): string[] {
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map((item) => [...item[1]!.matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((text) => decodeXml(text[1]!)).join(''));
}

export function parseSheetRows(sheetXml: string, sharedStrings: string[]): SheetRow[] {
  return [...sheetXml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((row) => {
    const cells: SheetRow = {};
    for (const cell of row[1]!.matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const [, column, attributes, body = ''] = cell;
      const raw = body.match(/<v>([^<]*)<\/v>/)?.[1] ?? body.match(/<t[^>]*>([^<]*)<\/t>/)?.[1];
      if (raw === undefined || raw === '') continue;
      cells[column!] = /t="s"/.test(attributes!) ? sharedStrings[Number(raw)] ?? '' : decodeXml(raw);
    }
    return cells;
  });
}
