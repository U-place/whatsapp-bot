import "dotenv/config";
import http from "node:http";
import pkg from "whatsapp-web.js";
const { Client, LocalAuth } = pkg;
type Message = pkg.Message;
import QRCode from "qrcode";
import qrTerminal from "qrcode-terminal";
import { env } from "./config/env.js";
import { logger } from "./lib/logger.js";
import { handleMessage } from "./handlers/message.handler.js";
import { handleApiRequest } from "./api/router.js";
import { createWebSocketServer } from "./api/websocket.js";
import { botEvents } from "./lib/events.js";

let currentQR: string | null = null;
let botReady = false;
const startTime = Date.now();

const client = new Client({
  authStrategy: new LocalAuth({ dataPath: "./wa-auth" }),
  puppeteer: {
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-gpu"],
  },
});

client.on("qr", async (qr: string) => {
  currentQR = qr;
  logger.info(`QR code received — open http://localhost:${env.BOT_PORT} to scan`);
  qrTerminal.generate(qr, { small: true });
});

client.on("authenticated", () => {
  currentQR = null;
  logger.info("WhatsApp authenticated");
});

client.on("auth_failure", (msg: string) => {
  logger.error({ msg }, "WhatsApp authentication failed");
});

client.on("ready", () => {
  botReady = true;
  currentQR = null;
  logger.info("U-Place WhatsApp Bot is ready!");
  logger.info(`Environment: ${env.NODE_ENV}`);
  botEvents.publish({ type: "bot_status", data: { connected: true, timestamp: new Date().toISOString() } });
});

client.on("message", async (msg: Message) => {
  if (msg.from.endsWith("@g.us") || msg.from === "status@broadcast" || msg.fromMe) {
    return;
  }

  try {
    await handleMessage(client, msg);
  } catch (error) {
    logger.error({ error, from: msg.from }, "Unhandled error in message handler");
    await msg.reply(
      "Disculpa, tuve un error procesando tu mensaje. ¿Podrías intentar de nuevo? Si el problema persiste, escribe *\"asesor\"* para hablar con una persona."
    );
  }
});

client.on("disconnected", (reason: string) => {
  botReady = false;
  logger.warn({ reason }, "WhatsApp disconnected");
  botEvents.publish({ type: "bot_status", data: { connected: false, timestamp: new Date().toISOString() } });
});

// HTTP server — API + QR page
const server = http.createServer(async (req, res) => {
  if (handleApiRequest(req, res, { botReady, startTime })) return;

  if (botReady) {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(`<html><body style="display:flex;align-items:center;justify-content:center;height:100vh;font-family:sans-serif;background:#0a0a0a;color:#22c55e">
      <div style="text-align:center"><h1>U-Place Bot</h1><p>WhatsApp connected and ready!</p></div>
    </body></html>`);
    return;
  }

  if (!currentQR) {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(`<html><body style="display:flex;align-items:center;justify-content:center;height:100vh;font-family:sans-serif;background:#0a0a0a;color:#fff">
      <div style="text-align:center"><h1>U-Place Bot</h1><p>Waiting for QR code... Refresh in a few seconds.</p>
      <script>setTimeout(()=>location.reload(),3000)</script></div>
    </body></html>`);
    return;
  }

  try {
    const qrDataUrl = await QRCode.toDataURL(currentQR, { width: 400, margin: 2 });
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(`<html><body style="display:flex;align-items:center;justify-content:center;height:100vh;font-family:sans-serif;background:#0a0a0a;color:#fff">
      <div style="text-align:center">
        <h1 style="color:#22c55e">U-Place Bot</h1>
        <p>Scan this QR with WhatsApp to connect:</p>
        <img src="${qrDataUrl}" style="border-radius:12px;margin:16px 0"/>
        <p style="color:#888;font-size:14px">WhatsApp > Settings > Linked Devices > Link a Device</p>
        <script>setTimeout(()=>location.reload(),20000)</script>
      </div>
    </body></html>`);
  } catch {
    res.writeHead(500, { "Content-Type": "text/plain" });
    res.end("Error generating QR");
  }
});

createWebSocketServer(server);

server.listen(env.BOT_PORT, () => {
  logger.info(`Starting U-Place WhatsApp Bot...`);
  logger.info(`QR page:  http://localhost:${env.BOT_PORT}`);
  logger.info(`REST API: http://localhost:${env.BOT_PORT}/api`);
  logger.info(`WebSocket: ws://localhost:${env.BOT_PORT}/ws`);
  client.initialize();
});
