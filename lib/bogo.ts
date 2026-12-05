import type { SupabaseClient } from "@supabase/supabase-js";
import { products } from "@/lib/products";

/**
 * Offre « 1 acheté = 1 offert » : liste des couleurs disponibles pour l'équipement offert,
 * et vérification de la couleur choisie par l'acheteur (côté serveur).
 */
export type ColorOpt = { fr: string; en: string; hex: string; image: string };
export type ProductColors = { colors: ColorOpt[]; dual: boolean; noColor: boolean };

export async function productColors(db: SupabaseClient, productId: string): Promise<ProductColors | null> {
  const seed = products.find((p) => p.id === productId);
  if (seed) {
    const { data: o } = await db.from("product_overrides").select("colors").eq("id", productId).maybeSingle();
    const ov: any[] = Array.isArray(o?.colors) ? (o!.colors as any[]) : [];
    const colors: ColorOpt[] = ov.length
      ? ov.map((c: any) => ({ fr: c.name_fr || "", en: c.name_en || c.name_fr || "", hex: c.hex || "#0F6B5B", image: c.image_url || "" }))
      : seed.colors.map((c) => ({ fr: c.name.fr, en: c.name.en, hex: c.hex, image: c.images[0] || "" }));
    return { colors: colors.filter((c) => c.fr), dual: !!seed.dualColor, noColor: !!seed.noColor };
  }
  const { data: cp } = await db.from("custom_products").select("colors").eq("id", productId).maybeSingle();
  if (!cp) return null;
  const arr: any[] = Array.isArray(cp.colors) ? cp.colors : [];
  const colors = arr.map((c: any) => ({ fr: c.name_fr || "", en: c.name_en || c.name_fr || "", hex: c.hex || "#0F6B5B", image: c.image_url || "" })).filter((c) => c.fr);
  return { colors, dual: false, noColor: colors.length === 0 };
}

/** Renvoie la couleur validée (libellé à afficher) ou null si elle n'existe pas pour cet équipement. */
export function checkFreeColor(pc: ProductColors, raw: unknown): string | null {
  if (pc.noColor) return "";
  const v = String(raw ?? "").trim();
  if (!v) return null;
  const known = (s: string) => pc.colors.find((c) => c.fr === s || c.en === s);
  if (pc.dual) {
    const parts = v.split(" + ");
    if (parts.length !== 2) return null;
    const a = known(parts[0]), b = known(parts[1]);
    return a && b ? `${a.fr} + ${b.fr}` : null;
  }
  const c = known(v);
  return c ? c.fr : null;
}
