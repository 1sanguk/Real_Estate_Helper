import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  ELIGIBLE_MATCH_STATUS,
  NEEDS_CHECK_MATCH_STATUS,
  selectApplicationCandidates,
  type ApplicationCandidate,
  type CandidateSource,
} from '../domain/application-candidates.ts';
import { ACTIVE_LISTING_STATUSES, type LhApiRow } from '../domain/dashboard.ts';
import { buildDailyDigestText, resolveDigestSyncStatus, type LatestSyncRun } from '../domain/daily-digest.ts';
import { buildDailyReport } from '../domain/daily-report.ts';
import type { PreferenceApplicant } from '../domain/housing-preference.ts';
import { isCoupleOrNewbornHousehold } from '../domain/target-group.ts';
import { KakaoMessageClient } from '../infrastructure/kakao/kakao-message-api.ts';
import { complexAreaTexts, complexLocationTexts } from '../infrastructure/lh/lh-complex-fields.ts';
import { NotionReportClient } from '../infrastructure/notion/notion-report-api.ts';
import { optionalEnv, requiredEnv } from './script-env.ts';

// 매일 내 조건(자격 판정 + 서울·판교 투룸 이상)에 맞는 지원 후보를 골라
// Notion에 상세 리포트를 쓰고, 카카오톡 "나에게 보내기"로 요약과 리포트 링크를 보낸다.

const DEFAULT_SITE_URL = 'https://1sanguk.github.io/Real_Estate_Helper/';
const FIRST_DIGEST_LOOKBACK_MS = 24 * 60 * 60 * 1000;
const DIGEST_BUTTON_TITLE = '상세 리포트 보기';

type Recipient = { user_id: string; refresh_token: string; last_sent_at: string | null };
type MatchRow = { source_listing_id: string; match_status: string; reason: string | null };
type ListingRow = {
  source_listing_id: string; title: string; agency: string; program: string; region: string;
  address: string | null; area: string | null; status: string; application_period: string | null;
  published_at: string | null; source_url: string;
};
type DetailRow = { source_listing_id: string; complexes: LhApiRow[] | null };

async function loadRecipient(db: SupabaseClient): Promise<Recipient> {
  const { data, error } = await db.from('kakao_digest_recipients').select('user_id,refresh_token,last_sent_at').maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('카카오 요약 수신자가 등록되지 않았습니다. npm run kakao:register로 먼저 등록하세요.');
  return data as Recipient;
}

function toCandidateSource(listing: ListingRow, match: MatchRow, complexes: LhApiRow[]): CandidateSource {
  return {
    sourceListingId: listing.source_listing_id,
    title: listing.title,
    agency: listing.agency,
    program: listing.program,
    region: listing.region,
    status: listing.status,
    applicationPeriod: listing.application_period ?? undefined,
    publishedAt: listing.published_at ?? undefined,
    sourceUrl: listing.source_url,
    matchStatus: match.match_status,
    matchReason: match.reason ?? undefined,
    addresses: [listing.address ?? '', ...complexLocationTexts(complexes)].filter(Boolean),
    areaTexts: [listing.area ?? '', ...complexAreaTexts(complexes)].filter(Boolean),
  };
}

/** 자격 판정이 "가능성 있음"·"추가 확인"인 진행 중 공고를 읽어 지원 후보를 고른다. */
async function loadApplicationCandidates(db: SupabaseClient, userId: string, since: Date): Promise<ApplicationCandidate[]> {
  const { data: matches, error: matchError } = await db.from('user_listing_matches')
    .select('source_listing_id,match_status,reason')
    .eq('user_id', userId)
    .in('match_status', [ELIGIBLE_MATCH_STATUS, NEEDS_CHECK_MATCH_STATUS]);
  if (matchError) throw matchError;
  const matchById = new Map(((matches ?? []) as MatchRow[]).map((match) => [match.source_listing_id, match]));
  if (!matchById.size) return [];

  const listingIds = [...matchById.keys()];
  const [{ data: listings, error: listingError }, { data: details, error: detailError }] = await Promise.all([
    db.from('official_listings')
      .select('source_listing_id,title,agency,program,region,address,area,status,application_period,published_at,source_url')
      .in('source_listing_id', listingIds)
      .in('status', [...ACTIVE_LISTING_STATUSES]),
    db.from('listing_details').select('source_listing_id,complexes').in('source_listing_id', listingIds),
  ]);
  if (listingError) throw listingError;
  if (detailError) throw detailError;
  const complexesById = new Map(((details ?? []) as DetailRow[]).map((row) => [row.source_listing_id, row.complexes ?? []]));
  const sources = ((listings ?? []) as ListingRow[]).map((listing) => toCandidateSource(
    listing,
    matchById.get(listing.source_listing_id)!,
    complexesById.get(listing.source_listing_id) ?? [],
  ));
  const documentTextsById = await loadDocumentTexts(db, sources.filter((item) => !item.areaTexts.length).map((item) => item.sourceListingId));
  return selectApplicationCandidates(
    sources.map((item) => ({ ...item, documentTexts: documentTextsById.get(item.sourceListingId) ?? [] })),
    since,
    await loadApplicant(db, userId),
  );
}

/** 계층별로 신청 가능한 주택형(행복주택 신혼부부형 등)을 가리기 위해 수신자의 가구 정보만 읽는다. */
async function loadApplicant(db: SupabaseClient, userId: string): Promise<PreferenceApplicant> {
  const { data, error } = await db.from('profiles')
    .select('is_married,marriage_date,expected_marriage_date,has_children,is_pregnant')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return { isCoupleOrNewbornHousehold: isCoupleOrNewbornHousehold({ age: null, ...data }) };
}

/** 면적 정보가 없는 공고는 분석해 둔 공고문 본문에서 전용면적과 방 개수 표현을 찾도록 본문을 읽어 온다. */
async function loadDocumentTexts(db: SupabaseClient, listingIds: string[]): Promise<Map<string, string[]>> {
  const texts = new Map<string, string[]>();
  if (!listingIds.length) return texts;
  const { data, error } = await db.from('listing_document_analyses')
    .select('source_listing_id,text_content')
    .in('source_listing_id', listingIds)
    .eq('extraction_status', 'succeeded');
  if (error) throw error;
  for (const row of (data ?? []) as Array<{ source_listing_id: string; text_content: string | null }>) {
    if (row.text_content) texts.set(row.source_listing_id, [...(texts.get(row.source_listing_id) ?? []), row.text_content]);
  }
  return texts;
}

async function loadLatestSyncRun(db: SupabaseClient): Promise<LatestSyncRun | null> {
  const { data, error } = await db.from('listing_sync_runs')
    .select('status,started_at')
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data as LatestSyncRun | null;
}

async function loadActiveListingAgencies(db: SupabaseClient): Promise<string[]> {
  const { data, error } = await db.from('official_listings').select('agency').in('status', [...ACTIVE_LISTING_STATUSES]);
  if (error) throw error;
  return (data ?? []).map((row: { agency: string }) => row.agency);
}

async function updateRecipient(db: SupabaseClient, userId: string, values: Partial<Recipient>): Promise<void> {
  const { error } = await db.from('kakao_digest_recipients')
    .update({ ...values, updated_at: new Date().toISOString() })
    .eq('user_id', userId);
  if (error) throw error;
}

const db = createClient(requiredEnv('NEXT_PUBLIC_SUPABASE_URL'), requiredEnv('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false, autoRefreshToken: false },
});
const kakao = new KakaoMessageClient({
  restApiKey: requiredEnv('KAKAO_REST_API_KEY'),
  clientSecret: optionalEnv('KAKAO_CLIENT_SECRET'),
});
const notion = new NotionReportClient({
  token: requiredEnv('NOTION_TOKEN'),
  databaseId: requiredEnv('NOTION_REPORT_DATABASE_ID'),
});

const recipient = await loadRecipient(db);
const tokens = await kakao.refreshAccessToken(recipient.refresh_token);
// 새 갱신 토큰을 잃으면 다음 발송이 불가능하므로 발송 전에 먼저 저장한다.
if (tokens.refreshToken) await updateRecipient(db, recipient.user_id, { refresh_token: tokens.refreshToken });

const startedAt = new Date();
const since = recipient.last_sent_at ? new Date(recipient.last_sent_at) : new Date(startedAt.getTime() - FIRST_DIGEST_LOOKBACK_MS);
const [candidates, latestRun, activeListingAgencies] = await Promise.all([
  loadApplicationCandidates(db, recipient.user_id, since),
  loadLatestSyncRun(db),
  loadActiveListingAgencies(db),
]);
const syncStatus = resolveDigestSyncStatus(latestRun, startedAt);
const report = buildDailyReport({ now: startedAt, syncStatus, candidates, activeListingAgencies });

// Notion이 실패해도 카카오 요약은 보내고, 실패 사실을 요약과 작업 결과에 남긴다.
let reportUrl: string | undefined;
let reportError: unknown;
try {
  reportUrl = await notion.publishDailyReport(report);
} catch (error) {
  reportError = error;
  console.error('Notion 상세 리포트 생성 실패:', error instanceof Error ? error.message : error);
}

await kakao.sendTextToMe(tokens.accessToken, {
  text: buildDailyDigestText({ now: startedAt, candidates, syncStatus, reportPublished: Boolean(reportUrl) }),
  linkUrl: reportUrl ?? optionalEnv('PUBLIC_SITE_URL') ?? DEFAULT_SITE_URL,
  buttonTitle: DIGEST_BUTTON_TITLE,
});
await updateRecipient(db, recipient.user_id, { last_sent_at: startedAt.toISOString() });
console.log(`일일 요약 발송 완료: 추천 ${report.counts.recommended}건, 확인 필요 ${report.counts.needsCheck}건, Notion 리포트 ${reportUrl ? '생성' : '실패'}`);
if (reportError) throw reportError;
