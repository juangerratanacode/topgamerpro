// Estado del modo mantenimiento (tabla site_settings, fila id = 1).
// Solo para el servidor (usa la service role).
import { supabaseAdmin } from "./supabaseAdmin";

export interface MaintenanceState {
  enabled: boolean;
  message: string;
  eta: string;
}

export const DEFAULT_MAINTENANCE_MESSAGE =
  "Estamos haciendo mejoras en la página para atenderte mejor.";

export async function getMaintenance(): Promise<MaintenanceState> {
  const empty: MaintenanceState = { enabled: false, message: DEFAULT_MAINTENANCE_MESSAGE, eta: "" };
  if (!supabaseAdmin) return empty;
  const { data, error } = await supabaseAdmin
    .from("site_settings")
    .select("maintenance_enabled, maintenance_message, maintenance_eta")
    .eq("id", 1)
    .maybeSingle();
  if (error || !data) return empty;
  return {
    enabled: !!data.maintenance_enabled,
    message: data.maintenance_message || DEFAULT_MAINTENANCE_MESSAGE,
    eta: data.maintenance_eta ?? "",
  };
}
