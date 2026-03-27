// ─── Conversation Types ─────────────────────────────────────────────────────

export interface ConversationRecord {
  id: string;
  tenantId: string;
  phone: string;
  customerId: string | null;
  status: "active" | "handoff" | "closed";
  language: string;
  contextSummary: string | null;
  messageCount: number;
  lastMessageAt: Date | null;
  createdAt: Date;
}

export interface MessageRecord {
  id: string;
  conversationId: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  toolCalls: unknown | null;
  toolResults: unknown | null;
  tokensIn: number | null;
  tokensOut: number | null;
  latencyMs: number | null;
  createdAt: Date;
}

// ─── Claude Tool Types ──────────────────────────────────────────────────────

export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export interface ToolExecutor {
  (input: Record<string, unknown>): Promise<unknown>;
}

// ─── ERP Types (mirrors from ERP schema) ────────────────────────────────────

export interface Product {
  id: string;
  name: string;
  category: string;
  baseUnit: string;
  currentStock: number;
  minStock: number;
  salePriceUsd: number;
  brandName: string | null;
  imageUrl: string | null;
  description: string | null;
  widthCm: number | null;
  heightCm: number | null;
}

export interface Order {
  id: string;
  orderNumber: string;
  orderType: "alfombra" | "materiales";
  status: string;
  totalUsd: number;
  description: string | null;
  heightCm: number | null;
  widthCm: number | null;
  customerName: string;
  customerPhone: string | null;
  createdAt: Date;
  scheduledDate: string | null;
}

export interface PaymentSummary {
  totalUsd: number;
  paidUsd: number;
  pendingUsd: number;
  isPaid: boolean;
}

export interface Course {
  id: string;
  name: string;
  description: string | null;
  priceUsd: number;
  durationHours: number;
  courseDate: string | null;
  format: string;
  location: string | null;
  maxParticipants: number | null;
  imageUrl: string | null;
  enrollmentCount: number;
}

export interface ExchangeRate {
  id: string;
  rateDate: string;
  vesPerUsd: number;
}
