-- 카카오톡 "나에게 보내기"로 매일 공고 요약을 받을 운영자 한 명의 토큰을 보관한다.
-- 토큰은 서버(service role)만 읽고 쓰며, 브라우저 사용자에게는 노출하지 않는다.
create table if not exists public.kakao_digest_recipients (
  user_id uuid primary key references auth.users(id) on delete cascade,
  refresh_token text not null,
  last_sent_at timestamptz,
  updated_at timestamptz not null default now()
);

-- 본인 토큰만 저장하는 정책이므로 행을 하나로 제한한다.
create unique index if not exists kakao_digest_recipients_single_owner_idx
  on public.kakao_digest_recipients ((true));

alter table public.kakao_digest_recipients enable row level security;

revoke all on public.kakao_digest_recipients from anon, authenticated;

comment on table public.kakao_digest_recipients is '카카오톡 일일 공고 요약 수신자(운영자 1명)의 갱신 토큰과 마지막 발송 시각';
