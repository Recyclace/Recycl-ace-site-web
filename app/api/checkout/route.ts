import { NextResponse } from "next/server";
import Stripe from "stripe";
import { adminDb } from "@/lib/adminServer";
import { supabase } from "@/lib/supabaseClient";
import { computeShipping } from "@/lib/shipping";
import { priceCart, RawItem } from "@/lib/pricing";
import { sendOrderEmail } from "@/lib/orderEmail";
import { computePromo, isBogo, isGift, isPromoUsable, promoLabel } from "@/lib/promo";
import { productColors, checkFreeColor } from "@/lib/bogo";

type Customer = { first_name: string; last_name: string; email: string; phone: string; address: string; postal_code: string; city: string; country: string };

// Codes cadeau : uniquement pour UNE Ace Gourde seule (pas les packs).
const GIFT_PRODUCT_ID = "ace-gourde";
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * POST { items, customer, promo, lang }            → crée le paiement Stripe (ou la commande offerte)
 * POST { items, customer, promo, lang, preview }   → calcule seulement le récapitulatif (code promo, réduction, total)
 *                                                    pour l'afficher à l'acheteur AVANT le paiement.
 */
// Stripe limite chaque valeur de metadata à 500 caractères : on découpe la liste des articles
// sur plusieurs clés (items_0, items_1…) pour ne jamais perdre une couleur. Le webhook les recolle.
function itemsMetadata(lines: { name: string; color: string; qty: number; unitPrice: number; free?: boolean }[]) {
  const json = JSON.stringify(lines.map((l) => ({ name: l.name, color: l.color, qty: l.qty, price: l.unitPrice, ...(l.free ? { free: true } : {}) })));
  const out: Record<string, string> = {};
  for (let i = 0; i * 450 < json.length && i < 30; i++) out[`items_${i}`] = json.slice(i * 450, (i + 1) * 450);
  return out;
}

export async function POST(req: Request) {
  try {
    const { items, customer, promo, lang, preview, freeColor } = (await req.json()) as { items: RawItem[]; customer: Customer; promo?: string; lang?: string; preview?: boolean; freeColor?: string };
    const en = lang === "en";
    if (!items?.length) return NextResponse.json({ error: "empty_cart" }, { status: 400 });
    const req_fields: (keyof Customer)[] = ["first_name", "last_name", "email", "phone", "address", "postal_code", "city", "country"];
    if (!preview) {
      for (const f of req_fields) if (typeof customer?.[f] !== "string" || !customer[f].trim()) return NextResponse.json({ error: "missing_fields" }, { status: 400 });
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(customer.email.trim())) return NextResponse.json({ error: "missing_fields" }, { status: 400 });
    }

    const db = adminDb();

    // Config boutique (frais de port + pays de vente)
    let shippingMap: Record<string, number> = { FR: 3.99, BE: 14.99 };
    let saleCountries = ["FR", "BE"];
    if (db) { const { data } = await db.from("public_config").select("shipping, sale_countries").eq("id", 1).maybeSingle(); if (data) { shippingMap = (data.shipping as any) || shippingMap; saleCountries = (data.sale_countries as any) || saleCountries; } }
    const country = String(customer?.country || "FR").toUpperCase();
    if (!saleCountries.includes(country)) return NextResponse.json({ error: "country_not_allowed" }, { status: 400 });

    // Prix recalculés côté serveur (le prix envoyé par le navigateur est ignoré)
    const priced = await priceCart(db || supabase, items);
    if ("error" in priced) return NextResponse.json({ error: priced.error }, { status: 400 });
    const lines = priced.lines; let subtotal = priced.subtotal;
    const origin = process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;
    const promoInput = (promo || "").trim();

    // ---------- Code cadeau « Ace Gourde offerte » (usage unique) ----------
    const giftCode = promoInput.toLowerCase();
    if (giftCode && db) {
      const { data: gift } = await db.from("gift_codes").select("code, product_id, used_at").eq("code", giftCode).maybeSingle();
      if (gift) {
        if (gift.used_at) return NextResponse.json({ error: "gift_used" }, { status: 400 });
        const only = lines.length === 1 && lines[0].productId === (gift.product_id || GIFT_PRODUCT_ID) && lines[0].qty === 1;
        if (!only) return NextResponse.json({ error: "gift_only_gourde" }, { status: 400 });
        const l = lines[0];

        if (preview) return NextResponse.json({ quote: { code: giftCode.toUpperCase(), label: en ? "Gift code: Ace Gourde free, shipping included" : "Code cadeau : Ace Gourde offerte, livraison comprise", subtotal: l.unitPrice, discount: l.unitPrice, shipping: 0, total: 0 } });

        const c = Object.fromEntries(req_fields.map((f) => [f, customer[f].trim().slice(0, 200)])) as Customer;
        // Réservation atomique : une seule requête peut passer used_at de NULL à une date.
        const { data: claimed } = await db.from("gift_codes").update({ used_at: new Date().toISOString() }).eq("code", giftCode).is("used_at", null).select("code");
        if (!claimed || claimed.length !== 1) return NextResponse.json({ error: "gift_used" }, { status: 400 });

        const row = {
          ...c, country,
          items: [{ name: l.name, color: l.color, qty: 1, price: l.unitPrice }],
          subtotal: l.unitPrice, shipping: 0, discount: l.unitPrice, total: 0,
          promo_code: giftCode, status: "a_livrer", stripe_session: null,
        };
        const { data: order, error: insErr } = await db.from("orders").insert(row).select().maybeSingle();
        if (insErr || !order) {
          await db.from("gift_codes").update({ used_at: null }).eq("code", giftCode); // on libère le code
          return NextResponse.json({ error: "order_failed" }, { status: 500 });
        }
        await db.from("gift_codes").update({ order_id: order.id }).eq("code", giftCode);
        try { await sendOrderEmail(order); } catch {}
        return NextResponse.json({ url: `${origin}/checkout/success?offert=1` });
      }
    }

    // ---------- Code promo (validé côté serveur) ----------
    let discount = 0; let promoCode: string | null = null; let label = ""; let freeShip = false;
    let freeItem: { name: string; color: string; unitPrice: number } | null = null;
    if (promoInput) {
      const { data: pc } = db ? await db.from("promo_codes").select("*").eq("code", promoInput.toUpperCase()).maybeSingle() : { data: null };
      // Code inconnu, expiré ou épuisé : on le dit clairement plutôt que de faire payer plein tarif sans prévenir.
      if (!pc || !isPromoUsable(pc)) return NextResponse.json({ error: "promo_invalid" }, { status: 400 });

      if (isBogo(pc) || isGift(pc)) {
        // « 1 acheté = 1 offert » (bogo) : on offre 1 exemplaire du MÊME équipement.
        // « 1 acheté = 1 autre offert » (gift) : on offre 1 exemplaire d'un AUTRE équipement (gift_product_id),
        //   ex. 1 Ace Gourde achetée = 1 Ace Vibe offert.
        // Dans les deux cas : au moins 1 exemplaire payé dans le panier ; on AJOUTE 1 article offert dans la couleur
        // choisie par l'acheteur. Un seul offert par commande, quelle que soit la quantité achetée.
        const paid = lines.filter((l) => l.productId === pc.product_id);
        if (!pc.product_id || !paid.length) return NextResponse.json({ error: "promo_product_missing" }, { status: 400 });
        let ref: { productId: string; name: string; unitPrice: number; image?: string };
        if (isGift(pc)) {
          if (!pc.gift_product_id) return NextResponse.json({ error: "product_unavailable" }, { status: 400 });
          const g = await priceCart(db!, [{ productId: pc.gift_product_id, qty: 1 }]);
          if ("error" in g) return NextResponse.json({ error: "product_unavailable" }, { status: 400 });
          ref = g.lines[0];
        } else {
          ref = paid.reduce((a, b) => (b.unitPrice < a.unitPrice ? b : a));
        }
        const pcol = await productColors(db!, ref.productId);
        if (!pcol) return NextResponse.json({ error: "product_unavailable" }, { status: 400 });
        const color = checkFreeColor(pcol, freeColor);
        if (isGift(pc) && color) ref.image = pcol.colors.find((c) => c.fr === color.split(" + ")[0])?.image || ref.image;
        if (color === null) {
          if (preview) return NextResponse.json({ needsColor: { code: pc.code, name: ref.name, unitPrice: ref.unitPrice, dual: pcol.dual, colors: pcol.colors } });
          return NextResponse.json({ error: "free_color_required" }, { status: 400 });
        }
        lines.push({ productId: ref.productId, name: ref.name, color, qty: 1, unitPrice: ref.unitPrice, image: ref.image, free: true });
        subtotal = r2(subtotal + ref.unitPrice);
        discount = ref.unitPrice;
        freeItem = { name: ref.name, color, unitPrice: ref.unitPrice };
      } else {
        const r = computePromo(pc, lines);
        if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
        discount = r2(Math.min(r.discount, subtotal)); freeShip = r.freeShip;
      }
      promoCode = pc.code;
      label = promoLabel(pc, lines, en) + (freeItem?.color ? ` (${freeItem.color})` : "");
    }
    // Frais de port calculés sur ce que l'acheteur paie réellement (l'article offert ne compte pas).
    const shipping = freeShip ? 0 : computeShipping(r2(subtotal - (freeItem?.unitPrice || 0)), country, shippingMap);
    const total = r2(Math.max(0, subtotal - discount + shipping));

    if (preview) return NextResponse.json({ quote: { code: promoCode, label, subtotal, discount, shipping, total, freeItem } });

    // ---------- Paiement Stripe ----------
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) return NextResponse.json({ error: "stripe_not_configured" }, { status: 200 });
    const c = Object.fromEntries(req_fields.map((f) => [f, customer[f].trim().slice(0, 200)])) as Customer;

    const stripe = new Stripe(key);
    const discounts: any[] = [];
    // Le nom du coupon s'affiche sur la page Stripe à côté de la réduction (40 caractères max).
    if (discount > 0) { const coupon = await stripe.coupons.create({ amount_off: Math.round(discount * 100), currency: "eur", duration: "once", name: `${promoCode} · ${label}`.slice(0, 40) }); discounts.push({ coupon: coupon.id }); }

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      locale: en ? "en" : "fr",
      customer_email: c.email,
      line_items: lines.map((l) => ({ quantity: l.qty, price_data: { currency: "eur", unit_amount: Math.round(l.unitPrice * 100), product_data: { name: `${l.name}${l.color ? " — " + l.color : ""}${l.free ? (en ? " (FREE)" : " (OFFERT)") : ""}`, images: l.image?.startsWith("http") ? [l.image] : [] } } })),
      shipping_options: shipping > 0 ? [{ shipping_rate_data: { type: "fixed_amount", fixed_amount: { amount: Math.round(shipping * 100), currency: "eur" }, display_name: "Livraison" } }] : [],
      discounts,
      metadata: {
        first_name: c.first_name, last_name: c.last_name, email: c.email, phone: c.phone,
        address: c.address, postal_code: c.postal_code, city: c.city, country,
        subtotal: subtotal.toFixed(2), shipping: shipping.toFixed(2), discount: discount.toFixed(2), total: total.toFixed(2),
        promo: promoCode || "",
        ...itemsMetadata(lines),
      },
      success_url: `${origin}/checkout/success?sid={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/checkout?annule=1`,
    });
    return NextResponse.json({ url: session.url });
  } catch (e: any) {
    console.error("[checkout]", e);
    return NextResponse.json({ error: "stripe_error" }, { status: 500 });
  }
}
