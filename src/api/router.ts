import type http from "node:http";
import { pool } from "../db/client.js";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { botEvents } from "../lib/events.js";
import * as conversationService from "../services/conversation.service.js";

// ─── Auth ────────────────────────────────────────────────────────────────────

function isAuthorized(req: http.IncomingMessage): boolean {
  // Closed by default: without a configured key the admin API rejects
  // every request instead of opening up (conversations are private data).
  if (!env.ADMIN_API_KEY) return false;
  const auth = req.headers["authorization"] ?? "";
  return auth === `Bearer ${env.ADMIN_API_KEY}`;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function send(res: http.ServerResponse, status: number, body: unknown): void {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  });
  res.end(json);
}

function readBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (chunk) => (data += chunk));
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });
  });
}

// ─── Route Handlers ──────────────────────────────────────────────────────────

/** GET /api/health */
async function getHealth(
  _req: http.IncomingMessage,
  res: http.ServerResponse,
  meta: { botReady: boolean; startTime: number },
): Promise<void> {
  try {
    await pool.query("SELECT 1");
    send(res, 200, {
      status: "ok",
      whatsapp: meta.botReady ? "connected" : "disconnected",
      uptimeSeconds: Math.floor((Date.now() - meta.startTime) / 1000),
      version: "1.0.0",
    });
  } catch {
    send(res, 503, { status: "error", whatsapp: "unknown", database: "unreachable" });
  }
}

/** GET /api/stats */
async function getStats(_req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const { rows } = await pool.query(`
    SELECT
      COUNT(*) FILTER (WHERE status = 'active')   AS active_conversations,
      COUNT(*) FILTER (WHERE status = 'handoff')  AS handoff_conversations,
      COUNT(*) FILTER (WHERE status = 'closed')   AS closed_conversations,
      COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '24 hours') AS new_today
    FROM bot_conversations
    WHERE tenant_id = $1
  `, [env.TENANT_ID]);

  const msgs = await pool.query(`
    SELECT COUNT(*) AS total_messages,
           SUM(tokens_in)  AS total_tokens_in,
           SUM(tokens_out) AS total_tokens_out
    FROM bot_messages
    WHERE tenant_id = $1 AND created_at > NOW() - INTERVAL '24 hours'
  `, [env.TENANT_ID]);

  send(res, 200, {
    conversations: rows[0],
    messages24h: msgs.rows[0],
  });
}

/** GET /api/conversations */
async function listConversations(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const url = new URL(req.url!, `http://localhost`);
  const status = url.searchParams.get("status") ?? undefined;
  const page = Math.max(1, parseInt(url.searchParams.get("page") ?? "1"));
  const limit = Math.min(50, parseInt(url.searchParams.get("limit") ?? "20"));
  const offset = (page - 1) * limit;

  const statusFilter = status ? `AND c.status = $3` : "";
  const params: unknown[] = status
    ? [env.TENANT_ID, limit, status, offset]
    : [env.TENANT_ID, limit, offset];

  // Adjust param positions if no status filter
  const offsetParam = status ? `$4` : `$3`;

  const { rows } = await pool.query(`
    SELECT
      c.id, c.phone, c.status, c.message_count, c.last_message_at, c.created_at,
      h.assigned_to,
      (SELECT content FROM bot_messages
        WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) AS last_message
    FROM bot_conversations c
    LEFT JOIN bot_handoffs h ON h.conversation_id = c.id AND h.status IN ('pending','accepted')
    WHERE c.tenant_id = $1
    ${statusFilter}
    ORDER BY c.last_message_at DESC NULLS LAST
    LIMIT $2 OFFSET ${offsetParam}
  `, params);

  const count = await pool.query(
    `SELECT COUNT(*) FROM bot_conversations WHERE tenant_id = $1 ${status ? "AND status = $2" : ""}`,
    status ? [env.TENANT_ID, status] : [env.TENANT_ID],
  );

  send(res, 200, {
    data: rows,
    total: parseInt(count.rows[0].count),
    page,
    limit,
  });
}

/** GET /api/conversations/:id */
async function getConversation(
  _req: http.IncomingMessage,
  res: http.ServerResponse,
  id: string,
): Promise<void> {
  const conv = await pool.query(
    `SELECT * FROM bot_conversations WHERE id = $1 AND tenant_id = $2`,
    [id, env.TENANT_ID],
  );

  if (!conv.rowCount) return send(res, 404, { error: "Conversation not found" });

  const messages = await pool.query(
    `SELECT id, role, content, tool_calls, tool_results, tokens_in, tokens_out, latency_ms, model, created_at
     FROM bot_messages WHERE conversation_id = $1 ORDER BY created_at ASC`,
    [id],
  );

  const handoff = await pool.query(
    `SELECT * FROM bot_handoffs WHERE conversation_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [id],
  );

  send(res, 200, {
    conversation: conv.rows[0],
    messages: messages.rows,
    handoff: handoff.rows[0] ?? null,
  });
}

/** POST /api/conversations/:id/takeover */
async function takeoverConversation(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  id: string,
): Promise<void> {
  const body = await readBody(req);
  const assignedTo = (body.assignedTo as string) ?? "operator";
  const reason = (body.reason as string) ?? "Operador tomó control manualmente";

  const conv = await pool.query(
    `SELECT * FROM bot_conversations WHERE id = $1 AND tenant_id = $2`,
    [id, env.TENANT_ID],
  );
  if (!conv.rowCount) return send(res, 404, { error: "Conversation not found" });

  // Create handoff record and update status
  await pool.query(
    `INSERT INTO bot_handoffs (conversation_id, tenant_id, reason, assigned_to, status)
     VALUES ($1, $2, $3, $4, 'accepted')
     ON CONFLICT DO NOTHING`,
    [id, env.TENANT_ID, reason, assignedTo],
  );
  await conversationService.setConversationStatus(id, "handoff");

  // Update assignedTo on pending handoffs
  await pool.query(
    `UPDATE bot_handoffs SET assigned_to = $1 WHERE conversation_id = $2 AND status = 'pending'`,
    [assignedTo, id],
  );

  botEvents.publish({
    type: "conversation_updated",
    data: { conversationId: id, status: "handoff", assignedTo },
  });

  logger.info({ id, assignedTo }, "Conversation taken over by operator");
  send(res, 200, { success: true, status: "handoff", assignedTo });
}

/** POST /api/conversations/:id/release */
async function releaseConversation(
  _req: http.IncomingMessage,
  res: http.ServerResponse,
  id: string,
): Promise<void> {
  const conv = await pool.query(
    `SELECT * FROM bot_conversations WHERE id = $1 AND tenant_id = $2`,
    [id, env.TENANT_ID],
  );
  if (!conv.rowCount) return send(res, 404, { error: "Conversation not found" });

  await conversationService.setConversationStatus(id, "active");
  await pool.query(
    `UPDATE bot_handoffs SET status = 'resolved', resolved_at = NOW()
     WHERE conversation_id = $1 AND status IN ('pending', 'accepted')`,
    [id],
  );

  botEvents.publish({
    type: "conversation_updated",
    data: { conversationId: id, status: "active" },
  });

  logger.info({ id }, "Conversation released back to bot");
  send(res, 200, { success: true, status: "active" });
}

/** POST /api/conversations/:id/assign */
async function assignConversation(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  id: string,
): Promise<void> {
  const body = await readBody(req);
  const assignedTo = body.assignedTo as string;
  if (!assignedTo) return send(res, 400, { error: "assignedTo is required" });

  await pool.query(
    `UPDATE bot_handoffs SET assigned_to = $1
     WHERE conversation_id = $2 AND status IN ('pending', 'accepted')`,
    [assignedTo, id],
  );

  botEvents.publish({
    type: "conversation_updated",
    data: { conversationId: id, status: "handoff", assignedTo },
  });

  send(res, 200, { success: true, assignedTo });
}

// ─── Main Router ─────────────────────────────────────────────────────────────

export function handleApiRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  meta: { botReady: boolean; startTime: number },
): boolean {
  const url = req.url ?? "";
  const method = req.method ?? "GET";

  // Only handle /api/* paths
  if (!url.startsWith("/api/")) return false;

  // CORS preflight
  if (method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    });
    res.end();
    return true;
  }

  // Auth check
  if (!isAuthorized(req)) {
    send(res, 401, { error: "Unauthorized" });
    return true;
  }

  const path = url.split("?")[0];
  const parts = path.split("/").filter(Boolean); // ["api", "conversations", ":id", "action"]

  const handle = async () => {
    try {
      // GET /api/health
      if (method === "GET" && path === "/api/health") return getHealth(req, res, meta);
      // GET /api/stats
      if (method === "GET" && path === "/api/stats") return getStats(req, res);
      // GET /api/conversations
      if (method === "GET" && path === "/api/conversations") return listConversations(req, res);

      // /api/conversations/:id/*
      if (parts[1] === "conversations" && parts[2]) {
        const id = parts[2];
        const action = parts[3];

        if (method === "GET" && !action) return getConversation(req, res, id);
        if (method === "POST" && action === "takeover") return takeoverConversation(req, res, id);
        if (method === "POST" && action === "release") return releaseConversation(req, res, id);
        if (method === "POST" && action === "assign") return assignConversation(req, res, id);
      }

      send(res, 404, { error: "Not found" });
    } catch (error) {
      logger.error({ error, path }, "API error");
      send(res, 500, { error: "Internal server error" });
    }
  };

  handle();
  return true;
}
