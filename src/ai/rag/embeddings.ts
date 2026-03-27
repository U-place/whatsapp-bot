import OpenAI from "openai";
import { env } from "../../config/env.js";
import { pool } from "../../db/client.js";
import { logger } from "../../lib/logger.js";

const openai = new OpenAI({ apiKey: env.OPENAI_API_KEY });

const EMBEDDING_MODEL = "text-embedding-3-small";
const EMBEDDING_DIMENSION = 1536;

/**
 * Generate an embedding vector for a text string.
 */
export async function generateEmbedding(text: string): Promise<number[]> {
  const response = await openai.embeddings.create({
    model: EMBEDDING_MODEL,
    input: text,
    dimensions: EMBEDDING_DIMENSION,
  });

  return response.data[0].embedding;
}

/**
 * Store an embedding in the database.
 */
export async function storeEmbedding(params: {
  tenantId?: string;
  sourceType: "faq" | "product" | "policy" | "course" | "custom";
  sourceId?: string;
  content: string;
  metadata?: Record<string, unknown>;
}): Promise<string> {
  const { tenantId = env.TENANT_ID, sourceType, sourceId, content, metadata } = params;

  const embedding = await generateEmbedding(content);

  const result = await pool.query(
    `INSERT INTO bot_embeddings (tenant_id, source_type, source_id, content, embedding, metadata)
     VALUES ($1, $2, $3, $4, $5::vector, $6)
     RETURNING id`,
    [
      tenantId,
      sourceType,
      sourceId || null,
      content,
      `[${embedding.join(",")}]`,
      metadata ? JSON.stringify(metadata) : null,
    ],
  );

  return result.rows[0].id;
}

/**
 * Update or insert embedding (upsert by source_type + source_id).
 */
export async function upsertEmbedding(params: {
  tenantId?: string;
  sourceType: "faq" | "product" | "policy" | "course" | "custom";
  sourceId: string;
  content: string;
  metadata?: Record<string, unknown>;
}): Promise<string> {
  const { tenantId = env.TENANT_ID, sourceType, sourceId, content, metadata } = params;

  // Check if exists
  const existing = await pool.query(
    `SELECT id FROM bot_embeddings
     WHERE tenant_id = $1 AND source_type = $2 AND source_id = $3`,
    [tenantId, sourceType, sourceId],
  );

  if (existing.rowCount && existing.rowCount > 0) {
    // Update existing
    const embedding = await generateEmbedding(content);
    await pool.query(
      `UPDATE bot_embeddings
       SET content = $1, embedding = $2::vector, metadata = $3, updated_at = NOW()
       WHERE id = $4`,
      [content, `[${embedding.join(",")}]`, metadata ? JSON.stringify(metadata) : null, existing.rows[0].id],
    );
    return existing.rows[0].id;
  }

  return storeEmbedding(params);
}

/**
 * Delete all embeddings for a source type.
 */
export async function deleteBySourceType(
  sourceType: string,
  tenantId: string = env.TENANT_ID,
): Promise<number> {
  const result = await pool.query(
    `DELETE FROM bot_embeddings WHERE tenant_id = $1 AND source_type = $2`,
    [tenantId, sourceType],
  );
  return result.rowCount || 0;
}
