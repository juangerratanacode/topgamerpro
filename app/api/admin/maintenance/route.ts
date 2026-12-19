import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAdmin } from "@/lib/adminAuth";
import { getMaintenance } from "@/lib/maintenance.server";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: "No autorizado" }, { status: auth.status });
  return NextResponse.json(await getMaintenance());
}

export async function PUT(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: "No autorizado" }, { status: auth.status });
  if (!supabaseAdmin) return NextResponse.json({ error: "Supabase no configurado" }, { status: 500 });

  const body = (await req.json()) as { enabled?: boolean; message?: string; eta?: string };
  if (typeof body.enabled !== "boolean") {
    return NextResponse.json({ error: "Body inválido" }, { status: 400 });
  }

  const { error } = await supabaseAdmin.from("site_settings").upsert({
    id: 1,
    maintenance_enabled: body.enabled,
    maintenance_message: (body.message ?? "").slice(0, 400) || null,
    maintenance_eta: (body.eta ?? "").slice(0, 80) || null,
    updated_at: new Date().toISOString(),
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
