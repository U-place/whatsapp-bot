import type { ToolDefinition, ToolExecutor } from "../../types/index.js";
import {
  listScreensDef, getScreenAvailabilityDef, calculateAdPriceDef,
  listScreens, getScreenAvailability, calculateAdPrice,
} from "./screens.tools.js";
import {
  createBookingDef, declarePaymentDef, checkBookingStatusDef,
  createBooking, declarePayment, checkBookingStatus,
} from "./bookings.tools.js";
import {
  getPaymentMethodsDef, requestHumanHandoffDef,
  getPaymentMethods, requestHumanHandoff,
} from "./utils.tools.js";

// ─── Tool Definitions (passed to Claude API) ────────────────────────────────

export const toolDefinitions: ToolDefinition[] = [
  // Screens
  listScreensDef,
  getScreenAvailabilityDef,
  calculateAdPriceDef,
  // Bookings
  createBookingDef,
  declarePaymentDef,
  checkBookingStatusDef,
  // Utils
  getPaymentMethodsDef,
  requestHumanHandoffDef,
];

// ─── Tool Executors Map ─────────────────────────────────────────────────────

const executors: Record<string, ToolExecutor> = {
  list_screens: listScreens,
  get_screen_availability: getScreenAvailability,
  calculate_ad_price: calculateAdPrice,
  create_booking: createBooking,
  declare_payment: declarePayment,
  check_booking_status: checkBookingStatus,
  get_payment_methods: getPaymentMethods,
  request_human_handoff: requestHumanHandoff,
};

/**
 * Execute a tool by name with the given input.
 */
export async function executeTool(
  name: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  const executor = executors[name];
  if (!executor) {
    throw new Error(`Unknown tool: ${name}`);
  }
  return executor(input);
}
