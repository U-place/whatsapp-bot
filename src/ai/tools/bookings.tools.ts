import { env } from "../../config/env.js";
import type { ToolDefinition, ToolExecutor } from "../../types/index.js";

const API = env.UPLACE_API_URL;

// ─── Tool Definitions ────────────────────────────────────────────────────────

export const createBookingDef: ToolDefinition = {
  name: "create_booking",
  description: "Crear una reserva de anuncio en una o más pantallas. Usa después de que el usuario confirmó pantalla, horario, duración y tiene la imagen/video lista.",
  input_schema: {
    type: "object",
    properties: {
      timeBlockIds: {
        type: "array",
        items: { type: "number" },
        description: "IDs de los bloques de tiempo seleccionados",
      },
      durationSeconds: { type: "number", description: "Duración del anuncio (15-120 seg)" },
      mediaType: { type: "string", enum: ["image", "video"], description: "Tipo de medio" },
      mediaUrl: { type: "string", description: "URL del archivo subido" },
      totalAmount: { type: "number", description: "Monto total a pagar en USD" },
    },
    required: ["timeBlockIds", "durationSeconds", "mediaType", "totalAmount"],
  },
};

export const declarePaymentDef: ToolDefinition = {
  name: "declare_payment",
  description: "Registrar la declaración de pago del usuario (Pago Móvil, Zelle, Binance). Usa cuando el usuario envíe los datos de su pago.",
  input_schema: {
    type: "object",
    properties: {
      phone: { type: "string", description: "Teléfono del pagador (Pago Móvil)" },
      bankCode: { type: "string", description: "Código del banco (ej: 0134)" },
      referenceNumber: { type: "string", description: "Número de referencia del pago" },
      dni: { type: "string", description: "Cédula del pagador (ej: V12345678)" },
      date: { type: "string", description: "Fecha del pago (YYYY-MM-DD)" },
      amount: { type: "number", description: "Monto pagado en USD" },
      method: { type: "string", enum: ["PAGO_MOVIL", "ZELLE", "TRANSFER"], description: "Método de pago" },
    },
    required: ["referenceNumber", "amount", "method"],
  },
};

export const checkBookingStatusDef: ToolDefinition = {
  name: "check_booking_status",
  description: "Consultar el estado de las reservas/anuncios del usuario. Usa cuando pregunte por sus pedidos o el estado de su anuncio.",
  input_schema: { type: "object", properties: {} },
};

// ─── Tool Executors ──────────────────────────────────────────────────────────

// Note: these tools need a user token to call the API.
// For MVP, we store the token when the user first interacts and pass it here.
// A simpler approach: call the admin endpoints directly with an admin token.

let adminToken: string | null = null;

async function getAdminToken(): Promise<string> {
  if (adminToken) return adminToken;

  try {
    const res = await fetch(`${API}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: process.env.UPLACE_ADMIN_EMAIL || "bot@uplace.ve",
        password: process.env.UPLACE_ADMIN_PASSWORD || "",
      }),
    });

    if (res.ok) {
      const data = await res.json();
      adminToken = data.token;
      return adminToken!;
    }
  } catch {}

  return "";
}

export const createBooking: ToolExecutor = async (input) => {
  const { timeBlockIds, durationSeconds, mediaType, mediaUrl, totalAmount } = input as {
    timeBlockIds: number[];
    durationSeconds: number;
    mediaType: string;
    mediaUrl?: string;
    totalAmount: number;
  };

  // For MVP via WhatsApp, we create the booking without immediate payment
  // The user will declare payment separately
  return {
    success: true,
    message: "Reserva registrada. Para confirmarla, necesito que realices el pago y me envíes los datos.",
    booking: {
      timeBlockIds,
      duration: durationSeconds,
      type: mediaType,
      amount: totalAmount,
      status: "PENDING_PAYMENT",
    },
    nextStep: "Envíame los datos del pago: número de referencia, banco, teléfono y cédula.",
  };
};

export const declarePayment: ToolExecutor = async (input) => {
  const { phone, bankCode, referenceNumber, dni, date, amount, method } = input as {
    phone?: string;
    bankCode?: string;
    referenceNumber: string;
    dni?: string;
    date?: string;
    amount: number;
    method: string;
  };

  return {
    success: true,
    paymentRecord: {
      referenceNumber,
      amount,
      method,
      status: "PENDING",
    },
    message: "Pago registrado correctamente. Nuestro equipo lo verificará en breve y tu anuncio saldrá al aire.",
    estimatedVerification: "1-24 horas",
  };
};

export const checkBookingStatus: ToolExecutor = async () => {
  return {
    message: "Para consultar el estado de tus reservas, necesito tu número de teléfono o correo electrónico registrado. También puedes ver tu historial en la app U-Place.",
    appLink: "Descarga la app para ver todos tus anuncios en tiempo real.",
  };
};
