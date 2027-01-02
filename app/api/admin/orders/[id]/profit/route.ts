import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/adminAuth";
import { editOrderProfit } from "@/lib/orderProfitEdit";

export const dynamic = "force-dynamic";

// Corrige la ganancia de UN pedido (solo admin). Ver lib/orderProfitEdit.ts.
// Body: { gainUsd: number } o { reset: true }.
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: "No autorizado" }, { status: auth.status });
  const body = (await req.json().catch(() => null)) as { gainUsd?: unknown; reset?: unknown } | null;
  const r = await editOrderProfit(params.id, body);
  return NextResponse.json(r.body, { status: r.status });
}
