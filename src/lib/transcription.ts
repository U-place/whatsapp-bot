import fs from "node:fs";
import OpenAI from "openai";
import { env } from "../config/env.js";
import { logger } from "./logger.js";

let openaiClient: OpenAI | null = null;

function getOpenAI(): OpenAI | null {
  if (!env.OPENAI_API_KEY) return null;
  if (!openaiClient) {
    openaiClient = new OpenAI({ apiKey: env.OPENAI_API_KEY });
  }
  return openaiClient;
}

/**
 * Transcribe an audio file using OpenAI Whisper.
 * Returns the transcribed text, or null if transcription is unavailable.
 */
export async function transcribeAudio(filePath: string): Promise<string | null> {
  const openai = getOpenAI();

  if (!openai) {
    logger.warn("OPENAI_API_KEY not set — audio transcription disabled");
    return null;
  }

  try {
    logger.info({ filePath }, "Transcribing audio with OpenAI Whisper");
    const start = Date.now();

    const transcription = await openai.audio.transcriptions.create({
      file: fs.createReadStream(filePath),
      model: "whisper-1",
      language: "es",
      response_format: "json",
    });

    const text = transcription.text?.trim();
    logger.info({ latencyMs: Date.now() - start, chars: text?.length }, "Audio transcribed");

    return text || null;
  } catch (error) {
    logger.error({ error }, "OpenAI Whisper transcription failed");
    return null;
  }
}
