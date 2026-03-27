import {
  pgTable, uuid, varchar, text, integer, boolean,
  timestamp, pgEnum, index, jsonb,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// ─── BOT ENUMS ───────────────────────────────────────────────────────────────

export const botConversationStatusEnum = pgEnum("bot_conversation_status", [
  "active", "handoff", "closed",
]);

export const botMessageRoleEnum = pgEnum("bot_message_role", [
  "user", "assistant", "system", "tool",
]);

export const botEmbeddingSourceEnum = pgEnum("bot_embedding_source", [
  "faq", "product", "policy", "course", "custom",
]);

export const botHandoffStatusEnum = pgEnum("bot_handoff_status", [
  "pending", "accepted", "resolved",
]);

// ─── BOT CONVERSATIONS ──────────────────────────────────────────────────────

export const botConversations = pgTable("bot_conversations", {
  id:              uuid("id").primaryKey().defaultRandom(),
  tenantId:        varchar("tenant_id", { length: 50 }).notNull().default("default"),
  phone:           varchar("phone", { length: 30 }).notNull(),
  customerId:      uuid("customer_id"),
  status:          botConversationStatusEnum("status").notNull().default("active"),
  language:        varchar("language", { length: 5 }).notNull().default("es"),
  contextSummary:  text("context_summary"),
  messageCount:    integer("message_count").notNull().default(0),
  lastMessageAt:   timestamp("last_message_at", { withTimezone: true }),
  createdAt:       timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt:       timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  tenantPhoneIdx:   index("bot_conv_tenant_phone_idx").on(t.tenantId, t.phone),
  statusIdx:        index("bot_conv_status_idx").on(t.status),
  lastMessageIdx:   index("bot_conv_last_msg_idx").on(t.lastMessageAt),
}));

// ─── BOT MESSAGES ────────────────────────────────────────────────────────────

export const botMessages = pgTable("bot_messages", {
  id:              uuid("id").primaryKey().defaultRandom(),
  conversationId:  uuid("conversation_id").notNull().references(() => botConversations.id, { onDelete: "cascade" }),
  tenantId:        varchar("tenant_id", { length: 50 }).notNull().default("default"),
  role:            botMessageRoleEnum("role").notNull(),
  content:         text("content").notNull(),
  toolCalls:       jsonb("tool_calls"),
  toolResults:     jsonb("tool_results"),
  tokensIn:        integer("tokens_in"),
  tokensOut:       integer("tokens_out"),
  latencyMs:       integer("latency_ms"),
  model:           varchar("model", { length: 60 }),
  createdAt:       timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  convCreatedIdx: index("bot_msg_conv_created_idx").on(t.conversationId, t.createdAt),
}));

// ─── BOT EMBEDDINGS ─────────────────────────────────────────────────────────
// Note: The vector column is created via raw SQL migration since Drizzle
// doesn't natively support pgvector types. This table definition includes
// all non-vector columns; the embedding column is added in the migration.

export const botEmbeddings = pgTable("bot_embeddings", {
  id:          uuid("id").primaryKey().defaultRandom(),
  tenantId:    varchar("tenant_id", { length: 50 }).notNull().default("default"),
  sourceType:  botEmbeddingSourceEnum("source_type").notNull(),
  sourceId:    varchar("source_id", { length: 200 }),
  content:     text("content").notNull(),
  metadata:    jsonb("metadata"),
  createdAt:   timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt:   timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ─── BOT HANDOFFS ────────────────────────────────────────────────────────────

export const botHandoffs = pgTable("bot_handoffs", {
  id:              uuid("id").primaryKey().defaultRandom(),
  conversationId:  uuid("conversation_id").notNull().references(() => botConversations.id, { onDelete: "cascade" }),
  tenantId:        varchar("tenant_id", { length: 50 }).notNull().default("default"),
  reason:          text("reason").notNull(),
  assignedTo:      uuid("assigned_to"),
  status:          botHandoffStatusEnum("status").notNull().default("pending"),
  createdAt:       timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  resolvedAt:      timestamp("resolved_at", { withTimezone: true }),
});

// ─── BOT CONFIG (Multi-tenant future) ────────────────────────────────────────

export const botConfig = pgTable("bot_config", {
  id:              uuid("id").primaryKey().defaultRandom(),
  tenantId:        varchar("tenant_id", { length: 50 }).notNull().unique(),
  businessName:    varchar("business_name", { length: 200 }).notNull(),
  whatsappNumber:  varchar("whatsapp_number", { length: 30 }).notNull(),
  metaPhoneId:     varchar("meta_phone_id", { length: 50 }).notNull(),
  metaToken:       text("meta_token").notNull(),
  aiApiKey:        text("ai_api_key").notNull(),
  systemPrompt:    text("system_prompt"),
  welcomeMessage:  text("welcome_message"),
  businessHours:   jsonb("business_hours"),
  isActive:        boolean("is_active").notNull().default(true),
  createdAt:       timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt:       timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
