import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createRequire } from "node:module";
import OpenAI from "openai";
import { env } from "../config/env.js";
import { logger } from "./logger.js";

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const ffmpegBin: string = require("ffmpeg-static");

let openaiClient: OpenAI | null = null;

function getOpenAI(): OpenAI | null {
  if (!env.OPENAI_API_KEY) return null;
  if (!openaiClient) openaiClient = new OpenAI({ apiKey: env.OPENAI_API_KEY });
  return openaiClient;
}

/**
 * Convert an MP3 Buffer to OGG/Opus — required format for WhatsApp voice notes.
 */
async function convertToOgg(mp3Buffer: Buffer): Promise<Buffer> {
  const tmp = path.join(os.tmpdir(), `tts_${Date.now()}`);
  const tmpMp3 = `${tmp}.mp3`;
  const tmpOgg = `${tmp}.ogg`;

  fs.writeFileSync(tmpMp3, mp3Buffer);

  try {
    await execFileAsync(ffmpegBin, [
      "-y",
      "-i", tmpMp3,
      "-c:a", "libopus",
      "-b:a", "64k",
      tmpOgg,
    ]);
    const oggBuffer = fs.readFileSync(tmpOgg);
    return oggBuffer;
  } finally {
    try { fs.unlinkSync(tmpMp3); } catch {}
    try { fs.unlinkSync(tmpOgg); } catch {}
  }
}

/**
 * Generate speech using ElevenLabs TTS → OGG/Opus.
 */
async function elevenLabsTTS(text: string): Promise<string | null> {
  if (!env.ELEVENLABS_API_KEY || !env.ELEVENLABS_VOICE_ID) return null;

  try {
    const start = Date.now();
    const response = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${env.ELEVENLABS_VOICE_ID}`,
      {
        method: "POST",
        headers: {
          "xi-api-key": env.ELEVENLABS_API_KEY,
          "Content-Type": "application/json",
          "Accept": "audio/mpeg",
        },
        body: JSON.stringify({
          text: text.slice(0, 5000),
          model_id: "eleven_multilingual_v2",
          voice_settings: { stability: 0.5, similarity_boost: 0.75 },
        }),
      },
    );

    if (!response.ok) {
      const err = await response.text();
      logger.warn({ status: response.status, err }, "ElevenLabs TTS failed");
      return null;
    }

    const mp3Buffer = Buffer.from(await response.arrayBuffer());
    const oggBuffer = await convertToOgg(mp3Buffer);

    logger.info({ latencyMs: Date.now() - start, bytes: oggBuffer.length }, "ElevenLabs TTS generated");
    return oggBuffer.toString("base64");
  } catch (error) {
    logger.error({ error }, "ElevenLabs TTS error");
    return null;
  }
}

/**
 * Generate speech using OpenAI TTS → OGG/Opus (fallback).
 */
async function openaiTTS(text: string): Promise<string | null> {
  const openai = getOpenAI();
  if (!openai) return null;

  try {
    const start = Date.now();
    const response = await openai.audio.speech.create({
      model: "tts-1",
      voice: "echo",
      input: text.slice(0, 4096),
      response_format: "mp3",
    });

    const mp3Buffer = Buffer.from(await response.arrayBuffer());
    const oggBuffer = await convertToOgg(mp3Buffer);

    logger.info({ latencyMs: Date.now() - start, bytes: oggBuffer.length }, "OpenAI TTS generated (fallback)");
    return oggBuffer.toString("base64");
  } catch (error) {
    logger.error({ error }, "OpenAI TTS error");
    return null;
  }
}

/**
 * Convert text to speech. Returns base64-encoded OGG/Opus for WhatsApp voice notes.
 * Uses ElevenLabs if configured, falls back to OpenAI TTS.
 */
export async function textToSpeech(text: string): Promise<string | null> {
  logger.info({ chars: text.length }, "Generating TTS audio");

  const elevenResult = await elevenLabsTTS(text);
  if (elevenResult) return elevenResult;

  logger.warn("ElevenLabs unavailable, falling back to OpenAI TTS");
  return openaiTTS(text);
}
