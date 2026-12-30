"use client";

const TRUST_ITEMS = [
  {
    // Cifra indicada por el dueño (29/12/2026): más de mil recargas en
    // total, contando las ventas fuera de la web (en la base de la web hay
    // 200 pedidos confirmados a esa fecha).
    label: "+1.000 recargas entregadas",
    hint: undefined as string | undefined,
    icon: (
      <svg viewBox="0 0 24 24" className="w-5 h-5 stroke-brand-gold" fill="none" strokeWidth="2">
        <path d="M21 8l-9-5-9 5 9 5 9-5z" strokeLinejoin="round" />
        <path d="M3 8v8l9 5 9-5V8M12 13v8" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    label: "Pago Móvil verificado en minutos",
    hint: undefined as string | undefined,
    icon: (
      <svg viewBox="0 0 24 24" className="w-5 h-5 stroke-brand-green" fill="none" strokeWidth="2">
        <path d="M9 12l2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="12" cy="12" r="9" />
      </svg>
    ),
  },
  {
    label: "Entrega en minutos",
    hint: undefined as string | undefined,
    icon: (
      <svg viewBox="0 0 24 24" className="w-5 h-5 stroke-brand-primary" fill="none" strokeWidth="2">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
];

// Franja de confianza (recargas entregadas, verificación del pago, entrega)
// entre el catálogo y las preguntas frecuentes.
export default function TrustSection() {
  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
      <div className="flex flex-nowrap sm:flex-wrap sm:grid sm:grid-cols-3 gap-3 overflow-x-auto sm:overflow-visible pb-1 sm:pb-0 scrollbar-none snap-x snap-mandatory sm:snap-none">
        {TRUST_ITEMS.map((item) => (
          <div
            key={item.label}
            className="snap-start shrink-0 w-[220px] sm:w-auto flex items-center gap-3 bg-brand-surface border border-brand-border rounded-2xl px-4 py-3"
          >
            <span className="shrink-0 w-9 h-9 rounded-full bg-brand-surfaceLight flex items-center justify-center">
              {item.icon}
            </span>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white leading-tight">{item.label}</div>
              {item.hint && <div className="text-[11px] text-brand-textMuted leading-tight">{item.hint}</div>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
