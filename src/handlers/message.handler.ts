import pkg from "whatsapp-web.js";
type Client = InstanceType<typeof pkg.Client>;
type Message = pkg.Message;
import { processMessage, type MediaInput } from "../ai/claude.js";
import { logger } from "../lib/logger.js";
import { MESSAGES } from "../lib/constants.js";
import { splitMessage } from "../lib/formatting.js";
import { checkRateLimit } from "../lib/rate-limiter.js";
import { downloadMedia, isImage, isAudio, cleanupTempFile } from "../lib/media.js";
import { transcribeAudio } from "../lib/transcription.js";
import { textToSpeech } from "../lib/tts.js";
import * as conversationService from "../services/conversation.service.js";
import { enqueueForUser } from "../lib/queue.js";
import { botEvents } from "../lib/events.js";

function extractPhone(jid: string): string {
  return jid.replace("@c.us", "").replace("@s.whatsapp.net", "");
}

async function handleKeyword(
  msg: Message,
  phone: string,
  conversationId: string | null,
): Promise<boolean> {
  const body = msg.body.toLowerCase().trim();

  // Human handoff
  if (["asesor", "salir", "agente", "humano"].includes(body)) {
    if (conversationId) {
      await conversationService.createHandoff(conversationId, "Cliente solicitó asesor humano");
      await conversationService.addMessage(conversationId, "user", msg.body);
      await conversationService.addMessage(conversationId, "assistant", MESSAGES.handoff);
    }
    await msg.reply(MESSAGES.handoff);
    return true;
  }

  // Menu
  if (["menu", "menú", "inicio", "hola"].includes(body)) {
    await msg.reply(MESSAGES.welcome);
    if (conversationId) {
      await conversationService.addMessage(conversationId, "user", msg.body);
      await conversationService.addMessage(conversationId, "assistant", MESSAGES.welcome);
    }
    return true;
  }

  return false;
}

export async function handleMessage(client: Client, msg: Message): Promise<void> {
  const phone = extractPhone(msg.from);
  const userMessage = msg.body;

  if ((!userMessage || userMessage.trim().length === 0) && !msg.hasMedia) return;

  if (!checkRateLimit(phone)) {
    await msg.reply("⏳ Estás enviando mensajes muy rápido. Espera un momento, por favor.");
    return;
  }

  enqueueForUser(phone, () => processUserMessage(client, msg, phone, userMessage));
}

async function processUserMessage(client: Client, msg: Message, phone: string, userMessage: string): Promise<void> {
  const conversation = await conversationService.getOrCreateConversation(phone);
  const contact = await msg.getContact();
  const pushName = contact?.pushname || undefined;

  // New conversation — send welcome
  if (conversation.messageCount === 0) {
    logger.info({ phone, name: pushName }, "New U-Place conversation");
    await msg.reply(MESSAGES.welcome);
    await conversationService.addMessage(conversation.id, "assistant", MESSAGES.welcome);
    botEvents.publish({
      type: "new_conversation",
      data: { conversationId: conversation.id, phone, customerName: pushName },
    });
    return;
  }

  // Handoff mode
  if (conversation.status === "handoff") {
    if (["menu", "menú", "inicio"].includes(userMessage.toLowerCase().trim())) {
      await conversationService.setConversationStatus(conversation.id, "active");
      await msg.reply(MESSAGES.welcome);
    }
    return;
  }

  // Keywords
  const keywordHandled = await handleKeyword(msg, phone, conversation.id);
  if (keywordHandled) return;

  // Media processing
  let textToProcess = userMessage;
  let mediaInput: MediaInput | undefined;
  let replyWithAudio = false;

  if (msg.hasMedia) {
    const media = await downloadMedia(msg);

    if (media && isImage(media.type)) {
      mediaInput = { type: "image", mimeType: media.mimeType, base64: media.base64 };
      if (!textToProcess) textToProcess = "Quiero publicar esta imagen como anuncio en una pantalla digital";
      logger.info({ phone }, "Image received — potential ad upload");

    } else if (media && isAudio(media.type)) {
      await msg.reply("🎧 Escuchando tu nota de voz...");
      const transcript = await transcribeAudio(media.tempPath!);
      cleanupTempFile(media.tempPath);

      if (transcript) {
        textToProcess = transcript;
        replyWithAudio = true;
      } else {
        await msg.reply("No pude entender el audio 😕 ¿Puedes escribirlo?");
        return;
      }
    }
  }

  if (!textToProcess || textToProcess.trim().length === 0) return;

  // AI Processing
  await conversationService.addMessage(conversation.id, "user", textToProcess);
  botEvents.publish({
    type: "new_message",
    data: { conversationId: conversation.id, phone, role: "user", content: textToProcess, timestamp: new Date().toISOString() },
  });

  const history = await conversationService.getHistory(conversation.id);

  const result = await processMessage(textToProcess, history, {
    phone,
    customerName: pushName,
    media: mediaInput,
  });

  await conversationService.addMessage(conversation.id, "assistant", result.response, {
    toolCalls: result.toolCalls,
    toolResults: result.toolResults,
    tokensIn: result.tokensIn,
    tokensOut: result.tokensOut,
    latencyMs: result.latencyMs,
    model: "claude-sonnet-4-20250514",
  });

  botEvents.publish({
    type: "new_message",
    data: { conversationId: conversation.id, phone, role: "assistant", content: result.response, timestamp: new Date().toISOString() },
  });

  // Check handoff via tool
  if (result.toolCalls) {
    const handoffCall = (result.toolCalls as any[]).find((tc: any) => tc.name === "request_human_handoff");
    if (handoffCall) {
      const reason = (handoffCall as any).input?.reason || "Solicitado por el bot";
      await conversationService.createHandoff(conversation.id, reason);
      botEvents.publish({
        type: "handoff_requested",
        data: { conversationId: conversation.id, phone, reason },
      });
    }
  }

  // Reply
  const useAudio = replyWithAudio && !result.toolCalls;

  if (useAudio) {
    const audioBase64 = await textToSpeech(result.response);
    if (audioBase64) {
      const { MessageMedia } = pkg;
      const audioMedia = new MessageMedia("audio/ogg; codecs=opus", audioBase64, "respuesta.ogg");
      await client.sendMessage(msg.from, audioMedia, { sendAudioAsVoice: true } as any);
    } else {
      const chunks = splitMessage(result.response);
      for (const chunk of chunks) await msg.reply(chunk);
    }
  } else {
    const chunks = splitMessage(result.response);
    for (const chunk of chunks) await msg.reply(chunk);
  }

  logger.info({
    phone,
    tokensIn: result.tokensIn,
    tokensOut: result.tokensOut,
    latencyMs: result.latencyMs,
    tools: result.toolCalls ? (result.toolCalls as any[]).length : 0,
  }, "Message processed");
}
