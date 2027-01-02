"use client";

// Icono (i) del panel admin: al tocarlo muestra UNA frase corta debajo.
// Sirve dentro de títulos, etiquetas y tarjetas que son enlaces (no navega al tocarlo).
import { useState } from "react";

export default function InfoTip({ text, label = "Más información", testId }: { text: React.ReactNode; label?: string; testId?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        data-infotip
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        // 16 px a la vista; el área que se puede tocar es más grande (after: -inset-3).
        className="relative ml-1.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-brand-textMuted align-middle text-[10px] font-bold leading-none text-brand-textMuted after:absolute after:-inset-3 after:content-[''] hover:border-white hover:text-white"
      >
        i
      </button>
      {open && (
        <span
          role="note"
          className="mt-1 block w-full rounded-lg border border-brand-border bg-brand-bg px-2 py-1 text-[11px] font-normal text-brand-textMuted break-words"
          data-testid={testId}
        >
          {text}
        </span>
      )}
    </>
  );
}
