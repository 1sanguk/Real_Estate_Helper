import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { extractEligibilityRules, extractRequiredDocuments } from '../domain/eligibility-extraction.ts';
import { extractRemoteDocumentText } from '../infrastructure/documents/extract-text.ts';
import { isSupplyListAttachment } from '../infrastructure/lh/lh-supply-list.ts';
import { extractShApplicationPeriod, shApplicationStatus } from '../infrastructure/sh/sh-api.ts';
import { fetchAllRows } from '../infrastructure/supabase/fetch-all-rows.ts';

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} 환경 변수가 필요합니다.`);
  return value;
}

const db = createClient(required('NEXT_PUBLIC_SUPABASE_URL'), required('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const { data: listings, error: listingError } = await db.from('official_listings').select('source_listing_id').in('status', ['공고중', '정정공고중', '접수중']);
if (listingError) throw listingError;
const listingIds = (listings ?? []).map((item) => item.source_listing_id);
const { data: attachments, error: attachmentError } = await db.from('listing_attachments')
  .select('id,source_listing_id,name,document_type,source_url').in('source_listing_id', listingIds)
  .or('document_type.ilike.%공고문%,name.ilike.%.pdf,name.ilike.%.hwpx');
if (attachmentError) throw attachmentError;
const { data: attachmentsWithSupplyList, error: supplyListError } = await db.from('listing_attachments')
  .select('id,source_listing_id,name,source_url').in('source_listing_id', listingIds).ilike('name', '%.xlsx');
if (supplyListError) throw supplyListError;
// 분석 기록은 마감된 공고까지 쌓이므로 1000건을 넘어도 빠짐없이 읽어 이미 끝난 문서를 다시 받지 않는다.
const completedAnalyses = await fetchAllRows<{ attachment_id: string }>((from, to) => db.from('listing_document_analyses')
  .select('attachment_id').eq('extraction_status', 'succeeded')
  .order('attachment_id')
  .range(from, to));
const completedIds = new Set(completedAnalyses.map((item) => item.attachment_id));

const selected = new Map<string, typeof attachments[number]>();
for (const attachment of attachments ?? []) {
  const current = selected.get(attachment.source_listing_id);
  const score = (item: typeof attachment) => (item.document_type.includes('정정공고문') ? 4 : item.document_type.includes('공고문') ? 2 : 0) + (item.name.toLowerCase().endsWith('.pdf') ? 2 : 1);
  if (!current || score(attachment) > score(current)) selected.set(attachment.source_listing_id, attachment);
}

/** 공고의 자격 규칙을 이 공고문에서 새로 뽑은 규칙으로 바꾼다. 추출 규칙이 나아져도 예전에 잘못 뽑힌 규칙이 남지 않게 지운 뒤 넣는다. */
async function replaceEligibilityRules(sourceListingId: string, attachmentId: string, text: string, analyzedAt: string) {
  const rules = extractEligibilityRules(text).map((rule) => ({
    source_listing_id: sourceListingId, attachment_id: attachmentId,
    rule_key: rule.ruleKey, operator: rule.operator, numeric_value: rule.numericValue,
    text_value: rule.textValue, description: rule.description,
    evidence_text: rule.evidenceText, confidence: rule.confidence, analyzed_at: analyzedAt,
  }));
  const { error: deleteError } = await db.from('listing_eligibility_rules').delete().eq('source_listing_id', sourceListingId);
  if (deleteError) throw deleteError;
  if (!rules.length) return;
  const { error } = await db.from('listing_eligibility_rules').upsert(rules, { onConflict: 'source_listing_id,rule_key,description' });
  if (error) throw error;
}

let succeeded = 0;
const pending = [...selected.values()].filter((attachment) =>
  process.env.FORCE_DOCUMENT_ANALYSIS === 'true' || !completedIds.has(attachment.id));
for (const attachment of pending) {
  try {
    const text = await extractRemoteDocumentText(attachment.source_url, attachment.name);
    const contentHash = createHash('sha256').update(text).digest('hex');
    const now = new Date().toISOString();
    const { error: analysisError } = await db.from('listing_document_analyses').upsert({
      attachment_id: attachment.id, source_listing_id: attachment.source_listing_id,
      extraction_status: 'succeeded', text_content: text, content_hash: contentHash,
      error_message: null, analyzed_at: now,
    }, { onConflict: 'attachment_id' });
    if (analysisError) throw analysisError;
    await replaceEligibilityRules(attachment.source_listing_id, attachment.id, text, now);
    const documents = extractRequiredDocuments(text).map((document) => ({
      source_listing_id: attachment.source_listing_id, attachment_id: attachment.id,
      document_name: document.documentName, requirement_type: document.requirementType,
      issuer: document.issuer, evidence_text: document.evidenceText, analyzed_at: now,
    }));
    if (documents.length) {
      const { error } = await db.from('listing_required_documents').upsert(documents, { onConflict: 'source_listing_id,document_name,requirement_type' });
      if (error) throw error;
    }
    if (attachment.source_listing_id.startsWith('SH-')) {
      const applicationPeriod = extractShApplicationPeriod(text);
      if (applicationPeriod) {
        const { error } = await db.from('official_listings').update({
          application_period: applicationPeriod,
          status: shApplicationStatus(applicationPeriod),
          synced_at: now,
        }).eq('source_listing_id', attachment.source_listing_id);
        if (error) throw error;
      }
    }
    succeeded++;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db.from('listing_document_analyses').upsert({
      attachment_id: attachment.id, source_listing_id: attachment.source_listing_id,
      extraction_status: /지원하지 않는/.test(message) ? 'unsupported' : 'failed',
      error_message: message.slice(0, 1000), analyzed_at: new Date().toISOString(),
    }, { onConflict: 'attachment_id' });
    console.warn(`문서 분석 실패 (${attachment.source_listing_id}): ${message}`);
  }
}
console.log(`문서 분석 완료: 전체 ${selected.size}건, 신규 대상 ${pending.length}건, 성공 ${succeeded}건`);

// 이미 분석한 공고문도 저장된 텍스트로 자격 규칙을 다시 뽑는다. 다시 내려받지 않으므로 추출 규칙을 고친 효과가 바로 반영된다.
const pendingIds = new Set(pending.map((attachment) => attachment.id));
const refreshTargets = [...selected.values()].filter((attachment) => completedIds.has(attachment.id) && !pendingIds.has(attachment.id));
let refreshed = 0;
if (refreshTargets.length) {
  const { data: storedTexts, error: storedTextError } = await db.from('listing_document_analyses')
    .select('attachment_id,source_listing_id,text_content')
    .in('attachment_id', refreshTargets.map((attachment) => attachment.id))
    .eq('extraction_status', 'succeeded');
  if (storedTextError) throw storedTextError;
  const now = new Date().toISOString();
  for (const stored of storedTexts ?? []) {
    if (!stored.text_content) continue;
    await replaceEligibilityRules(stored.source_listing_id, stored.attachment_id, stored.text_content, now);
    refreshed++;
  }
}
console.log(`자격 규칙 다시 추출: 대상 ${refreshTargets.length}건, 완료 ${refreshed}건`);

// LH 매입임대의 주택별 전용면적·방 수는 첨부 "공급주택목록"(xlsx)에만 있으므로 따로 읽어 둔다.
// 후보 판별은 공고문 분석 결과와 함께 이 텍스트에서 평형을 찾는다.
const supplyLists = (attachmentsWithSupplyList ?? []).filter((attachment) =>
  isSupplyListAttachment(attachment.name)
  && (process.env.FORCE_DOCUMENT_ANALYSIS === 'true' || !completedIds.has(attachment.id)));
let supplyListSucceeded = 0;
for (const attachment of supplyLists) {
  try {
    const text = await extractRemoteDocumentText(attachment.source_url, attachment.name);
    const { error } = await db.from('listing_document_analyses').upsert({
      attachment_id: attachment.id, source_listing_id: attachment.source_listing_id,
      extraction_status: 'succeeded', text_content: text,
      content_hash: createHash('sha256').update(text).digest('hex'),
      error_message: null, analyzed_at: new Date().toISOString(),
    }, { onConflict: 'attachment_id' });
    if (error) throw error;
    supplyListSucceeded++;
  } catch (error) {
    console.warn(`공급주택목록 분석 실패 (${attachment.source_listing_id}): ${error instanceof Error ? error.message : String(error)}`);
  }
}
console.log(`공급주택목록 분석: 대상 ${supplyLists.length}건, 성공 ${supplyListSucceeded}건`);

// 이미 분석한 SH 공고문이라도 접수기간 추출 규칙이 나아지면 다시 읽어 비어 있는 접수기간을 채운다.
const { data: shWithoutPeriod, error: shError } = await db.from('official_listings')
  .select('source_listing_id').eq('agency', 'SH').is('application_period', null)
  .in('status', ['공고중', '정정공고중', '접수중']);
if (shError) throw shError;
const shIds = (shWithoutPeriod ?? []).map((item) => item.source_listing_id);
if (shIds.length) {
  const { data: analyses, error: analysisError } = await db.from('listing_document_analyses')
    .select('source_listing_id,text_content').in('source_listing_id', shIds).eq('extraction_status', 'succeeded');
  if (analysisError) throw analysisError;
  let filled = 0;
  for (const analysis of analyses ?? []) {
    const applicationPeriod = analysis.text_content ? extractShApplicationPeriod(analysis.text_content) : undefined;
    if (!applicationPeriod) continue;
    const { error } = await db.from('official_listings').update({
      application_period: applicationPeriod,
      status: shApplicationStatus(applicationPeriod),
    }).eq('source_listing_id', analysis.source_listing_id);
    if (error) throw error;
    filled++;
  }
  console.log(`SH 접수기간 보완: 대상 ${shIds.length}건, 채움 ${filled}건`);
}
