/**
 * Message queue system:
 * - Per-user sequential queue: messages from the same user are processed one at a time.
 * - Global concurrency semaphore: caps simultaneous Claude API calls across all users.
 */

import { logger } from "./logger.js";

// ─── Global Semaphore ────────────────────────────────────────────────────────

const MAX_CONCURRENT = 5; // max simultaneous AI processing tasks
let activeCount = 0;
const semaphoreQueue: Array<() => void> = [];

function acquireSemaphore(): Promise<void> {
  return new Promise((resolve) => {
    if (activeCount < MAX_CONCURRENT) {
      activeCount++;
      resolve();
    } else {
      semaphoreQueue.push(() => {
        activeCount++;
        resolve();
      });
    }
  });
}

function releaseSemaphore(): void {
  activeCount--;
  const next = semaphoreQueue.shift();
  if (next) next();
}

// ─── Per-user Sequential Queue ───────────────────────────────────────────────

// Stores the tail of each user's promise chain so new messages are appended.
const userQueues = new Map<string, Promise<void>>();

/**
 * Enqueue a task for a specific user. Tasks from the same user run sequentially.
 * The global semaphore ensures at most MAX_CONCURRENT tasks run at once.
 *
 * @param userId  Phone number or unique user identifier
 * @param task    Async function to execute
 */
export function enqueueForUser(userId: string, task: () => Promise<void>): void {
  const current = userQueues.get(userId) ?? Promise.resolve();

  const next = current.then(async () => {
    await acquireSemaphore();
    const start = Date.now();
    try {
      await task();
    } catch (err) {
      logger.error({ err, userId }, "Queued task failed");
    } finally {
      releaseSemaphore();
      logger.debug({ userId, latencyMs: Date.now() - start, active: activeCount }, "Task complete");
    }
  });

  userQueues.set(userId, next);

  // Cleanup: remove the entry once the chain settles so the Map doesn't grow unbounded
  next.finally(() => {
    if (userQueues.get(userId) === next) {
      userQueues.delete(userId);
    }
  });
}

/** How many tasks are currently running (for health checks / metrics). */
export function getQueueStats(): { active: number; maxConcurrent: number; usersQueued: number } {
  return { active: activeCount, maxConcurrent: MAX_CONCURRENT, usersQueued: userQueues.size };
}
