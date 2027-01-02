"use client";

import { usePathname } from "next/navigation";

// Oculta lo que envuelve (cabecera y pie de la tienda pública) dentro del
// panel /staffgate7d3k, para que el admin se vea como una app aparte con
// solo su menú de pestañas (AdminNav). La tienda pública no cambia.
export default function HideOnAdmin({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname?.startsWith("/staffgate7d3k")) return null;
  return <>{children}</>;
}
