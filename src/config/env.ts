import { z } from "zod";
import dotenv from "dotenv";

dotenv.config({ override: true });

const envSchema = z.object({
  // Database (shared with U-place backend or separate)
  DATABASE_URL: z.string().url(),

  // U-Place Backend API
  UPLACE_API_URL: z.string().url().default("http://localhost:3081/api"),

  // Anthropic Claude
  ANTHROPIC_API_KEY: z.string().min(1),

  // OpenAI (Whisper transcription — optional)
  OPENAI_API_KEY: z.string().optional(),

  // ElevenLabs TTS (optional)
  ELEVENLABS_API_KEY: z.string().optional(),
  ELEVENLABS_VOICE_ID: z.string().optional(),

  // Admin API (REST + WebSocket). Sin esta key la API admin queda
  // deshabilitada; en producción es obligatoria.
  ADMIN_API_KEY: z.string().min(16).optional(),

  // Bot config
  BOT_PORT: z.coerce.number().default(3002),
  BOT_PROVIDER: z.enum(["baileys", "meta"]).default("baileys"),
  BOT_DEFAULT_LANGUAGE: z.string().default("es"),
  BOT_MAX_HISTORY: z.coerce.number().default(20),
  BOT_CONVERSATION_TIMEOUT_HOURS: z.coerce.number().default(24),

  // Tenant
  TENANT_ID: z.string().default("uplace"),

  // Logging
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

if (parsed.data.NODE_ENV === "production" && !parsed.data.ADMIN_API_KEY) {
  console.error(
    "ADMIN_API_KEY is required in production (min 16 chars). " +
      "Without it the admin REST/WebSocket API cannot be secured.",
  );
  process.exit(1);
}

export const env = parsed.data;
