import { PAYMENT_METHODS } from "../../lib/constants.js";
import type { ToolDefinition, ToolExecutor } from "../../types/index.js";

// ─── Tool Definitions ────────────────────────────────────────────────────────

export const getPaymentMethodsDef: ToolDefinition = {
  name: "get_payment_methods",
  description: "Obtener los métodos de pago disponibles con datos de cuenta. Usa cuando el cliente pregunte cómo pagar.",
  input_schema: { type: "object", properties: {} },
};

export const requestHumanHandoffDef: ToolDefinition = {
  name: "request_human_handoff",
  description: "Transferir la conversación a un asesor humano. Usa cuando el cliente pida hablar con un asesor, cuando la consulta sea muy compleja, o cuando necesite atención personalizada.",
  input_schema: {
    type: "object",
    properties: {
      reason: { type: "string", description: "Razón del handoff" },
    },
    required: ["reason"],
  },
};

// ─── Tool Executors ──────────────────────────────────────────────────────────

export const getPaymentMethods: ToolExecutor = async () => {
  return {
    methods: Object.entries(PAYMENT_METHODS).map(([key, value]) => ({
      id: key,
      ...value,
    })),
  };
};

export const requestHumanHandoff: ToolExecutor = async (input) => {
  const { reason } = input as { reason: string };
  return {
    success: true,
    reason,
    message: "Conversación transferida a un asesor humano.",
  };
};
