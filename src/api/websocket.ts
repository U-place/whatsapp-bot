import { WebSocketServer, WebSocket } from "ws";
import type http from "node:http";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { botEvents, type BotEvent } from "../lib/events.js";

// ─── WebSocket Server ────────────────────────────────────────────────────────

export function createWebSocketServer(server: http.Server): WebSocketServer {
  const wss = new WebSocketServer({ server, path: "/ws" });

  wss.on("connection", (ws, req) => {
    // Auth via query param: ws://host/ws?key=<ADMIN_API_KEY>
    const url = new URL(req.url ?? "", `http://localhost`);
    const key = url.searchParams.get("key") ?? "";

    // Closed by default: no configured key → no WebSocket access.
    if (!env.ADMIN_API_KEY || key !== env.ADMIN_API_KEY) {
      ws.close(4001, "Unauthorized");
      return;
    }

    const ip = req.socket.remoteAddress;
    logger.info({ ip }, "ERP WebSocket client connected");

    // Send initial ping to confirm connection
    safeSend(ws, { type: "connected", data: { message: "Tokio Bot API connected" } });

    // Subscribe to all bot events
    const listener = (event: BotEvent) => safeSend(ws, event);
    botEvents.subscribe(listener);

    ws.on("close", () => {
      botEvents.unsubscribe(listener);
      logger.info({ ip }, "ERP WebSocket client disconnected");
    });

    ws.on("error", (err) => {
      logger.warn({ err, ip }, "WebSocket error");
    });

    // Keepalive ping every 30s
    const pingInterval = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.ping();
      } else {
        clearInterval(pingInterval);
      }
    }, 30_000);

    ws.on("close", () => clearInterval(pingInterval));
  });

  logger.info("WebSocket server listening on /ws");
  return wss;
}

function safeSend(ws: WebSocket, data: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}
