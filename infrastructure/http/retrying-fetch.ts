type FetchLike = typeof fetch;

export type RetryingFetchOptions = {
  /** 시도 한 번의 제한 시간. 재시도마다 새로 적용한다. */
  timeoutMs: number;
  maxAttempts?: number;
  baseDelayMs?: number;
  wait?: (ms: number) => Promise<void>;
};

const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_BASE_DELAY_MS = 2_000;
// 요청이 처리되지 않았을 가능성이 높은 일시적 응답. 그 밖의 오류 응답은 다시 보내도 같으므로 바로 돌려준다.
const RETRYABLE_STATUSES = new Set([429, 502, 503, 504]);

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * 접속 시간 초과 같은 네트워크 오류와 일시적 응답(429·502·503·504)일 때
 * 지수 대기 후 다시 요청하는 fetch를 만든다. 마지막 시도의 결과나 오류를 그대로 돌려준다.
 */
export function createRetryingFetch(fetchImpl: FetchLike, options: RetryingFetchOptions): FetchLike {
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
  const wait = options.wait ?? sleep;

  return async (input, init) => {
    for (let attempt = 1; ; attempt++) {
      const isLastAttempt = attempt >= maxAttempts;
      try {
        const response = await fetchImpl(input, { ...init, signal: AbortSignal.timeout(options.timeoutMs) });
        if (isLastAttempt || !RETRYABLE_STATUSES.has(response.status)) return response;
      } catch (error) {
        if (isLastAttempt) throw error;
      }
      await wait(baseDelayMs * 2 ** (attempt - 1));
    }
  };
}
