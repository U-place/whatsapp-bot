/**
 * Simple in-memory rate limiter per user (phone number).
 * Limits messages per minute to stay within COEX 5 msg/s and prevent abuse.
 */

interface RateLimitEntry {
  count: number;
  windowStart: number;
}

const limits = new Map<string, RateLimitEntry>();
const WINDOW_MS = 60_000; // 1 minute
const MAX_PER_WINDOW = 10; // 10 messages per minute per user

/**
 * Check if a user is rate limited.
 * Returns true if the message should be allowed, false if rate limited.
 */
export function checkRateLimit(phone: string): boolean {
  const now = Date.now();
  const entry = limits.get(phone);

  if (!entry || now - entry.windowStart > WINDOW_MS) {
    limits.set(phone, { count: 1, windowStart: now });
    return true;
  }

  if (entry.count >= MAX_PER_WINDOW) {
    return false;
  }

  entry.count++;
  return true;
}

/**
 * Cleanup old entries periodically.
 */
export function cleanupRateLimits(): void {
  const now = Date.now();
  for (const [phone, entry] of limits) {
    if (now - entry.windowStart > WINDOW_MS * 2) {
      limits.delete(phone);
    }
  }
}

// Cleanup every 5 minutes
setInterval(cleanupRateLimits, 5 * 60_000);
