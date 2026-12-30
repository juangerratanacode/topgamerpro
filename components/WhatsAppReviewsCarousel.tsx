"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HOME_REVIEWS, type HomeReview } from "@/lib/reviewsHome";

// Carrusel de reseñas reales (capturas completas de WhatsApp, publicadas con
// autorización de los clientes) debajo del banner.
//
// - Cada tarjeta muestra solo la parte de abajo de la captura (donde el
//   cliente agradece), para que el carrusel sea compacto.
// - Al tocar una captura se abre COMPLETA a pantalla completa para leerla; se cierra
//   con el botón, con Escape o tocando fuera. El carrusel se pausa mientras.
//
// - Se mueve solo, suave y en bucle: la lista va dos veces seguidas y al
//   llegar a la mitad se salta hacia atrás sin que se note.
// - Se pausa con el mouse encima, al tocarlo o al enfocarlo con teclado, y
//   sigue unos segundos después de soltarlo.
// - Se desliza con el dedo: es un scroll horizontal nativo del navegador.
// - Liviano: sin librerías, un solo requestAnimationFrame que se apaga
//   cuando el carrusel no está en pantalla, la pestaña está oculta o el
//   usuario pidió "reducir movimiento". Las tarjetas vienen en el HTML del
//   servidor con tamaño fijo y width/height reales, así que no hay saltos
//   de diseño. Solo las 2 primeras imágenes cargan de inmediato; el resto,
//   cuando se van a ver (loading="lazy").

const SPEED_PX_PER_SECOND = 28;
const RESUME_AFTER_TOUCH_MS = 3000;

function ReviewCard({
  review,
  index,
  hidden,
  loopMark,
  onOpen,
}: {
  review: HomeReview;
  index: number;
  hidden?: boolean;
  loopMark?: string;
  onOpen: (index: number, opener: HTMLElement) => void;
}) {
  return (
    <figure aria-hidden={hidden || undefined} data-loop={loopMark} className="shrink-0 w-[270px] sm:w-[300px]">
      <button
        type="button"
        tabIndex={hidden ? -1 : 0}
        onClick={(e) => onOpen(index, e.currentTarget)}
        aria-label={`Ver la conversación completa con ${review.name}`}
        className="relative block w-full h-[230px] sm:h-[250px] rounded-2xl overflow-hidden bg-brand-surface border border-brand-border hover:border-brand-primary/60 transition-colors cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={review.image}
          alt={hidden ? "" : review.alt}
          width={review.width}
          height={review.height}
          loading={index < 2 && !hidden ? "eager" : "lazy"}
          decoding="async"
          draggable={false}
          // Alineada abajo, pero dejando fuera la barra de "Mensaje" y la del
          // teléfono (~9 % final de la captura de 1000x2047): así el espacio
          // se usa en el agradecimiento del cliente.
          className="w-full h-full object-cover object-[50%_84%] select-none"
        />
        {/* Lupa: indica que se puede tocar para ver la captura completa. */}
        <span
          aria-hidden="true"
          className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/60 border border-white/15 backdrop-blur-sm flex items-center justify-center"
        >
          <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <circle cx="11" cy="11" r="6.5" strokeWidth={2.2} />
            <path strokeLinecap="round" strokeWidth={2.2} d="M16 16l4.5 4.5M11 8.5v5M8.5 11h5" />
          </svg>
        </span>
      </button>
      <figcaption className="mt-1.5 h-4 px-0.5 text-xs leading-4 truncate">
        <span className="font-semibold text-white">{review.name}</span>
        <span className="text-brand-textMuted"> · {review.game}</span>
      </figcaption>
    </figure>
  );
}

// Visor a pantalla completa para leer la captura. Va en un portal al <body>
// porque el contenedor del inicio tiene una animación con transform, y un
// position:fixed dentro de un transform no cubre toda la pantalla.
function Lightbox({ review, onClose }: { review: HomeReview; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      // El único elemento enfocable es "Cerrar": el foco no sale del visor.
      if (e.key === "Tab") {
        e.preventDefault();
        closeRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  // Capas: el visor va por encima de todo el sitio (incluida la pantalla de
  // mantenimiento, z-9999, y el botón flotante "Cómo Recargar") y la X por
  // encima del visor. La X está fija en la esquina de la PANTALLA, respetando
  // el área segura del teléfono, y la imagen deja libre esa franja de arriba
  // (y nunca pasa de 100dvh - 140px), así que la X nunca tapa la captura.
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Conversación de WhatsApp con ${review.name}`}
      onClick={onClose}
      className="fixed inset-0 z-[10000] bg-black/90 flex flex-col items-center justify-center px-3 sm:px-6 pt-[calc(env(safe-area-inset-top)+72px)] pb-[calc(env(safe-area-inset-bottom)+12px)]"
    >
      <button
        ref={closeRef}
        type="button"
        onClick={onClose}
        aria-label="Cerrar"
        className="fixed z-[10001] top-[calc(env(safe-area-inset-top)+12px)] right-[calc(env(safe-area-inset-right)+12px)] w-12 h-12 rounded-full bg-white text-black shadow-[0_4px_16px_rgba(0,0,0,0.6)] ring-1 ring-black/10 flex items-center justify-center hover:bg-white/90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-primary"
      >
        <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={review.image}
        alt={review.alt}
        width={review.width}
        height={review.height}
        onClick={(e) => e.stopPropagation()}
        className="block w-auto h-auto max-w-full max-h-[calc(100vh-140px)] supports-[height:100dvh]:max-h-[calc(100dvh-140px)] object-contain rounded-xl"
      />
      <p className="mt-2 text-xs text-white/70 select-none">Toca fuera para cerrar</p>
    </div>,
    document.body
  );
}

export default function WhatsAppReviewsCarousel() {
  const trackRef = useRef<HTMLDivElement>(null);
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const lightboxOpenRef = useRef(false);
  const openerRef = useRef<HTMLElement | null>(null);

  const openLightbox = useCallback((index: number, opener: HTMLElement) => {
    openerRef.current = opener;
    lightboxOpenRef.current = true;
    setOpenIndex(index);
  }, []);
  const closeLightbox = useCallback(() => {
    lightboxOpenRef.current = false;
    setOpenIndex(null);
    // Devuelve el foco a la captura que se abrió.
    openerRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let hovering = false;
    let focused = false;
    let touchUntil = 0;
    let visible = true;
    let pos = el.scrollLeft;
    let last = 0;
    let raf = 0;

    const shouldRun = () =>
      visible && !reduceMotion.matches && document.visibilityState === "visible";

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = last ? Math.min(now - last, 64) : 0;
      last = now;
      const paused = hovering || focused || lightboxOpenRef.current || now < touchUntil;
      if (paused) {
        // Mientras está pausado el usuario puede deslizarlo: seguimos desde
        // donde lo dejó.
        pos = el.scrollLeft;
        return;
      }
      // Distancia exacta entre la primera tarjeta y su copia: al recorrerla
      // se vuelve al inicio y la vista es idéntica, así no se nota el salto.
      const first = el.querySelector<HTMLElement>('[data-loop="a"]');
      const copy = el.querySelector<HTMLElement>('[data-loop="b"]');
      const loop = first && copy ? copy.offsetLeft - first.offsetLeft : 0;
      if (loop <= 0) return;
      pos += (SPEED_PX_PER_SECOND * dt) / 1000;
      if (pos >= loop) pos -= loop;
      el.scrollLeft = pos;
    };

    const start = () => {
      if (raf || !shouldRun()) return;
      last = 0;
      pos = el.scrollLeft;
      raf = requestAnimationFrame(tick);
    };
    const stop = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };
    const sync = () => (shouldRun() ? start() : stop());

    const onEnter = (e: PointerEvent) => {
      if (e.pointerType === "mouse") hovering = true;
    };
    const onLeave = (e: PointerEvent) => {
      if (e.pointerType === "mouse") hovering = false;
    };
    const onTouchStart = () => {
      touchUntil = Infinity;
    };
    const onTouchEnd = () => {
      touchUntil = performance.now() + RESUME_AFTER_TOUCH_MS;
    };
    // Solo el foco de teclado pausa: un clic con el mouse no debe dejarlo
    // detenido para siempre.
    const onFocusIn = (e: FocusEvent) => {
      focused = e.target instanceof Element && e.target.matches(":focus-visible");
    };
    const onFocusOut = () => {
      focused = false;
    };

    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    io.observe(el);

    el.addEventListener("pointerenter", onEnter);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    el.addEventListener("touchcancel", onTouchEnd, { passive: true });
    el.addEventListener("focusin", onFocusIn);
    el.addEventListener("focusout", onFocusOut);
    document.addEventListener("visibilitychange", sync);
    reduceMotion.addEventListener("change", sync);
    sync();

    return () => {
      stop();
      io.disconnect();
      el.removeEventListener("pointerenter", onEnter);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
      el.removeEventListener("focusin", onFocusIn);
      el.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("visibilitychange", sync);
      reduceMotion.removeEventListener("change", sync);
    };
  }, []);

  return (
    <section className="max-w-7xl mx-auto pt-3 sm:pt-5" aria-labelledby="whatsapp-reviews-title">
      {/* Mismo estilo que "Juegos de Recarga" (components/CatalogSection.tsx). */}
      <div className="flex items-center gap-3 mb-3 px-4 sm:px-6">
        <span className="w-1.5 h-6 bg-brand-primary rounded-full" />
        <h2 id="whatsapp-reviews-title" className="text-xl sm:text-2xl font-extrabold whitespace-nowrap">
          Testimonios <span className="text-brand-accent">Reales</span>
        </h2>
      </div>
      <div
        ref={trackRef}
        tabIndex={0}
        aria-label="Capturas de WhatsApp de clientes. Desliza para ver más."
        className="flex gap-3 sm:gap-4 overflow-x-auto px-4 sm:px-6 pb-1 outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/60 rounded-2xl [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] [mask-image:linear-gradient(to_right,transparent,black_16px,black_calc(100%-16px),transparent)]"
      >
        {HOME_REVIEWS.map((r, i) => (
          <ReviewCard key={r.name} review={r} index={i} loopMark={i === 0 ? "a" : undefined} onOpen={openLightbox} />
        ))}
        {/* Segunda copia, solo visual, para que el bucle no tenga corte. */}
        {HOME_REVIEWS.map((r, i) => (
          <ReviewCard
            key={`${r.name}-copia`}
            review={r}
            index={i}
            hidden
            loopMark={i === 0 ? "b" : undefined}
            onOpen={openLightbox}
          />
        ))}
      </div>
      {openIndex !== null && <Lightbox review={HOME_REVIEWS[openIndex]} onClose={closeLightbox} />}
    </section>
  );
}
