import Anthropic from "@anthropic-ai/sdk";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { buildSystemPrompt } from "./system-prompt.js";
import { toolDefinitions, executeTool } from "./tools/index.js";
import type { MessageRecord } from "../types/index.js";

const anthropic = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });

const MODEL_PRIMARY = "claude-sonnet-4-20250514";
const MODEL_FALLBACK = "claude-haiku-4-5-20251001";
const MAX_TOKENS = 512;
const MAX_TOOL_ROUNDS = 3;

async function withRetryAndFallback(
  fn: (model: string) => Promise<Anthropic.Message>,
): Promise<Anthropic.Message> {
  const models = [MODEL_PRIMARY, MODEL_FALLBACK];

  for (const model of models) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        return await fn(model);
      } catch (error: any) {
        const isOverloaded = error?.status === 529 || error?.status === 429 || (error?.status >= 500 && error?.status < 600);
        if (!isOverloaded) throw error; // auth/bad request — don't retry

        const isLastAttempt = attempt === 3;
        const isLastModel = model === MODEL_FALLBACK;

        if (isLastAttempt && isLastModel) throw error;
        if (isLastAttempt) {
          logger.warn({ model }, "Switching to fallback model");
          break; // try next model
        }

        const delay = Math.pow(2, attempt) * 1000;
        logger.warn({ attempt, delay, status: error?.status, model }, "Claude API sobrecargada, reintentando...");
        await new Promise(r => setTimeout(r, delay));
      }
    }
  }
  throw new Error("All models exhausted");
}

interface ProcessMessageResult {
  response: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  toolCalls: unknown[] | null;
  toolResults: unknown[] | null;
}

export interface MediaInput {
  type: "image";
  mimeType: string;
  base64: string;
}

/**
 * Process a user message through Claude with tool_use and optional vision support.
 */
export async function processMessage(
  userMessage: string,
  history: MessageRecord[],
  context: {
    phone: string;
    customerName?: string;
    exchangeRate?: number;
    ragContext?: string;
    media?: MediaInput;
  },
): Promise<ProcessMessageResult> {
  const startTime = Date.now();
  let totalTokensIn = 0;
  let totalTokensOut = 0;
  const allToolCalls: unknown[] = [];
  const allToolResults: unknown[] = [];

  // Build system prompt with dynamic context
  const systemPrompt = buildSystemPrompt({
    exchangeRate: context.exchangeRate,
    ragContext: context.ragContext,
    customerName: context.customerName,
    phone: context.phone,
  });

  // Build messages array from history
  const messages: Anthropic.MessageParam[] = [];

  for (const msg of history) {
    if (msg.role === "user" || msg.role === "assistant") {
      messages.push({
        role: msg.role,
        content: msg.content,
      });
    }
  }

  // Add new user message — with optional image for vision
  if (context.media?.type === "image") {
    const mediaType = context.media.mimeType.split(";")[0] as Anthropic.Base64ImageSource["media_type"];
    messages.push({
      role: "user",
      content: [
        {
          type: "image",
          source: {
            type: "base64",
            media_type: mediaType,
            data: context.media.base64,
          },
        },
        { type: "text", text: userMessage || "¿Qué ves en esta imagen? Describe el diseño o contexto relevante para una alfombra personalizada." },
      ],
    });
  } else {
    messages.push({ role: "user", content: userMessage });
  }

  // Tool use loop
  let response: Anthropic.Message;
  let rounds = 0;

  while (rounds < MAX_TOOL_ROUNDS) {
    rounds++;

    try {
      response = await withRetryAndFallback((model) => anthropic.messages.create({
        model,
        max_tokens: MAX_TOKENS,
        system: systemPrompt,
        messages,
        tools: toolDefinitions as Anthropic.Tool[],
      }));
    } catch (error) {
      logger.error({ error }, "Claude API error");
      throw new Error("Error al procesar tu mensaje. Intenta de nuevo.");
    }

    totalTokensIn += response.usage.input_tokens;
    totalTokensOut += response.usage.output_tokens;

    // Check if Claude wants to use tools
    if (response.stop_reason === "tool_use") {
      const toolUseBlocks = response.content.filter(
        (block): block is Anthropic.ContentBlockParam & { type: "tool_use" } =>
          block.type === "tool_use",
      );

      // Add assistant message with tool calls
      messages.push({ role: "assistant", content: response.content });

      // Execute each tool and collect results
      const toolResultContents: Anthropic.ToolResultBlockParam[] = [];

      for (const toolBlock of toolUseBlocks) {
        const toolCall = toolBlock as Anthropic.ToolUseBlock;
        allToolCalls.push({ name: toolCall.name, input: toolCall.input });

        try {
          logger.info({ tool: toolCall.name, input: toolCall.input }, "Executing tool");
          const result = await executeTool(toolCall.name, toolCall.input as Record<string, unknown>);
          allToolResults.push({ name: toolCall.name, result });

          toolResultContents.push({
            type: "tool_result",
            tool_use_id: toolCall.id,
            content: JSON.stringify(result),
          });
        } catch (error) {
          logger.error({ error, tool: toolCall.name }, "Tool execution error");
          allToolResults.push({ name: toolCall.name, error: String(error) });

          toolResultContents.push({
            type: "tool_result",
            tool_use_id: toolCall.id,
            content: JSON.stringify({ error: "Error ejecutando esta acción. Intenta de nuevo." }),
            is_error: true,
          });
        }
      }

      // Add tool results
      messages.push({ role: "user", content: toolResultContents });
      continue;
    }

    // No more tool calls — extract final text response
    const textBlocks = response.content.filter(
      (block): block is Anthropic.TextBlock => block.type === "text",
    );

    const finalResponse = textBlocks.map((b) => b.text).join("\n") || "Lo siento, no pude procesar tu mensaje.";

    return {
      response: finalResponse,
      tokensIn: totalTokensIn,
      tokensOut: totalTokensOut,
      latencyMs: Date.now() - startTime,
      toolCalls: allToolCalls.length > 0 ? allToolCalls : null,
      toolResults: allToolResults.length > 0 ? allToolResults : null,
    };
  }

  // Exceeded max tool rounds
  return {
    response: "Disculpa, estoy teniendo dificultades procesando tu solicitud. ¿Podrías reformular tu pregunta?",
    tokensIn: totalTokensIn,
    tokensOut: totalTokensOut,
    latencyMs: Date.now() - startTime,
    toolCalls: allToolCalls.length > 0 ? allToolCalls : null,
    toolResults: allToolResults.length > 0 ? allToolResults : null,
  };
}

