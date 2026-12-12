import assert from 'node:assert/strict';
import test from 'node:test';
import {
  KAKAO_SEND_TO_ME_URL,
  KAKAO_TOKEN_URL,
  KakaoApiError,
  KakaoMessageClient,
} from '../infrastructure/kakao/kakao-message-api.ts';

type RecordedRequest = { url: string; headers: Record<string, string>; form: URLSearchParams };

function fakeFetch(responses: Response[], requests: RecordedRequest[]): typeof fetch {
  return (async (input: string | URL, init?: RequestInit) => {
    requests.push({
      url: input.toString(),
      headers: init?.headers as Record<string, string>,
      form: init?.body as URLSearchParams,
    });
    const response = responses.shift();
    if (!response) throw new Error('예상하지 못한 요청');
    return response;
  }) as typeof fetch;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

void test('갱신 토큰으로 액세스 토큰을 받고 회전된 갱신 토큰을 돌려준다', async () => {
  const requests: RecordedRequest[] = [];
  const client = new KakaoMessageClient({
    restApiKey: 'rest-key',
    clientSecret: 'secret',
    fetchImpl: fakeFetch([json({ access_token: 'access', refresh_token: 'rotated' })], requests),
  });
  const tokens = await client.refreshAccessToken('old-refresh');
  assert.deepEqual(tokens, { accessToken: 'access', refreshToken: 'rotated' });
  assert.equal(requests[0].url, KAKAO_TOKEN_URL);
  assert.equal(requests[0].form.get('grant_type'), 'refresh_token');
  assert.equal(requests[0].form.get('client_id'), 'rest-key');
  assert.equal(requests[0].form.get('client_secret'), 'secret');
  assert.equal(requests[0].form.get('refresh_token'), 'old-refresh');
});

void test('Client Secret이 없으면 요청에 넣지 않는다', async () => {
  const requests: RecordedRequest[] = [];
  const client = new KakaoMessageClient({
    restApiKey: 'rest-key',
    fetchImpl: fakeFetch([json({ access_token: 'access' })], requests),
  });
  const tokens = await client.refreshAccessToken('refresh');
  assert.equal(tokens.refreshToken, undefined);
  assert.equal(requests[0].form.has('client_secret'), false);
});

void test('나에게 보내기는 텍스트 템플릿과 Bearer 토큰으로 요청한다', async () => {
  const requests: RecordedRequest[] = [];
  const client = new KakaoMessageClient({
    restApiKey: 'rest-key',
    fetchImpl: fakeFetch([json({ result_code: 0 })], requests),
  });
  await client.sendTextToMe('access', { text: '요약', linkUrl: 'https://example.com/', buttonTitle: '확인' });
  assert.equal(requests[0].url, KAKAO_SEND_TO_ME_URL);
  assert.equal(requests[0].headers.authorization, 'Bearer access');
  assert.deepEqual(JSON.parse(requests[0].form.get('template_object') ?? '{}'), {
    object_type: 'text',
    text: '요약',
    link: { web_url: 'https://example.com/', mobile_web_url: 'https://example.com/' },
    button_title: '확인',
  });
});

void test('카카오 오류 응답의 코드와 메시지를 오류에 담는다', async () => {
  const client = new KakaoMessageClient({
    restApiKey: 'rest-key',
    fetchImpl: fakeFetch([json({ code: -401, msg: 'this access token does not exist' }, 401)], []),
  });
  await assert.rejects(
    client.sendTextToMe('expired', { text: '요약', linkUrl: 'https://example.com/', buttonTitle: '확인' }),
    (error: unknown) => error instanceof KakaoApiError && error.status === 401 && error.message.includes('-401'),
  );
});
