import { NextResponse } from "next/server";
import { adminDb, checkSession } from "@/lib/adminServer";

export async function GET(req: Request) {
  if (!(await checkSession(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const db = adminDb();
  if (!db) return NextResponse.json({ error: "service_role_missing", promos: [] });
  const { data, error } = await db.from("promo_codes").select("*").order("created_at", { ascending: false });
  return NextResponse.json({ promos: data || [], error: error?.message });
}

export async function POST(req: Request) {
  if (!(await checkSession(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const db = adminDb();
  if (!db) return NextResponse.json({ error: "service_role_missing" }, { status: 400 });
  const b = await req.json();
  if (b.action === "delete") {
    const { error } = await db.from("promo_codes").delete().eq("id", b.id);
    return NextResponse.json({ ok: !error, error: error?.message });
  }
  const row = {
    code: String(b.code || "").trim().toUpperCase(),
    kind: b.kind || "percent",
    value: Number(b.value) || 0,
    expires_at: b.expires_at || null,
    max_uses: b.max_uses ? Number(b.max_uses) : null,
    active: b.active === false ? false : true,
    product_id: b.product_id ? String(b.product_id).trim().slice(0, 80) : null,
    second_unit: b.second_unit === true,
    gift_product_id: b.gift_product_id ? String(b.gift_product_id).trim().slice(0, 80) : null as string | null,
  };
  if (!row.code) return NextResponse.json({ ok: false, error: "code_required" });
  if (row.kind === "bogo" || row.kind === "gift") { row.value = 0; row.second_unit = false; }
  if (row.kind !== "gift") row.gift_product_id = null;
  if (row.kind === "gift" && !row.gift_product_id) return NextResponse.json({ ok: false, error: "gift_required" });
  if ((row.second_unit || row.kind === "bogo" || row.kind === "gift") && !row.product_id) return NextResponse.json({ ok: false, error: "product_required" });
  if (row.kind === "percent" && (row.value <= 0 || row.value > 100)) return NextResponse.json({ ok: false, error: "invalid_value" });
  const { error } = await db.from("promo_codes").upsert(row, { onConflict: "code" });
  return NextResponse.json({ ok: !error, error: error?.message });
}
