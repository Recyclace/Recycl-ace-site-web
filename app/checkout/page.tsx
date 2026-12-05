"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useCart } from "@/context/CartContext";
import { useLang } from "@/context/LanguageContext";
import { loadShopConfig, COUNTRY_NAMES } from "@/lib/shopConfig";
import { computeShipping, remainingForFreeShipping, FREE_SHIPPING_THRESHOLD } from "@/lib/shipping";

export default function CheckoutPage() {
  const { items, subtotal } = useCart();
  const { lang } = useLang();
  const en = lang === "en";
  const [cfg, setCfg] = useState<{ shipping: Record<string, number>; saleCountries: string[] }>({ shipping: { FR: 3.99, BE: 14.99 }, saleCountries: ["FR", "BE"] });
  const [f, setF] = useState({ first_name: "", last_name: "", email: "", phone: "", address: "", postal_code: "", city: "", country: "FR", promo: "" });
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  type Quote = { code: string | null; label: string; subtotal: number; discount: number; shipping: number; total: number; freeItem?: { name: string; color: string; unitPrice: number } | null };
  type ColorOpt = { fr: string; en: string; hex: string; image: string };
  type Picker = { code: string; name: string; unitPrice: number; dual: boolean; colors: ColorOpt[] };
  const [freeColor, setFreeColor] = useState("");
  const [picker, setPicker] = useState<Picker | null>(null);
  const [pick, setPick] = useState<[number, number]>([0, 1]);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [promoMsg, setPromoMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => { loadShopConfig().then((c) => { setCfg(c); setF((p) => ({ ...p, country: c.saleCountries[0] || "FR" })); }); }, []);

  const msgs: Record<string, string> = {
    stripe_not_configured: en ? "Payment is not enabled yet (Stripe keys missing)." : "Le paiement n'est pas encore activé (clés Stripe manquantes).",
    country_not_allowed: en ? "We don't deliver to this country yet." : "Nous ne livrons pas encore dans ce pays.",
    missing_fields: en ? "Please fill in all required fields." : "Merci de remplir tous les champs obligatoires.",
    empty_cart: en ? "Your cart is empty." : "Votre panier est vide.",
    invalid_cart: en ? "Your cart is invalid, please refresh the page." : "Votre panier est invalide, merci de rafraîchir la page.",
    product_unavailable: en ? "A product in your cart is no longer available." : "Un produit de votre panier n'est plus disponible.",
    pricing_unavailable: en ? "Temporary error, please try again." : "Erreur temporaire, merci de réessayer.",
    gift_used: en ? "This gift code has already been used." : "Ce code cadeau a déjà été utilisé.",
    promo_product_missing: en ? "This promo code only applies to a specific item that is not in your cart." : "Ce code promo s'applique à un équipement précis qui n'est pas dans votre panier.",
    promo_invalid: en ? "This promo code doesn't exist or has expired. Check the spelling or remove it." : "Ce code promo n'existe pas ou a expiré. Vérifiez l'orthographe ou retirez-le.",
    promo_needs_two: en ? "This promo code requires at least 2 units of the same item in your cart (the discount applies to the 2nd one)." : "Ce code promo nécessite au moins 2 exemplaires du même équipement dans votre panier (la réduction s'applique au 2e).",
    gift_only_gourde: en ? "This gift code only applies to a single Ace Gourde: your cart must contain exactly one Ace Gourde and nothing else." : "Ce code cadeau s'applique uniquement à une Ace Gourde seule : votre panier doit contenir une seule Ace Gourde et rien d'autre.",
    free_color_required: en ? "Choose the colour of your free item: click “Apply” next to your code." : "Choisissez la couleur de votre article offert : cliquez sur « Appliquer » à côté de votre code.",
    order_failed: en ? "Your order could not be saved, please try again." : "Votre commande n'a pas pu être enregistrée, merci de réessayer.",
  };

  const baseShipping = computeShipping(subtotal, f.country, cfg.shipping);
  const shipping = quote ? quote.shipping : baseShipping;
  const shownSubtotal = quote ? quote.subtotal : subtotal;
  const total = quote ? quote.total : subtotal + baseShipping;

  // Vérifie le code auprès du serveur et affiche la réduction AVANT le paiement.
  const applyPromo = async (code = f.promo, color = freeColor) => {
    if (!code.trim()) { setQuote(null); setPromoMsg(null); return; }
    setChecking(true);
    try {
      const d = await (await fetch("/api/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items, customer: { country: f.country }, promo: code, lang, preview: true, freeColor: color }) })).json();
      // Offre « 1 acheté = 1 offert » : on ouvre la fenêtre de choix de la couleur offerte.
      if (d.needsColor) { setQuote(null); setPromoMsg(null); setFreeColor(""); setPick([0, Math.min(1, d.needsColor.colors.length - 1)]); setPicker(d.needsColor); }
      else if (d.quote) { setQuote(d.quote); setPromoMsg({ ok: true, text: d.quote.label }); }
      else { setQuote(null); setPromoMsg({ ok: false, text: msgs[d.error] || (en ? "This code can't be applied." : "Ce code ne peut pas être appliqué.") }); }
    } catch { setQuote(null); setPromoMsg({ ok: false, text: en ? "Unable to check the code, please try again." : "Impossible de vérifier le code, merci de réessayer." }); }
    finally { setChecking(false); }
  };
  // Panier ou pays modifié : on recalcule la réduction déjà appliquée.
  useEffect(() => { if (quote || promoMsg) applyPromo(); }, [items, f.country]); // eslint-disable-line react-hooks/exhaustive-deps
  const remaining = f.country === "FR" ? remainingForFreeShipping(subtotal) : 0;
  const set = (k: string, v: string) => { setF({ ...f, [k]: v }); if (k === "promo") { setQuote(null); setPromoMsg(null); setFreeColor(""); } };
  const confirmPick = () => {
    if (!picker) return;
    const a = picker.colors[pick[0]], b = picker.colors[pick[1]];
    const label = picker.dual ? `${a.fr} + ${b.fr}` : a.fr;
    setFreeColor(label); setPicker(null); applyPromo(f.promo, label);
  };
  const cName = (c: ColorOpt) => (en ? c.en || c.fr : c.fr);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(""); setLoading(true);
    try {
      const res = await fetch("/api/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items, customer: f, promo: f.promo, lang, freeColor }) });
      const d = await res.json();
      if (d.url) { window.location.href = d.url; return; }
      setErr(msgs[d.error] || (en ? "Payment error." : "Erreur de paiement."));
    } catch { setErr(en ? "Payment error." : "Erreur de paiement."); }
    finally { setLoading(false); }
  };

  if (!items.length) return (
    <div className="container-x py-20 text-center"><p className="text-lg text-encre/60">{en ? "Your cart is empty." : "Votre panier est vide."}</p><Link href="/nos-equipements" className="btn-primary mt-6 inline-flex">{en ? "Explore our gear" : "Découvrir nos équipements"}</Link></div>
  );

  const inp = "w-full rounded-xl border border-foret/15 bg-white px-4 py-3 text-encre focus:border-emeraude focus:outline-none focus:ring-2 focus:ring-emeraude/20";
  const lab = "mb-1.5 block text-sm font-semibold text-encre";

  return (
    <div className="container-x py-12 md:py-16">
      <h1 className="h-display text-3xl text-encre md:text-4xl">{en ? "Checkout" : "Paiement"}</h1>
      <div className="mt-8 grid gap-10 lg:grid-cols-[1.4fr_1fr]">
        <form onSubmit={submit} className="card space-y-4 p-6 md:p-8">
          <h2 className="font-display text-lg text-encre">{en ? "Delivery details" : "Coordonnées de livraison"}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block"><span className={lab}>{en ? "First name" : "Prénom"} *</span><input required value={f.first_name} onChange={(e) => set("first_name", e.target.value)} className={inp} /></label>
            <label className="block"><span className={lab}>{en ? "Last name" : "Nom"} *</span><input required value={f.last_name} onChange={(e) => set("last_name", e.target.value)} className={inp} /></label>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block"><span className={lab}>Email *</span><input required type="email" value={f.email} onChange={(e) => set("email", e.target.value)} className={inp} /></label>
            <label className="block"><span className={lab}>{en ? "Phone" : "Téléphone"} *</span><input required type="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} className={inp} /></label>
          </div>
          <label className="block"><span className={lab}>{en ? "Address (street & number)" : "Adresse (rue et numéro)"} *</span><input required value={f.address} onChange={(e) => set("address", e.target.value)} className={inp} /></label>
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block"><span className={lab}>{en ? "Postal code" : "Code postal"} *</span><input required value={f.postal_code} onChange={(e) => set("postal_code", e.target.value)} className={inp} /></label>
            <label className="block"><span className={lab}>{en ? "City" : "Ville"} *</span><input required value={f.city} onChange={(e) => set("city", e.target.value)} className={inp} /></label>
            <label className="block"><span className={lab}>{en ? "Country" : "Pays"} *</span><select required value={f.country} onChange={(e) => set("country", e.target.value)} className={inp}>{cfg.saleCountries.map((c) => <option key={c} value={c}>{COUNTRY_NAMES[c] || c}</option>)}</select></label>
          </div>
          <div><span className={lab}>{en ? "Promo or gift code (optional)" : "Code promo ou code cadeau (facultatif)"}</span>
            <div className="flex gap-2"><input value={f.promo} onChange={(e) => set("promo", e.target.value.toUpperCase())} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyPromo(); } }} className={inp + " uppercase"} />
              <button type="button" onClick={() => applyPromo()} disabled={checking || !f.promo.trim()} className="shrink-0 rounded-xl border-2 border-foret px-4 font-semibold text-foret transition hover:bg-foret hover:text-white disabled:opacity-40">{checking ? "…" : (en ? "Apply" : "Appliquer")}</button></div>
            {promoMsg && <p className={`mt-2 rounded-xl p-3 text-sm ${promoMsg.ok ? "bg-emeraude/10 font-semibold text-emeraude" : "bg-terre/10 text-terre"}`}>{promoMsg.ok ? `✓ ${en ? "Code applied" : "Code appliqué"} : ${promoMsg.text}${quote && quote.discount > 0 ? ` (-${quote.discount.toFixed(2)} €)` : ""}` : promoMsg.text}{promoMsg.ok && quote?.freeItem && <button type="button" onClick={() => applyPromo(f.promo, "")} className="ml-2 font-normal underline">{en ? "Change colour" : "Changer la couleur"}</button>}</p>}
            {f.promo.trim() && !promoMsg && <p className="mt-1 text-xs text-encre/50">{en ? "Click “Apply” to see your discount." : "Cliquez sur « Appliquer » pour voir votre réduction."}</p>}
          </div>
          {err && <p className="rounded-xl bg-terre/10 p-3 text-sm text-terre">{err}</p>}
          <button disabled={loading} className="btn-primary w-full disabled:opacity-60">{loading ? "…" : (en ? `Pay ${total.toFixed(2)} € securely` : `Payer ${total.toFixed(2)} € en toute sécurité`)}</button>
          <p className="text-center text-xs text-encre/50">{en ? "Card payment secured by Stripe. We never store your card details." : "Paiement par carte sécurisé par Stripe. Vos données bancaires ne sont jamais conservées par nos soins."}</p>
        </form>

        <div className="card h-fit space-y-4 p-6">
          <h2 className="font-display text-lg text-encre">{en ? "Your order" : "Votre commande"}</h2>
          <div className="space-y-3">{items.map((it) => (
            <div key={it.key} className="flex items-center gap-3">
              <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-sable"><Image src={it.image} alt={it.name} fill sizes="56px" className="object-contain p-1" /></div>
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-encre">{it.name}</p><p className="text-xs text-encre/50">{it.color} · ×{it.qty}</p></div>
              <p className="text-sm font-semibold text-encre">{(it.price * it.qty).toFixed(2)} €</p>
            </div>
          ))}
            {quote?.freeItem && (
              <div className="flex items-center gap-3 rounded-xl bg-emeraude/10 p-2">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-white text-2xl">🎁</div>
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-encre">{quote.freeItem.name}</p><p className="text-xs text-encre/60">{quote.freeItem.color} · ×1</p></div>
                <p className="text-right text-sm font-bold text-emeraude"><span className="block text-[11px] font-normal text-encre/40 line-through">{quote.freeItem.unitPrice.toFixed(2)} €</span>{en ? "FREE" : "OFFERT"}</p>
              </div>
            )}</div>
          <div className="border-t border-foret/10 pt-4 text-sm">
            <div className="flex justify-between text-encre/70"><span>{en ? "Subtotal" : "Sous-total"}</span><span>{shownSubtotal.toFixed(2)} €</span></div>
            {quote && quote.discount > 0 && <div className="mt-1 flex justify-between font-semibold text-emeraude"><span>{en ? "Discount" : "Réduction"}{quote.code ? ` (${quote.code})` : ""}<span className="block text-[11px] font-normal">{quote.label}</span></span><span>-{quote.discount.toFixed(2)} €</span></div>}
            <div className="mt-1 flex justify-between text-encre/70"><span>{en ? "Shipping" : "Livraison"} ({f.country})</span><span>{shipping === 0 ? (en ? "Free" : "Offerte") : `${shipping.toFixed(2)} €`}</span></div>
            {!quote && remaining > 0 && <p className="mt-1 text-[11px] font-medium text-emeraude">{en ? `Add ${remaining.toFixed(2)} € for free shipping (from ${FREE_SHIPPING_THRESHOLD} €).` : `Plus que ${remaining.toFixed(2)} € pour la livraison offerte (dès ${FREE_SHIPPING_THRESHOLD} €).`}</p>}
            <div className="mt-2 flex justify-between font-display text-lg text-foret" style={{ fontWeight: 800 }}><span>Total</span><span>{total.toFixed(2)} €</span></div>
            {quote && quote.discount > 0 ? <p className="mt-2 rounded-lg bg-emeraude/10 p-2 text-center text-xs font-semibold text-emeraude">{en ? `You save ${quote.discount.toFixed(2)} € — this total is the amount charged.` : `Vous économisez ${quote.discount.toFixed(2)} € — ce total est le montant débité.`}</p> : <p className="mt-1 text-[11px] text-encre/40">{en ? "Have a code? Enter it and click “Apply”." : "Un code ? Saisissez-le puis cliquez sur « Appliquer »."}</p>}
          </div>
        </div>
      </div>

      {picker && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-encre/50 p-4" role="dialog" aria-modal="true" onClick={() => setPicker(null)}>
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <p className="text-3xl">🎁</p>
            <h2 className="mt-2 font-display text-xl text-encre">{en ? "1 bought = 1 free!" : "1 acheté = 1 offert !"}</h2>
            <p className="mt-1 text-sm text-encre/70">{en ? <>Code <strong>{picker.code}</strong>: choose the colour of your free <strong>{picker.name}</strong>. It will be added to your order at 0 €.</> : <>Code <strong>{picker.code}</strong> : choisissez la couleur de votre article offert (<strong>{picker.name}</strong>). Il est ajouté à votre commande à 0 €.</>}</p>
            {[0, ...(picker.dual ? [1] : [])].map((slot) => (
              <div key={slot} className="mt-4">
                {picker.dual && <p className="mb-2 text-xs font-semibold text-encre/60">{en ? `Colour ${slot + 1}` : `Couleur ${slot + 1}`}</p>}
                <div className="grid grid-cols-2 gap-2">{picker.colors.map((c, i) => {
                  const on = pick[slot] === i;
                  return (
                    <button key={i} type="button" onClick={() => setPick((p) => (slot === 0 ? [i, p[1]] : [p[0], i]))} className={`flex items-center gap-2 rounded-xl border-2 p-2 text-left text-sm transition ${on ? "border-emeraude bg-emeraude/10 font-semibold" : "border-foret/10 hover:border-foret/30"}`}>
                      <span className="h-7 w-7 shrink-0 rounded-full border border-black/10" style={{ background: c.hex }} />
                      <span className="text-encre">{cName(c)}</span>
                    </button>
                  );
                })}</div>
              </div>
            ))}
            <p className="mt-4 rounded-xl bg-sable p-3 text-sm text-encre">{en ? "Your free item:" : "Votre article offert :"} <strong>{picker.name} — {picker.dual ? `${cName(picker.colors[pick[0]])} + ${cName(picker.colors[pick[1]])}` : cName(picker.colors[pick[0]])}</strong> <span className="text-encre/40 line-through">{picker.unitPrice.toFixed(2)} €</span> <strong className="text-emeraude">0 €</strong></p>
            <div className="mt-5 flex gap-2">
              <button type="button" onClick={() => setPicker(null)} className="flex-1 rounded-full border-2 border-foret/20 py-3 font-semibold text-encre/70">{en ? "Cancel" : "Annuler"}</button>
              <button type="button" onClick={confirmPick} className="btn-primary flex-[2]">{en ? "Confirm this colour" : "Valider cette couleur"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
