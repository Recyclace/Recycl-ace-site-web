import type { PricedLine } from "@/lib/pricing";

/**
 * Calcul d'un code promo admin (table promo_codes), côté serveur uniquement.
 *  - product_id   : la réduction ne porte que sur cet équipement (toutes couleurs confondues).
 *  - second_unit  : « 2e unité » — il faut au moins 2 exemplaires de l'équipement ;
 *                   la réduction s'applique à UNE seule unité (la 3e, 4e… sont au prix normal).
 */
export type PromoRow = { code: string; kind: string; value: number | string; product_id?: string | null; second_unit?: boolean | null };
export type PromoResult = { discount: number; freeShip: boolean } | { error: "promo_product_missing" | "promo_needs_two" };

const round2 = (n: number) => Math.round(n * 100) / 100;

export function computePromo(pc: PromoRow, lines: PricedLine[]): PromoResult {
  const value = Math.max(0, Number(pc.value) || 0);
  const scoped = pc.product_id ? lines.filter((l) => l.productId === pc.product_id) : lines;
  if (pc.product_id && scoped.length === 0) return { error: "promo_product_missing" };

  if (pc.second_unit) {
    if (!pc.product_id) return { error: "promo_product_missing" };
    const qty = scoped.reduce((s, l) => s + l.qty, 0);
    if (qty < 2) return { error: "promo_needs_two" };
    const unit = Math.min(...scoped.map((l) => l.unitPrice)); // couleurs au même prix ; sinon la moins chère
    if (pc.kind === "free_shipping") return { discount: 0, freeShip: true };
    const discount = pc.kind === "percent" ? round2((unit * Math.min(value, 100)) / 100) : Math.min(value, unit);
    return { discount: round2(discount), freeShip: false };
  }

  if (pc.kind === "free_shipping") return { discount: 0, freeShip: true };
  const base = round2(scoped.reduce((s, l) => s + l.unitPrice * l.qty, 0));
  const discount = pc.kind === "percent" ? round2((base * Math.min(value, 100)) / 100) : Math.min(value, base);
  return { discount: round2(discount), freeShip: false };
}
