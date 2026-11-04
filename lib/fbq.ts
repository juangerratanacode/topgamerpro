"use client";

// Wrapper tipado sobre window.fbq (Meta Pixel) — nunca se importa
// fbevents.js acá directo, eso lo carga components/MetaPixel.tsx. Todas
// las funciones son no-op seguras si el pixel nunca llega a cargar (ej.
// un bloqueador de contenido) — nunca deben romper el flujo real de
// compra por un evento de analítica que falla.

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
  }
}

// El <Script strategy="afterInteractive"> de MetaPixel.tsx puede tardar
// un instante en ejecutarse — un componente como ProductDetailClient.tsx
// puede montar (y querer mandar ViewContent) antes de que window.fbq
// exista todavía. Antes, en ese caso el evento se perdía en silencio.
// Ahora se encola y se reintenta cada 100ms hasta que fbq aparece (tope
// de 5s, por si un bloqueador de contenido nunca lo deja cargar — ahí sí
// se descartan en vez de reintentar para siempre).
let pending: unknown[][] = [];
let retryCount = 0;
const MAX_RETRIES = 50;

function flushPending() {
  if (typeof window === "undefined") return;
  if (typeof window.fbq !== "function") {
    retryCount += 1;
    if (retryCount > MAX_RETRIES || pending.length === 0) return;
    setTimeout(flushPending, 100);
    return;
  }
  const calls = pending;
  pending = [];
  for (const args of calls) {
    try {
      window.fbq(...args);
    } catch (err) {
      console.error("Error disparando evento de Meta Pixel:", err);
    }
  }
}

function fbq(...args: unknown[]) {
  if (typeof window === "undefined") return;
  if (typeof window.fbq === "function") {
    try {
      window.fbq(...args);
    } catch (err) {
      console.error("Error disparando evento de Meta Pixel:", err);
    }
    return;
  }
  pending.push(args);
  if (pending.length === 1) {
    retryCount = 0;
    setTimeout(flushPending, 100);
  }
}

export function trackPageView() {
  fbq("track", "PageView");
}

export function trackViewContent(params: { contentName: string; contentIds: string[] }) {
  fbq("track", "ViewContent", {
    content_name: params.contentName,
    content_ids: params.contentIds,
    content_type: "product",
  });
}

export function trackAddToCart(params: { contentName: string; contentIds: string[]; value: number }) {
  fbq("track", "AddToCart", {
    content_name: params.contentName,
    content_ids: params.contentIds,
    content_type: "product",
    value: params.value,
    currency: "USD",
  });
}

export function trackInitiateCheckout(params: { value: number; contentIds: string[]; numItems: number }) {
  fbq("track", "InitiateCheckout", {
    content_ids: params.contentIds,
    content_type: "product",
    num_items: params.numItems,
    value: params.value,
    currency: "USD",
  });
}

export function trackPurchase(params: { value: number; contentIds: string[] }) {
  fbq("track", "Purchase", {
    content_ids: params.contentIds,
    content_type: "product",
    value: params.value,
    currency: "USD",
  });
}
