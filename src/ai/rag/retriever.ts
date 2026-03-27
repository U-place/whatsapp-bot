import { env } from "../../config/env.js";
import { logger } from "../../lib/logger.js";

interface RetrievedDocument {
  id: string;
  sourceType: string;
  sourceId: string | null;
  content: string;
  metadata: Record<string, unknown> | null;
  similarity: number;
}

/**
 * Search for relevant documents using cosine similarity.
 * Returns empty array if OpenAI embeddings are not configured.
 */
export async function searchSimilar(
  query: string,
  options: {
    limit?: number;
    threshold?: number;
    sourceTypes?: string[];
    tenantId?: string;
  } = {},
): Promise<RetrievedDocument[]> {
  // Skip RAG if OpenAI API key is not configured
  if (!env.OPENAI_API_KEY) {
    logger.debug("RAG disabled — OPENAI_API_KEY not configured");
    return [];
  }

  const { limit = 5, threshold = 0.3, sourceTypes, tenantId = env.TENANT_ID } = options;

  try {
    const { pool } = await import("../../db/client.js");
    const { generateEmbedding } = await import("./embeddings.js");

    const queryEmbedding = await generateEmbedding(query);
    const vectorStr = `[${queryEmbedding.join(",")}]`;

    const result = await pool.query(
      `SELECT * FROM (
        SELECT
          id, source_type, source_id, content, metadata,
          1 - (embedding <=> $1::vector) AS similarity
        FROM bot_embeddings
        WHERE tenant_id = $2
        ${sourceTypes && sourceTypes.length > 0 ? `AND source_type = ANY($3)` : ""}
      ) sub
      WHERE similarity > $${sourceTypes ? 4 : 3}
      ORDER BY similarity DESC
      LIMIT $${sourceTypes ? 5 : 4}`,
      sourceTypes
        ? [vectorStr, tenantId, sourceTypes, threshold, limit]
        : [vectorStr, tenantId, threshold, limit],
    );

    return result.rows.map((row: any) => ({
      id: row.id,
      sourceType: row.source_type,
      sourceId: row.source_id,
      content: row.content,
      metadata: row.metadata,
      similarity: Number(row.similarity),
    }));
  } catch (error: any) {
    if (error?.code === "42P01") return []; // tabla bot_embeddings no existe aún, ignorar silenciosamente
    logger.error({ error }, "RAG retrieval error");
    return [];
  }
}

/**
 * Build context string from retrieved documents for Claude.
 */
export async function getRAGContext(
  query: string,
  options?: { limit?: number; sourceTypes?: string[] },
): Promise<string | undefined> {
  const docs = await searchSimilar(query, options);

  if (docs.length === 0) return undefined;

  const contextParts = docs.map(
    (doc, i) =>
      `[${i + 1}] (${doc.sourceType}, relevancia: ${(doc.similarity * 100).toFixed(0)}%)\n${doc.content}`,
  );

  return contextParts.join("\n\n");
}
