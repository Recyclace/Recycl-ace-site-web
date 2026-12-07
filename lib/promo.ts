import type { PricedLine } from "@/lib/pricing";

/**
 * Calcul d'un code promo admin (table promo_codes), côté serveur uniquement.
 *  - product_id   : la réduction ne porte que sur cet équipement (toutes couleurs confondues).
 *  - second_unit  : « 2e unité » — il faut au moins 2 exemplaires de l'équipement ;
 *                   la réduction s'applique à UNE seule unité (la 3e, 4e… sont au prix normal).
 */
export type PromoRow = { code: string; kind: string; value: number | string; product_id?: string | null; gift_product_id?: string | null; second_unit?: boolean | null; active?: boolean | null; expires_at?: string | null; max_uses?: number | null; uses?: number | null };
export type PromoResult = { discount: number; freeShip: boolean } | { error: "promo_product_missing" | "promo_needs_two" };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** « 1 acheté = 1 offert » (type bogo). Les anciens codes « 2e unité à -100 % » sont traités pareil. */
export const isBogo = (pc: PromoRow) => pc.kind === "bogo" || (!!pc.second_unit && pc.kind === "percent" && Number(pc.value) >= 100);
/** « 1 acheté = 1 AUTRE équipement offert » (type gift) : product_id = équipement acheté, gift_product_id = équipement offert. */
export const isGift = (pc: PromoRow) => pc.kind === "gift";

/** Code actif, pas épuisé, et pas expiré : « expire le 06/12 » = valable jusqu'au 06/12 à 23h59 (heure de Paris). */
export function isPromoUsable(pc: PromoRow, now = new Date()): boolean {
  if (!pc.active) return false;
  if (pc.max_uses && (pc.uses || 0) >= pc.max_uses) return false;
  if (pc.expires_at) {
    const today = now.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }); // AAAA-MM-JJ
    if (today > String(pc.expires_at).slice(0, 10)) return false;
  }
  return true;
}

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

/** Phrase lisible pour l'acheteur, ex. « Ace Vibe : le 2e exemplaire est offert » ou « -10 % sur Ace Gourde ». */
export function promoLabel(pc: PromoRow, lines: PricedLine[], en = false): string {
  const value = Number(pc.value) || 0;
  const name = pc.product_id ? lines.find((l) => l.productId === pc.product_id)?.name || "" : "";
  if (isBogo(pc)) return en ? `Buy 1, get 1 free: ${name}` : `1 acheté = 1 offert : ${name}`;
  if (isGift(pc)) {
    const gift = lines.find((l) => l.free)?.name || "";
    return en ? `1 ${name} bought = 1 ${gift} free` : `1 ${name} acheté = 1 ${gift} offert`;
  }
  if (pc.kind === "free_shipping") return en ? "Free shipping" : "Livraison offerte";
  const off = pc.kind === "percent" ? `-${value} %` : `-${value.toFixed(2).replace(/\.00$/, "")} €`;
  if (pc.second_unit) {
    if (pc.kind === "percent" && value >= 100) return en ? `${name}: 2nd unit free` : `${name} : le 2e exemplaire est offert`;
    return en ? `${name}: ${off} on the 2nd unit` : `${name} : ${off} sur le 2e exemplaire`;
  }
  return name ? (en ? `${off} on ${name}` : `${off} sur ${name}`) : off;
}
