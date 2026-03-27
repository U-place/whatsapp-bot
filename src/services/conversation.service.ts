import { pool } from "../db/client.js";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import type { ConversationRecord, MessageRecord } from "../types/index.js";

const tenantId = env.TENANT_ID;

/**
 * Get or create an active conversation for a phone number.
 */
export async function getOrCreateConversation(phone: string): Promise<ConversationRecord> {
  // Find existing active or handoff conversation (handoff = human took over, not a new chat)
  const existing = await pool.query(
    `SELECT * FROM bot_conversations
     WHERE tenant_id = $1 AND phone = $2 AND status IN ('active', 'handoff')
     ORDER BY created_at DESC LIMIT 1`,
    [tenantId, phone],
  );

  if (existing.rowCount && existing.rowCount > 0) {
    const conv = existing.rows[0];

    // Check if conversation timed out
    const timeoutMs = env.BOT_CONVERSATION_TIMEOUT_HOURS * 60 * 60 * 1000;
    const lastMsg = conv.last_message_at ? new Date(conv.last_message_at).getTime() : 0;

    if (lastMsg > 0 && Date.now() - lastMsg > timeoutMs) {
      // Close timed out conversation
      await pool.query(
        `UPDATE bot_conversations SET status = 'closed', updated_at = NOW()
         WHERE id = $1`,
        [conv.id],
      );
      logger.info({ phone, conversationId: conv.id }, "Closed timed-out conversation");
    } else {
      return mapConversation(conv);
    }
  }

  // Create new conversation
  const result = await pool.query(
    `INSERT INTO bot_conversations (tenant_id, phone, status, language, last_message_at)
     VALUES ($1, $2, 'active', $3, NOW())
     RETURNING *`,
    [tenantId, phone, env.BOT_DEFAULT_LANGUAGE],
  );

  logger.info({ phone, conversationId: result.rows[0].id }, "Created new conversation");
  return mapConversation(result.rows[0]);
}

/**
 * Get conversation history (recent messages).
 */
export async function getHistory(
  conversationId: string,
  limit: number = env.BOT_MAX_HISTORY,
): Promise<MessageRecord[]> {
  const result = await pool.query(
    `SELECT * FROM bot_messages
     WHERE conversation_id = $1
     ORDER BY created_at ASC
     LIMIT $2`,
    [conversationId, limit],
  );

  // If we have more messages, get the most recent ones
  if (result.rowCount && result.rowCount >= limit) {
    const recent = await pool.query(
      `SELECT * FROM (
        SELECT * FROM bot_messages
        WHERE conversation_id = $1
        ORDER BY created_at DESC
        LIMIT $2
      ) sub ORDER BY created_at ASC`,
      [conversationId, limit],
    );
    return recent.rows.map(mapMessage);
  }

  return result.rows.map(mapMessage);
}

/**
 * Add a message to the conversation.
 */
export async function addMessage(
  conversationId: string,
  role: "user" | "assistant" | "system" | "tool",
  content: string,
  metadata?: {
    toolCalls?: unknown;
    toolResults?: unknown;
    tokensIn?: number;
    tokensOut?: number;
    latencyMs?: number;
    model?: string;
  },
): Promise<void> {
  await pool.query(
    `INSERT INTO bot_messages
     (conversation_id, tenant_id, role, content, tool_calls, tool_results,
      tokens_in, tokens_out, latency_ms, model)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      conversationId,
      tenantId,
      role,
      content,
      metadata?.toolCalls ? JSON.stringify(metadata.toolCalls) : null,
      metadata?.toolResults ? JSON.stringify(metadata.toolResults) : null,
      metadata?.tokensIn || null,
      metadata?.tokensOut || null,
      metadata?.latencyMs || null,
      metadata?.model || null,
    ],
  );

  // Update conversation counters
  await pool.query(
    `UPDATE bot_conversations
     SET message_count = message_count + 1, last_message_at = NOW(), updated_at = NOW()
     WHERE id = $1`,
    [conversationId],
  );
}

/**
 * Set conversation status (e.g., for handoff).
 */
export async function setConversationStatus(
  conversationId: string,
  status: "active" | "handoff" | "closed",
): Promise<void> {
  await pool.query(
    `UPDATE bot_conversations SET status = $1, updated_at = NOW() WHERE id = $2`,
    [status, conversationId],
  );
}

/**
 * Link conversation to a customer.
 */
export async function linkCustomer(
  conversationId: string,
  customerId: string,
): Promise<void> {
  await pool.query(
    `UPDATE bot_conversations SET customer_id = $1, updated_at = NOW() WHERE id = $2`,
    [customerId, conversationId],
  );
}

/**
 * Create a handoff record.
 */
export async function createHandoff(
  conversationId: string,
  reason: string,
): Promise<void> {
  await pool.query(
    `INSERT INTO bot_handoffs (conversation_id, tenant_id, reason)
     VALUES ($1, $2, $3)`,
    [conversationId, tenantId, reason],
  );
  await setConversationStatus(conversationId, "handoff");
}

/**
 * Close inactive conversations (cron/cleanup).
 */
export async function closeInactiveConversations(): Promise<number> {
  const timeoutHours = env.BOT_CONVERSATION_TIMEOUT_HOURS;
  const result = await pool.query(
    `UPDATE bot_conversations
     SET status = 'closed', updated_at = NOW()
     WHERE status = 'active'
       AND last_message_at < NOW() - INTERVAL '${timeoutHours} hours'
     RETURNING id`,
  );

  if (result.rowCount && result.rowCount > 0) {
    logger.info({ count: result.rowCount }, "Closed inactive conversations");
  }

  return result.rowCount || 0;
}

// ─── Mappers ────────────────────────────────────────────────────────────────

function mapConversation(row: any): ConversationRecord {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    phone: row.phone,
    customerId: row.customer_id,
    status: row.status,
    language: row.language,
    contextSummary: row.context_summary,
    messageCount: row.message_count,
    lastMessageAt: row.last_message_at ? new Date(row.last_message_at) : null,
    createdAt: new Date(row.created_at),
  };
}

function mapMessage(row: any): MessageRecord {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    toolCalls: row.tool_calls,
    toolResults: row.tool_results,
    tokensIn: row.tokens_in,
    tokensOut: row.tokens_out,
    latencyMs: row.latency_ms,
    createdAt: new Date(row.created_at),
  };
}
