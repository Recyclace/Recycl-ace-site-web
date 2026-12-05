import { NextResponse } from "next/server";
import Stripe from "stripe";
import { adminDb } from "@/lib/adminServer";
import { supabase } from "@/lib/supabaseClient";
import { computeShipping } from "@/lib/shipping";
import { priceCart, RawItem } from "@/lib/pricing";
import { sendOrderEmail } from "@/lib/orderEmail";
import { computePromo } from "@/lib/promo";

type Customer = { first_name: string; last_name: string; email: string; phone: string; address: string; postal_code: string; city: string; country: string };

// Codes cadeau : uniquement pour UNE Ace Gourde seule (pas les packs).
const GIFT_PRODUCT_ID = "ace-gourde";

export async function POST(req: Request) {
  try {
    const { items, customer, promo, lang } = (await req.json()) as { items: RawItem[]; customer: Customer; promo?: string; lang?: string };
    if (!items?.length) return NextResponse.json({ error: "empty_cart" }, { status: 400 });
    const req_fields: (keyof Customer)[] = ["first_name", "last_name", "email", "phone", "address", "postal_code", "city", "country"];
    for (const f of req_fields) if (typeof customer?.[f] !== "string" || !customer[f].trim()) return NextResponse.json({ error: "missing_fields" }, { status: 400 });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(customer.email.trim())) return NextResponse.json({ error: "missing_fields" }, { status: 400 });

    const db = adminDb();

    // Config boutique (frais de port + pays de vente)
    let shippingMap: Record<string, number> = { FR: 3.99, BE: 14.99 };
    let saleCountries = ["FR", "BE"];
    if (db) { const { data } = await db.from("public_config").select("shipping, sale_countries").eq("id", 1).maybeSingle(); if (data) { shippingMap = (data.shipping as any) || shippingMap; saleCountries = (data.sale_countries as any) || saleCountries; } }
    const country = customer.country.toUpperCase();
    if (!saleCountries.includes(country)) return NextResponse.json({ error: "country_not_allowed" }, { status: 400 });

    // Prix recalculés côté serveur (le prix envoyé par le navigateur est ignoré)
    const priced = await priceCart(db || supabase, items);
    if ("error" in priced) return NextResponse.json({ error: priced.error }, { status: 400 });
    const { lines, subtotal } = priced;
    const origin = process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;
    const c = Object.fromEntries(req_fields.map((f) => [f, customer[f].trim().slice(0, 200)])) as Customer;

    // ---------- Code cadeau « Ace Gourde offerte » (usage unique) ----------
    const giftCode = (promo || "").trim().toLowerCase();
    if (giftCode && db) {
      const { data: gift } = await db.from("gift_codes").select("code, product_id, used_at").eq("code", giftCode).maybeSingle();
      if (gift) {
        if (gift.used_at) return NextResponse.json({ error: "gift_used" }, { status: 400 });
        const only = lines.length === 1 && lines[0].productId === (gift.product_id || GIFT_PRODUCT_ID) && lines[0].qty === 1;
        if (!only) return NextResponse.json({ error: "gift_only_gourde" }, { status: 400 });

        // Réservation atomique : une seule requête peut passer used_at de NULL à une date.
        const { data: claimed } = await db.from("gift_codes").update({ used_at: new Date().toISOString() }).eq("code", giftCode).is("used_at", null).select("code");
        if (!claimed || claimed.length !== 1) return NextResponse.json({ error: "gift_used" }, { status: 400 });

        const l = lines[0];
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

    // ---------- Paiement Stripe classique ----------
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) return NextResponse.json({ error: "stripe_not_configured" }, { status: 200 });

    let shipping = computeShipping(subtotal, country, shippingMap);

    // Validation code promo (serveur)
    let discount = 0; let freeShip = false; let promoCode: string | null = null;
    if (promo && db) {
      const { data: pc } = await db.from("promo_codes").select("*").eq("code", promo.trim().toUpperCase()).maybeSingle();
      if (pc && pc.active && (!pc.expires_at || new Date(pc.expires_at) >= new Date()) && (!pc.max_uses || pc.uses < pc.max_uses)) {
        const r = computePromo(pc, lines);
        if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
        promoCode = pc.code; discount = Math.min(r.discount, subtotal); freeShip = r.freeShip;
      }
    }
    if (freeShip) shipping = 0;
    const total = Math.max(0, subtotal - discount + shipping);

    const stripe = new Stripe(key);
    const discounts: any[] = [];
    if (discount > 0) { const coupon = await stripe.coupons.create({ amount_off: Math.round(discount * 100), currency: "eur", duration: "once", name: promoCode || "Réduction" }); discounts.push({ coupon: coupon.id }); }

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      locale: lang === "en" ? "en" : "fr",
      customer_email: c.email,
      line_items: lines.map((l) => ({ quantity: l.qty, price_data: { currency: "eur", unit_amount: Math.round(l.unitPrice * 100), product_data: { name: `${l.name}${l.color ? " — " + l.color : ""}`, images: l.image?.startsWith("http") ? [l.image] : [] } } })),
      shipping_options: shipping > 0 ? [{ shipping_rate_data: { type: "fixed_amount", fixed_amount: { amount: Math.round(shipping * 100), currency: "eur" }, display_name: "Livraison" } }] : [],
      discounts,
      metadata: {
        first_name: c.first_name, last_name: c.last_name, email: c.email, phone: c.phone,
        address: c.address, postal_code: c.postal_code, city: c.city, country,
        subtotal: subtotal.toFixed(2), shipping: shipping.toFixed(2), discount: discount.toFixed(2), total: total.toFixed(2),
        promo: promoCode || "", items: JSON.stringify(lines.map((l) => ({ name: l.name, color: l.color, qty: l.qty, price: l.unitPrice }))).slice(0, 490),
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
