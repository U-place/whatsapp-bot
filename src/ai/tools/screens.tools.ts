import { env } from "../../config/env.js";
import type { ToolDefinition, ToolExecutor } from "../../types/index.js";

const API = env.UPLACE_API_URL;

// ─── Tool Definitions ────────────────────────────────────────────────────────

export const listScreensDef: ToolDefinition = {
  name: "list_screens",
  description: "Listar las pantallas digitales disponibles con sus ubicaciones, precios y horarios. Usa cuando el usuario quiera ver opciones de pantallas.",
  input_schema: { type: "object", properties: {} },
};

export const getScreenAvailabilityDef: ToolDefinition = {
  name: "get_screen_availability",
  description: "Ver los bloques de tiempo disponibles para una pantalla específica. Usa cuando el usuario ya eligió una pantalla y quiere ver horarios.",
  input_schema: {
    type: "object",
    properties: {
      screenId: { type: "number", description: "ID de la pantalla" },
    },
    required: ["screenId"],
  },
};

export const calculateAdPriceDef: ToolDefinition = {
  name: "calculate_ad_price",
  description: "Calcular el precio de un anuncio basado en la pantalla, duración y cantidad de bloques. Usa cuando el usuario pregunte cuánto cuesta.",
  input_schema: {
    type: "object",
    properties: {
      pricePerSecond: { type: "number", description: "Precio por segundo de la pantalla" },
      durationSeconds: { type: "number", description: "Duración del anuncio en segundos (15-120)" },
      blockCount: { type: "number", description: "Cantidad de bloques de tiempo seleccionados" },
    },
    required: ["pricePerSecond", "durationSeconds", "blockCount"],
  },
};

// ─── Tool Executors ──────────────────────────────────────────────────────────

export const listScreens: ToolExecutor = async () => {
  try {
    const res = await fetch(`${API}/advertisements/screen-active`);
    if (!res.ok) return { error: "No se pudieron cargar las pantallas" };

    const screens = await res.json();
    return {
      screens: screens.map((s: any) => ({
        id: s.id,
        name: s.name,
        location: s.direction || s.location,
        pricePerSecond: s.pricePerSecond,
        schedule: `${s.startTime} - ${s.endTime}`,
        interval: s.timeInterval,
        availableBlocks: s.programmings?.reduce(
          (total: number, p: any) => total + (p.timeblocks?.filter((tb: any) => tb.status)?.length || 0),
          0,
        ) || 0,
      })),
    };
  } catch {
    return { error: "Error conectando con el servidor" };
  }
};

export const getScreenAvailability: ToolExecutor = async (input) => {
  const { screenId } = input as { screenId: number };

  try {
    const res = await fetch(`${API}/advertisements/screen-active`);
    if (!res.ok) return { error: "No se pudieron cargar los horarios" };

    const screens = await res.json();
    const screen = screens.find((s: any) => s.id === screenId);

    if (!screen) return { error: "Pantalla no encontrada" };

    const availability = screen.programmings?.map((p: any) => ({
      date: p.date,
      blocks: p.timeblocks
        ?.filter((tb: any) => tb.status)
        ?.map((tb: any) => ({
          id: tb.id,
          startTime: tb.startTime,
          endTime: tb.endTime,
        })) || [],
    })) || [];

    return {
      screen: { id: screen.id, name: screen.name, pricePerSecond: screen.pricePerSecond },
      availability: availability.filter((a: any) => a.blocks.length > 0),
    };
  } catch {
    return { error: "Error conectando con el servidor" };
  }
};

export const calculateAdPrice: ToolExecutor = async (input) => {
  const { pricePerSecond, durationSeconds, blockCount } = input as {
    pricePerSecond: number;
    durationSeconds: number;
    blockCount: number;
  };

  if (durationSeconds < 15 || durationSeconds > 120) {
    return { error: "La duración debe ser entre 15 y 120 segundos" };
  }

  const pricePerBlock = pricePerSecond * durationSeconds;
  const totalPrice = pricePerBlock * blockCount;

  return {
    pricePerBlock,
    totalPrice,
    currency: "USD",
    breakdown: `${blockCount} bloque(s) × ${durationSeconds}s × $${pricePerSecond}/s = $${totalPrice.toFixed(2)}`,
  };
};
