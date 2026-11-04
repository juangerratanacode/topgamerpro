"use client";

// Wrapper tipado sobre window.fbq (Meta Pixel) — nunca se importa
// fbevents.js acá directo, eso lo carga components/MetaPixel.tsx. Todas
// las funciones son no-op seguras si el pixel todavía no cargó (ej. el
// script de next/script con strategy="afterInteractive" puede tardar un
// instante) o si un bloqueador de contenido lo frenó — nunca deben
// romper el flujo real de compra por un evento de analítica que falla.

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
  }
}

function fbq(...args: unknown[]) {
  if (typeof window === "undefined" || typeof window.fbq !== "function") return;
  try {
    window.fbq(...args);
  } catch (err) {
    console.error("Error disparando evento de Meta Pixel:", err);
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
