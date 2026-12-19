import type { Metadata } from "next";
import MaintenanceScreen from "@/components/MaintenanceScreen";

// Dinámica para que nunca quede cacheada como página estática.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "En mantenimiento — TopGamerPro",
  robots: { index: false, follow: false },
};

export default function MantenimientoPage() {
  return <MaintenanceScreen />;
}
