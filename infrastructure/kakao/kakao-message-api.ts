import { createRetryingFetch } from '../http/retrying-fetch.ts';

export const KAKAO_TOKEN_URL = 'https://kauth.kakao.com/oauth/token';
export const KAKAO_SEND_TO_ME_URL = 'https://kapi.kakao.com/v2/api/talk/memo/default/send';

const FORM_CONTENT_TYPE = 'application/x-www-form-urlencoded;charset=utf-8';
const REQUEST_TIMEOUT_MS = 15_000;

type FetchLike = typeof fetch;

export type KakaoClientOptions = {
  restApiKey: string;
  clientSecret?: string;
  fetchImpl?: FetchLike;
  /** 일시적 오류 재시도 대기 시간 기준(테스트용) */
  retryBaseDelayMs?: number;
};

export type KakaoTokenSet = {
  accessToken: string;
  /** 최초 발급 시에는 항상, 갱신 시에는 만료가 가까울 때만 새 갱신 토큰이 들어 있다. */
  refreshToken?: string;
};

export type KakaoTextMessage = {
  text: string;
  linkUrl: string;
  buttonTitle: string;
};

type KakaoTokenResponse = {
  access_token?: string;
  refresh_token?: string;
};

type KakaoSendResponse = {
  result_code?: number;
};

export class KakaoApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'KakaoApiError';
    this.status = status;
  }
}

async function readErrorReason(response: Response): Promise<string> {
  const body = await response.text().catch(() => '');
  try {
    const parsed = JSON.parse(body) as { msg?: string; error_description?: string; code?: number | string; error_code?: string };
    const code = parsed.error_code ?? parsed.code;
    const message = parsed.error_description ?? parsed.msg;
    return [code, message].filter(Boolean).join(' ') || `HTTP ${response.status}`;
  } catch {
    return `HTTP ${response.status}`;
  }
}

export class KakaoMessageClient {
  readonly #restApiKey: string;
  readonly #clientSecret?: string;
  readonly #fetch: FetchLike;

  constructor({ restApiKey, clientSecret, fetchImpl = fetch, retryBaseDelayMs }: KakaoClientOptions) {
    this.#restApiKey = restApiKey;
    this.#clientSecret = clientSecret;
    this.#fetch = createRetryingFetch(fetchImpl, { timeoutMs: REQUEST_TIMEOUT_MS, baseDelayMs: retryBaseDelayMs });
  }

  async #postForm(url: string, form: Record<string, string>, accessToken?: string): Promise<Response> {
    const headers: Record<string, string> = { 'content-type': FORM_CONTENT_TYPE };
    if (accessToken) headers.authorization = `Bearer ${accessToken}`;
    return this.#fetch(url, {
      method: 'POST',
      headers,
      body: new URLSearchParams(form),
    });
  }

  async #requestToken(form: Record<string, string>): Promise<KakaoTokenSet> {
    const response = await this.#postForm(KAKAO_TOKEN_URL, {
      ...form,
      client_id: this.#restApiKey,
      ...(this.#clientSecret ? { client_secret: this.#clientSecret } : {}),
    });
    if (!response.ok) throw new KakaoApiError(`카카오 토큰 요청 실패: ${await readErrorReason(response)}`, response.status);
    const body = (await response.json()) as KakaoTokenResponse;
    if (!body.access_token) throw new KakaoApiError('카카오 토큰 응답에 access_token이 없습니다.', response.status);
    return { accessToken: body.access_token, refreshToken: body.refresh_token };
  }

  /** 최초 등록 시 인가 코드를 토큰으로 바꾼다. */
  exchangeAuthorizationCode(code: string, redirectUri: string): Promise<KakaoTokenSet> {
    return this.#requestToken({ grant_type: 'authorization_code', code, redirect_uri: redirectUri });
  }

  refreshAccessToken(refreshToken: string): Promise<KakaoTokenSet> {
    return this.#requestToken({ grant_type: 'refresh_token', refresh_token: refreshToken });
  }

  async sendTextToMe(accessToken: string, message: KakaoTextMessage): Promise<void> {
    const templateObject = {
      object_type: 'text',
      text: message.text,
      link: { web_url: message.linkUrl, mobile_web_url: message.linkUrl },
      button_title: message.buttonTitle,
    };
    const response = await this.#postForm(
      KAKAO_SEND_TO_ME_URL,
      { template_object: JSON.stringify(templateObject) },
      accessToken,
    );
    if (!response.ok) throw new KakaoApiError(`카카오톡 나에게 보내기 실패: ${await readErrorReason(response)}`, response.status);
    const body = (await response.json()) as KakaoSendResponse;
    if (body.result_code !== 0) throw new KakaoApiError(`카카오톡 나에게 보내기 실패: result_code ${body.result_code}`, response.status);
  }
}
