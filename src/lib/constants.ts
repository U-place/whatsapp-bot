// ─── U-Place Business Constants ─────────────────────────────────────────────

export const BUSINESS = {
  name: "U-Place",
  tagline: "Publicidad digital accesible para todos",
  website: "https://uplace.ve",
  supportPhone: "+584121234567",
  minAdDuration: 15,   // seconds
  maxAdDuration: 120,  // seconds
};

export const PAYMENT_METHODS: Record<string, { name: string; details: string }> = {
  pago_movil: {
    name: "Pago Móvil",
    details: "📱 Teléfono: 0412-XXX-XXXX\n🏦 Banco: Banesco (0134)\n🪪 Cédula: V-XXXXXXXX",
  },
  zelle: {
    name: "Zelle",
    details: "📧 Email: pagos@uplace.ve",
  },
  binance: {
    name: "Binance Pay",
    details: "🔗 ID Binance: XXXXXXXX",
  },
};

export const MESSAGES = {
  welcome: `👋 *¡Bienvenido a U-Place!*

Soy tu asistente virtual para publicidad en pantallas digitales.

¿Qué puedo hacer por ti?

1️⃣ *Ver pantallas disponibles* — Explora ubicaciones y precios
2️⃣ *Publicar mi anuncio* — Sube tu imagen o video
3️⃣ *Consultar mis pedidos* — Estado de tus publicaciones
4️⃣ *Métodos de pago* — Pago Móvil, Zelle, Binance
5️⃣ *Hablar con un asesor* — Atención personalizada

Escríbeme lo que necesites o selecciona una opción 👆`,

  handoff: `🤝 Te estoy conectando con un asesor de U-Place.

Un momento por favor, alguien te atenderá pronto.

💡 Si quieres volver al bot, escribe *"menu"*.`,
};
