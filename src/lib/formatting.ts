/**
 * WhatsApp message formatting utilities.
 * WhatsApp supports: *bold*, _italic_, ~strikethrough~, ```monospace```
 */

export function bold(text: string): string {
  return `*${text}*`;
}

export function italic(text: string): string {
  return `_${text}_`;
}

export function monospace(text: string): string {
  return `\`\`\`${text}\`\`\``;
}

/**
 * Format a price in USD with optional VES conversion.
 */
export function formatPrice(usd: number, vesRate?: number): string {
  const usdFormatted = `$${usd.toFixed(2)} USD`;
  if (vesRate && vesRate > 0) {
    const ves = usd * vesRate;
    return `${usdFormatted} (Bs. ${ves.toFixed(2)})`;
  }
  return usdFormatted;
}

/**
 * Format a product for WhatsApp display.
 */
export function formatProductCard(product: {
  name: string;
  category: string;
  salePriceUsd: number;
  currentStock: number;
  baseUnit: string;
}): string {
  const stock = product.currentStock > 0 ? "✅ Disponible" : "❌ Agotado";
  return `📦 *${product.name}*
   Categoría: ${product.category}
   Precio: $${Number(product.salePriceUsd).toFixed(2)} USD
   Stock: ${stock} (${product.currentStock} ${product.baseUnit})`;
}

/**
 * Convert Markdown formatting to WhatsApp formatting.
 * Claude uses **bold** and __italic__ — WhatsApp uses *bold* and _italic_.
 */
export function toWhatsAppFormat(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, "*$1*")   // **bold** → *bold*
    .replace(/__(.+?)__/g, "_$1_");        // __italic__ → _italic_
}

/**
 * Split a long message into chunks for WhatsApp (max 4096 chars).
 */
export function splitMessage(text: string, maxLen = 4000): string[] {
  const formatted = toWhatsAppFormat(text);
  if (formatted.length <= maxLen) return [formatted];

  const chunks: string[] = [];
  let remaining = formatted;

  while (remaining.length > 0) {
    if (remaining.length <= maxLen) {
      chunks.push(remaining);
      break;
    }

    // Try to split at double newline first
    let splitAt = remaining.lastIndexOf("\n\n", maxLen);
    if (splitAt === -1 || splitAt < maxLen * 0.5) {
      // Try single newline
      splitAt = remaining.lastIndexOf("\n", maxLen);
    }
    if (splitAt === -1 || splitAt < maxLen * 0.5) {
      // Try space
      splitAt = remaining.lastIndexOf(" ", maxLen);
    }
    if (splitAt === -1) {
      splitAt = maxLen;
    }

    chunks.push(remaining.slice(0, splitAt).trim());
    remaining = remaining.slice(splitAt).trim();
  }

  return chunks;
}

/**
 * Calculate carpet area in m² from cm dimensions.
 */
export function calcAreaM2(heightCm: number, widthCm: number): number {
  return (heightCm * widthCm) / 10_000;
}

/**
 * Calculate carpet price from dimensions and price per m².
 */
export function calcCarpetPrice(
  heightCm: number,
  widthCm: number,
  pricePerM2Usd: number,
): { areaM2: number; totalUsd: number } {
  const areaM2 = calcAreaM2(heightCm, widthCm);
  const totalUsd = Math.round(areaM2 * pricePerM2Usd * 100) / 100;
  return { areaM2: Math.round(areaM2 * 100) / 100, totalUsd };
}
