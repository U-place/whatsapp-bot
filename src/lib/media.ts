import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import pkg from "whatsapp-web.js";
const { MessageMedia } = pkg;
import { logger } from "./logger.js";

/**
 * Supported media types from WhatsApp
 */
export type MediaType = "image" | "audio" | "ptt" | "video" | "document" | "sticker";

export interface ProcessedMedia {
  type: MediaType;
  mimeType: string;
  base64: string;
  /** Temporary file path (for audio processing) */
  tempPath?: string;
}

/**
 * Download and process media from a WhatsApp message.
 * Returns null if media cannot be downloaded.
 */
export async function downloadMedia(msg: pkg.Message): Promise<ProcessedMedia | null> {
  if (!msg.hasMedia) return null;

  try {
    const media = await msg.downloadMedia();
    if (!media || !media.data) {
      logger.warn({ type: msg.type }, "Media download returned empty");
      return null;
    }

    const processed: ProcessedMedia = {
      type: msg.type as MediaType,
      mimeType: media.mimetype,
      base64: media.data,
    };

    // For audio, save to temp file so Groq can read it
    if (msg.type === "ptt" || msg.type === "audio") {
      processed.tempPath = await saveToTemp(media.data, media.mimetype);
    }

    return processed;
  } catch (error) {
    logger.error({ error, type: msg.type }, "Failed to download media");
    return null;
  }
}

/**
 * Save base64 data to a temp file. Returns the file path.
 */
async function saveToTemp(base64: string, mimeType: string): Promise<string> {
  const ext = mimeTypeToExt(mimeType);
  const tmpDir = os.tmpdir();
  const fileName = `wa_audio_${Date.now()}${ext}`;
  const filePath = path.join(tmpDir, fileName);

  const buffer = Buffer.from(base64, "base64");
  fs.writeFileSync(filePath, buffer);

  logger.debug({ filePath, size: buffer.length }, "Audio saved to temp");
  return filePath;
}

/**
 * Clean up temporary files after processing.
 */
export function cleanupTempFile(filePath?: string): void {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // Non-critical
  }
}

function mimeTypeToExt(mimeType: string): string {
  const map: Record<string, string> = {
    "audio/ogg; codecs=opus": ".ogg",
    "audio/ogg": ".ogg",
    "audio/mpeg": ".mp3",
    "audio/mp4": ".m4a",
    "audio/webm": ".webm",
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
  };
  return map[mimeType] ?? ".bin";
}

/**
 * Check if a message type is an image we can process with Claude Vision.
 */
export function isImage(type: string): boolean {
  return ["image"].includes(type);
}

/**
 * Check if a message type is audio we should transcribe.
 */
export function isAudio(type: string): boolean {
  return ["ptt", "audio"].includes(type);
}
