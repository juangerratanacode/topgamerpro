// Tipos centrales del proyecto. Cuando conectemos Supabase, estas
// interfaces van a coincidir con las tablas reales.

export type Currency = "USD" | "VES" | "PAYPAL";

export type PaymentMethodId = "pago_movil_manual" | "paypal" | "binance";

export type PackageIcon = "diamond" | "coin" | "cp" | "uc" | "robux" | "pass" | "card" | "generic";

// Categorías de navegación (Supercell, Fútbol, Gift Cards, etc.) — usadas
// para los filtros del catálogo.
export type GameGenre =
  | "battle-royale"
  | "moba"
  | "supercell"
  | "futbol"
  | "gift-cards"
  | "otros";

export const GENRE_LABELS: Record<GameGenre, string> = {
  "battle-royale": "Battle Royale / Shooters",
  moba: "MOBA",
  supercell: "Supercell",
  futbol: "Fútbol",
  "gift-cards": "Gift Cards",
  otros: "Otros",
};

// Tipos de campo inspirados en el plugin YayExtra Product Fields del sitio
// original: le permiten al admin pedir cualquier dato extra por juego/paquete
// (ID de jugador, servidor, correo de la cuenta, contraseña temporal, etc.)
export type FieldType =
  | "text"
  | "email"
  | "password"
  | "number"
  | "textarea"
  | "select"
  | "checkbox";

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: "Texto corto",
  email: "Correo electrónico",
  password: "Contraseña",
  number: "Número",
  textarea: "Texto largo",
  select: "Selección (lista)",
  checkbox: "Casilla (sí/no)",
};

export interface GameFieldDef {
  key: string;
  label: string;
  type: FieldType;
  placeholder?: string;
  options?: string[]; // para type "select" (ej: servidor / zona)
  required?: boolean;
  minLength?: number;
  helpText?: string; // texto de ayuda debajo del campo (ej: "dónde encontrar tu ID")
}

export interface ProductVariation {
  id: string;
  label: string; // ej: "100 Diamantes"
  priceUsd: number; // precio base en USD (Pago Móvil)
  priceUsdPaypal?: number; // precio específico para PayPal, se define a mano en admin
  // (no se calcula con una fórmula adivinada — cada juego puede tener su
  // propio margen para absorber la comisión de PayPal)
  icon: PackageIcon; // respaldo genérico si no se sube imagen propia
  iconImageUrl?: string; // imagen subida por el admin (prioridad sobre icon)
  reloadlyProductId?: number | null;
  fieldsOverride?: GameFieldDef[]; // si un paquete necesita campos distintos al resto del producto
  // Costo base en USD (lo que cuesta el paquete en la tienda del juego).
  // SOLO lo ve el admin: vive en la tabla privada variation_costs, nunca en
  // product_variations (esa se lee con la clave pública de la tienda).
  costUsd?: number;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  // Corta: se ve junto al producto, arriba de los paquetes (1-2 líneas).
  shortDescription?: string;
  // Larga: instrucciones detalladas de cómo funciona la recarga — se
  // muestra en su propia sección debajo del botón de compra.
  description?: string;
  imageUrl?: string;
  genre: GameGenre;
  variations: ProductVariation[];
  fields: GameFieldDef[]; // campos por defecto para todos los paquetes de este producto
  requiresActivisionLink?: boolean;
  requiresKonamiId?: boolean;
  // Slugs de otros productos elegidos a mano en el admin para mostrar en
  // "Productos que te pueden interesar" al final de la página. No es
  // automático (por categoría/género) — el admin decide la relación.
  relatedSlugs?: string[];
  // Algunos juegos (ej. eFootball) recargan distinto según el dispositivo
  // de la cuenta — el precio es el mismo, es solo un dato operativo para
  // saber cómo procesar la recarga. Opciones fijas (Android/iPhone), no
  // configurables una por una como los "campos" genéricos, porque cada
  // una necesita su propio ícono subido.
  requiresDeviceSelection?: boolean;
  deviceIcons?: { android?: string; iphone?: string };
}

export interface GameFieldValue {
  label: string;
  value: string;
}

export interface CartItem {
  cartItemId: string; // id único de esta línea del carrito, distinto de variationId
  productId: string;
  productSlug: string;
  productName: string;
  variationId: string;
  variationLabel: string;
  unitPriceUsd: number;
  unitPriceUsdPaypal?: number;
  quantity: number;
  gameFields: GameFieldValue[];
  reloadlyProductId?: number | null;
  // Solo en pedidos que lee el admin: costo base del paquete al momento de
  // la venta (para calcular ganancia). Nunca se manda ni se usa en el carrito.
  costUsd?: number;
  // Solo en pedidos del admin: el costo de esta línea fue corregido a mano.
  costEdited?: boolean;
  icon?: PackageIcon; // respaldo genérico si no hay iconImageUrl (snapshot del paquete al agregar al carrito)
  iconImageUrl?: string;
}

export interface CustomerInfo {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
}

export interface OrderPaymentDetails {
  method: PaymentMethodId;
  reference: string;
  receiptUrl: string;
}

export interface Order {
  id: string;
  createdAt: string;
  customer: CustomerInfo;
  items: CartItem[];
  currency: Currency;
  payment: OrderPaymentDetails;
  status: "on-hold" | "processing" | "completed" | "cancelled";
  totalUsd: number;
}
