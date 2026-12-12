import { createClient } from '@supabase/supabase-js';
import { KakaoMessageClient } from '../infrastructure/kakao/kakao-message-api.ts';
import { optionalEnv, requiredEnv } from './script-env.ts';

// 사용법
// 1) npm run kakao:register            → 동의 화면 주소를 출력한다.
// 2) 브라우저에서 동의한 뒤 이동한 주소의 code 값을 복사한다.
// 3) npm run kakao:register -- <code>  → 토큰을 받아 Supabase에 저장한다. 토큰 값은 출력하지 않는다.

const KAKAO_AUTHORIZE_URL = 'https://kauth.kakao.com/oauth/authorize';
const TALK_MESSAGE_SCOPE = 'talk_message';

const restApiKey = requiredEnv('KAKAO_REST_API_KEY');
const redirectUri = requiredEnv('KAKAO_REDIRECT_URI');
const authorizationCode = process.argv[2]?.trim();

if (!authorizationCode) {
  const authorizeUrl = new URL(KAKAO_AUTHORIZE_URL);
  authorizeUrl.searchParams.set('client_id', restApiKey);
  authorizeUrl.searchParams.set('redirect_uri', redirectUri);
  authorizeUrl.searchParams.set('response_type', 'code');
  authorizeUrl.searchParams.set('scope', TALK_MESSAGE_SCOPE);
  console.log('아래 주소를 브라우저에서 열어 동의한 뒤, 이동한 주소의 code 값을 인자로 다시 실행하세요.');
  console.log(authorizeUrl.toString());
} else {
  const kakao = new KakaoMessageClient({ restApiKey, clientSecret: optionalEnv('KAKAO_CLIENT_SECRET') });
  const tokens = await kakao.exchangeAuthorizationCode(authorizationCode, redirectUri);
  if (!tokens.refreshToken) throw new Error('카카오 응답에 refresh_token이 없습니다.');

  const db = createClient(requiredEnv('NEXT_PUBLIC_SUPABASE_URL'), requiredEnv('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await db.from('kakao_digest_recipients').upsert({
    user_id: requiredEnv('KAKAO_DIGEST_USER_ID'),
    refresh_token: tokens.refreshToken,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id' });
  if (error) throw error;
  console.log('카카오톡 일일 요약 수신자로 등록했습니다.');
}
