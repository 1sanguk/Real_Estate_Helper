// Supabase는 이메일 인증을 켠 상태에서 이미 가입된 이메일로 다시 가입하면,
// 계정 존재 여부를 숨기려고 오류 대신 identities가 빈 가짜 사용자를 돌려준다.
// 이때는 새 계정도, 인증 메일도 만들어지지 않으므로 성공으로 처리하면 안 된다.

export type SignupOutcome = 'signed-in' | 'verify-email' | 'existing-email';

interface SignupResultData {
  user: { identities?: unknown[] | null } | null;
  session: unknown;
}

export function classifySignupResult(data: SignupResultData): SignupOutcome {
  if (data.session) return 'signed-in';
  const identities = data.user?.identities;
  if (Array.isArray(identities) && identities.length === 0) return 'existing-email';
  return 'verify-email';
}
