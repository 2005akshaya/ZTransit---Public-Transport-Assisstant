import { logger } from './logger.js';
import { UpstreamError, UpstreamTimeoutError } from './errors.js';

export interface HttpCallOptions {
  provider: string;
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs: number;
  maxRetries: number;
}

export interface HttpJsonResult<T> {
  status: number;
  data: T;
  elapsedMs: number;
}

/**
 * Simple per-provider circuit breaker protecting core endpoints from stalled upstreams.
 */
export class CircuitBreaker {
  private failures = 0;
  private openUntil = 0;

  constructor(
    private readonly provider: string,
    private readonly threshold = 5,
    private readonly resetMs = 60_000,
  ) {}

  isOpen(): boolean {
    if (this.openUntil === 0) return false;
    if (Date.now() > this.openUntil) {
      this.failures = 0;
      this.openUntil = 0;
      return false;
    }
    return true;
  }

  recordSuccess(): void {
    this.failures = 0;
    this.openUntil = 0;
  }

  recordFailure(): void {
    this.failures += 1;
    if (this.failures >= this.threshold) {
      this.openUntil = Date.now() + this.resetMs;
      logger.warn({ provider: this.provider, resetMs: this.resetMs }, 'Circuit breaker opened');
    }
  }
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Executes an HTTP request with AbortController timeout, controlled exponential
 * backoff retries for transient failures (network/5xx/429), and circuit breaking.
 */
export async function fetchJsonWithRetry<T>(
  opts: HttpCallOptions,
  breaker?: CircuitBreaker,
): Promise<HttpJsonResult<T>> {
  if (breaker?.isOpen()) {
    throw new UpstreamError(`${opts.provider} circuit breaker is open`, 503);
  }

  let lastErr: unknown;
  const attempts = opts.maxRetries + 1;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
    const t0 = performance.now();

    try {
      const resp = await fetch(opts.url, {
        method: opts.method ?? 'GET',
        headers: opts.headers,
        body: opts.body,
        signal: controller.signal,
      });
      clearTimeout(timer);
      const elapsedMs = Math.round((performance.now() - t0) * 100) / 100;

      if (!resp.ok) {
        const text = (await resp.text()).slice(0, 400);
        if (attempt < attempts && isRetryableStatus(resp.status)) {
          const backoff = 150 * 2 ** (attempt - 1) + Math.floor(Math.random() * 100);
          logger.warn(
            { provider: opts.provider, status: resp.status, attempt, backoff },
            'Retrying transient upstream HTTP error',
          );
          await sleep(backoff);
          continue;
        }
        breaker?.recordFailure();
        throw new UpstreamError(`${opts.provider} returned HTTP ${resp.status}`, resp.status, text);
      }

      const data = (await resp.json()) as T;
      breaker?.recordSuccess();
      return { status: resp.status, data, elapsedMs };
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;

      if (err instanceof UpstreamError) {
        throw err;
      }

      const isAbort = err instanceof Error && err.name === 'AbortError';
      if (attempt < attempts) {
        const backoff = 150 * 2 ** (attempt - 1) + Math.floor(Math.random() * 100);
        logger.warn(
          { provider: opts.provider, attempt, isAbort, err: err instanceof Error ? err.message : String(err) },
          'Retrying upstream request after failure',
        );
        await sleep(backoff);
        continue;
      }

      breaker?.recordFailure();
      if (isAbort) {
        throw new UpstreamTimeoutError(opts.provider, opts.timeoutMs);
      }
      throw new UpstreamError(
        `${opts.provider} request failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  throw lastErr instanceof Error ? lastErr : new UpstreamError(`${opts.provider} failed`);
}
