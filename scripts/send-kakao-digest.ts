import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  buildDailyDigestText,
  resolveDigestSyncStatus,
  type DigestNotificationKind,
  type LatestSyncRun,
} from '../domain/daily-digest.ts';
import { buildDailyReport, type ReportListing, type ReportNotification } from '../domain/daily-report.ts';
import { KakaoMessageClient } from '../infrastructure/kakao/kakao-message-api.ts';
import { NotionReportClient } from '../infrastructure/notion/notion-report-api.ts';
import { optionalEnv, requiredEnv } from './script-env.ts';

// 매일 Notion에 상세 리포트를 쓰고, 카카오톡 "나에게 보내기"로 요약과 리포트 링크를 보낸다.

const DEFAULT_SITE_URL = 'https://1sanguk.github.io/Real_Estate_Helper/';
const FIRST_DIGEST_LOOKBACK_MS = 24 * 60 * 60 * 1000;
const DIGEST_BUTTON_TITLE = '상세 리포트 보기';
const ACTIVE_LISTING_STATUSES = ['공고중', '정정공고중', '접수중'];

type Recipient = { user_id: string; refresh_token: string; last_sent_at: string | null };
type NotificationRow = { kind: DigestNotificationKind; message: string; source_listing_id: string | null };
type ListingRow = { source_listing_id: string; title: string; agency: string; application_period: string | null; status: string; source_url: string };
type MatchRow = { source_listing_id: string; match_status: string; reason: string | null };

async function loadRecipient(db: SupabaseClient): Promise<Recipient> {
  const { data, error } = await db.from('kakao_digest_recipients').select('user_id,refresh_token,last_sent_at').maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('카카오 요약 수신자가 등록되지 않았습니다. npm run kakao:register로 먼저 등록하세요.');
  return data as Recipient;
}

async function loadNotifications(db: SupabaseClient, userId: string, since: string): Promise<ReportNotification[]> {
  const { data: rows, error } = await db.from('user_notifications')
    .select('kind,message,source_listing_id')
    .eq('user_id', userId)
    .gt('created_at', since)
    .order('created_at', { ascending: true });
  if (error) throw error;
  const notifications = (rows ?? []) as NotificationRow[];
  const listingIds = [...new Set(notifications.flatMap((row) => row.source_listing_id ? [row.source_listing_id] : []))];
  if (!listingIds.length) return notifications.map(({ kind, message }) => ({ kind, message }));

  const [{ data: listings, error: listingError }, { data: matches, error: matchError }] = await Promise.all([
    db.from('official_listings')
      .select('source_listing_id,title,agency,application_period,status,source_url')
      .in('source_listing_id', listingIds),
    db.from('user_listing_matches')
      .select('source_listing_id,match_status,reason')
      .eq('user_id', userId)
      .in('source_listing_id', listingIds),
  ]);
  if (listingError) throw listingError;
  if (matchError) throw matchError;
  const matchById = new Map(((matches ?? []) as MatchRow[]).map((match) => [match.source_listing_id, match]));
  const listingById = new Map(((listings ?? []) as ListingRow[]).map((row): [string, ReportListing] => {
    const match = matchById.get(row.source_listing_id);
    return [row.source_listing_id, {
      sourceListingId: row.source_listing_id,
      title: row.title,
      agency: row.agency,
      applicationPeriod: row.application_period ?? undefined,
      status: row.status,
      sourceUrl: row.source_url,
      matchStatus: match?.match_status,
      matchReason: match?.reason ?? undefined,
    }];
  }));
  return notifications.map(({ kind, message, source_listing_id }) => ({
    kind,
    message,
    listing: source_listing_id ? listingById.get(source_listing_id) : undefined,
  }));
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
  const { data, error } = await db.from('official_listings').select('agency').in('status', ACTIVE_LISTING_STATUSES);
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
const since = recipient.last_sent_at ?? new Date(startedAt.getTime() - FIRST_DIGEST_LOOKBACK_MS).toISOString();
const [notifications, latestRun, activeListingAgencies] = await Promise.all([
  loadNotifications(db, recipient.user_id, since),
  loadLatestSyncRun(db),
  loadActiveListingAgencies(db),
]);
const syncStatus = resolveDigestSyncStatus(latestRun, startedAt);
const report = buildDailyReport({ now: startedAt, syncStatus, notifications, activeListingAgencies });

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
  text: buildDailyDigestText({ now: startedAt, notifications, syncStatus, reportPublished: Boolean(reportUrl) }),
  linkUrl: reportUrl ?? optionalEnv('PUBLIC_SITE_URL') ?? DEFAULT_SITE_URL,
  buttonTitle: DIGEST_BUTTON_TITLE,
});
await updateRecipient(db, recipient.user_id, { last_sent_at: startedAt.toISOString() });
console.log(`일일 요약 발송 완료: 알림 ${notifications.length}건, Notion 리포트 ${reportUrl ? '생성' : '실패'}`);
if (reportError) throw reportError;
