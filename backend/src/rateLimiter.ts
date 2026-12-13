export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

export interface RateLimiterOptions {
  windowMs?: number;
  maxRequests?: number;
  maxTrackedKeys?: number;
}

export class SlidingWindowRateLimiter {
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly maxTrackedKeys: number;
  private readonly hitsByKey = new Map<string, number[]>();

  constructor(options: RateLimiterOptions = {}) {
    this.windowMs =
      typeof options.windowMs === 'number' && options.windowMs > 0
        ? options.windowMs
        : 60_000;
    this.maxRequests =
      typeof options.maxRequests === 'number' && options.maxRequests > 0
        ? options.maxRequests
        : 120;
    this.maxTrackedKeys =
      typeof options.maxTrackedKeys === 'number' && options.maxTrackedKeys > 0
        ? options.maxTrackedKeys
        : 5000;
  }

  check(key: string, nowMs = Date.now()): RateLimitResult {
    const windowStart = nowMs - this.windowMs;
    const recent = (this.hitsByKey.get(key) ?? []).filter(
      (ts) => ts > windowStart
    );

    if (recent.length >= this.maxRequests) {
      this.hitsByKey.set(key, recent);
      const oldestMs = recent[0] ?? nowMs;
      const retryAfterSec = Math.max(
        1,
        Math.ceil((oldestMs + this.windowMs - nowMs) / 1000)
      );
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec,
      };
    }

    recent.push(nowMs);
    if (!this.hitsByKey.has(key) && this.hitsByKey.size >= this.maxTrackedKeys) {
      const firstKey = this.hitsByKey.keys().next().value;
      if (firstKey !== undefined) {
        this.hitsByKey.delete(firstKey);
      }
    }
    this.hitsByKey.set(key, recent);

    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - recent.length),
      retryAfterSec: 0,
    };
  }
}
