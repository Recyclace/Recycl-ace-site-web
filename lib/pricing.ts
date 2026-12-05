import type { SupabaseClient } from "@supabase/supabase-js";
import { products } from "@/lib/products";

/**
 * Prix calculés côté serveur — on n'utilise JAMAIS le prix envoyé par le navigateur.
 * Source : catalogue (lib/products.ts) + surcharges admin (product_overrides) + produits créés en admin (custom_products).
 */

export type RawItem = { productId?: string; name?: string; color?: string; qty?: number; image?: string };
export type PricedLine = { productId: string; name: string; color: string; qty: number; unitPrice: number; image?: string; free?: boolean };

const MAX_QTY = 99;
const round2 = (n: number) => Math.round(n * 100) / 100;
const applyDiscount = (price: number, discount: number) => (discount > 0 ? round2(price * (1 - discount / 100)) : price);
const clean = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, max);

export async function priceCart(db: SupabaseClient, raw: RawItem[]): Promise<{ lines: PricedLine[]; subtotal: number } | { error: string }> {
  if (!Array.isArray(raw) || raw.length === 0) return { error: "empty_cart" };
  if (raw.length > 30) return { error: "invalid_cart" };

  // Un même produit peut apparaître sur plusieurs lignes (un coloris par ligne).
  if (raw.some((it) => !it?.productId)) return { error: "invalid_cart" };
  const ids = [...new Set(raw.map((it) => String(it.productId)))];

  const seedIds = ids.filter((id) => products.some((p) => p.id === id));
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const customIds = ids.filter((id) => !seedIds.includes(id) && UUID.test(id));

  const [ov, cu] = await Promise.all([
    seedIds.length ? db.from("product_overrides").select("id, price, discount, active, name_fr").in("id", seedIds) : Promise.resolve({ data: [], error: null }),
    customIds.length ? db.from("custom_products").select("id, price, active, name_fr").in("id", customIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (ov.error || cu.error) return { error: "pricing_unavailable" };
  const ovMap = new Map((ov.data || []).map((o: any) => [o.id, o]));
  const cuMap = new Map((cu.data || []).map((c: any) => [c.id, c]));

  const lines: PricedLine[] = [];
  for (const it of raw) {
    const id = String(it?.productId || "");
    const qty = Number(it?.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return { error: "invalid_cart" };

    let unitPrice: number;
    let name: string;
    const seed = products.find((p) => p.id === id);
    if (seed) {
      const o: any = ovMap.get(id);
      if (o && o.active === false) return { error: "product_unavailable" };
      const base = o && o.price !== null && o.price !== undefined ? Number(o.price) : seed.price;
      unitPrice = applyDiscount(base, Number(o?.discount) || 0);
      name = (o?.name_fr as string) || seed.name.fr;
    } else {
      const c: any = cuMap.get(id);
      if (!c || c.active === false) return { error: "product_unavailable" };
      unitPrice = Number(c.price);
      name = c.name_fr || "Produit";
    }
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) return { error: "product_unavailable" };

    lines.push({ productId: id, name, color: clean(it?.color, 80), qty, unitPrice, image: typeof it?.image === "string" ? it.image : undefined });
  }
  const subtotal = round2(lines.reduce((s, l) => s + l.unitPrice * l.qty, 0));
  return { lines, subtotal };
}
