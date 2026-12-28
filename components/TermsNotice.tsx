"use client";

// Aviso de Términos y Condiciones la primera vez que alguien entra a la
// tienda. Es solo una capa encima de la página: el contenido sigue en el
// HTML (no afecta SEO) y el modal recién se monta en el navegador, después
// de leer localStorage.
//
// Para volver a mostrarlo a todos (ej. si cambian los términos), sube
// TERMS_VERSION: la clave guardada cambia y el aviso aparece de nuevo.

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { createPortal } from "react-dom";

const TERMS_VERSION = "v2";
const STORAGE_KEY = `tgp_terms_${TERMS_VERSION}`;

// Donde NO se muestra: panel admin, pantalla de mantenimiento y las propias
// páginas legales (para poder leerlas sin el modal encima).
const EXCLUDED_PREFIXES = ["/staffgate7d3k", "/mantenimiento", "/terminos-y-condiciones", "/politica-reembolso"];

function isExcluded(pathname: string) {
  return EXCLUDED_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

function readAccepted(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false; // localStorage bloqueado: se muestra, y se acepta solo por esta visita
  }
}

function saveAccepted() {
  try {
    localStorage.setItem(STORAGE_KEY, "1");
  } catch {
    // Sin localStorage no se puede recordar; el estado en memoria basta para esta visita.
  }
}

export default function TermsNotice() {
  const pathname = usePathname() ?? "/";
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const acceptRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (isExcluded(pathname)) {
      setOpen(false);
      return;
    }
    if (!readAccepted()) setOpen(true);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    acceptRef.current?.focus();

    // El foco no sale del modal (Tab y Shift+Tab dan la vuelta adentro), y
    // Escape no lo cierra: hay que aceptar.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        return;
      }
      if (e.key !== "Tab" || !dialogRef.current) return;
      const focusables = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')
      );
      if (focusables.length === 0) return;
      // Se mueve el foco a mano en vez de dejarlo al navegador: Safari se
      // salta los enlaces con Tab y, desde uno, el foco se escapaba al body.
      e.preventDefault();
      const index = focusables.indexOf(document.activeElement as HTMLElement);
      const next =
        index === -1
          ? 0
          : (index + (e.shiftKey ? -1 : 1) + focusables.length) % focusables.length;
      focusables[next].focus();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function accept() {
    saveAccepted();
    setOpen(false);
  }

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tgp-terms-title"
        aria-describedby="tgp-terms-body"
        className="w-full max-w-md bg-brand-surface border border-brand-border rounded-2xl shadow-2xl shadow-black/50 overflow-hidden"
      >
        <div className="h-1 bg-gradient-to-r from-brand-primary to-brand-gold" />
        <div className="p-6 space-y-4">
          <h2 id="tgp-terms-title" className="text-lg font-extrabold">
            Antes de continuar
          </h2>
          <div id="tgp-terms-body" className="space-y-3 text-sm text-brand-textMuted leading-relaxed">
            <p>
              Al usar TopGamerPro aceptas nuestros{" "}
              <a
                href="/terminos-y-condiciones"
                target="_blank"
                rel="noopener noreferrer"
                className="text-brand-primary font-semibold hover:underline"
              >
                Términos y Condiciones
              </a>{" "}
              y la{" "}
              <a
                href="/politica-reembolso"
                target="_blank"
                rel="noopener noreferrer"
                className="text-brand-primary font-semibold hover:underline"
              >
                Política de Reembolsos
              </a>
              .
            </p>
          </div>
          <button
            ref={acceptRef}
            type="button"
            onClick={accept}
            className="w-full bg-brand-primary hover:bg-brand-primaryDark text-white font-bold py-3 rounded-full transition-colors"
          >
            Entendido, acepto
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
