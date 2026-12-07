import { adminDb } from "@/lib/adminServer";

const COUNTRY: Record<string, string> = { FR: "France", BE: "Belgique", LU: "Luxembourg", CH: "Suisse", DE: "Allemagne", ES: "Espagne", IT: "Italie" };

const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// Les codes promo de l'admin sont en MAJUSCULES ; les codes cadeau (table gift_codes) en minuscules.
export const isGiftCode = (c?: string | null) => !!c && /[a-z]/.test(c) && c === c.toLowerCase();
const promoLabel = (c?: string | null) =>
  !c ? "aucun" : `<strong>${esc(c)}</strong>${isGiftCode(c) ? " (code cadeau — Ace Gourde offerte)" : ""}`;

// Envoi de l'e-mail de confirmation + facture simple via Resend (API REST, pas de dépendance).
export async function sendOrderEmail(order: any) {
  const key = process.env.RESEND_API_KEY;
  if (!key) { console.info("[email] RESEND_API_KEY manquante, e-mail non envoyé"); return; }
  const from = process.env.RESEND_FROM || "Recycl'ace <onboarding@resend.dev>";

  let inv: any = {};
  try { const db = adminDb(); if (db) { const { data } = await db.from("admin_config").select("invoice").eq("id", 1).maybeSingle(); inv = data?.invoice || {}; } } catch {}

  const items: any[] = Array.isArray(order.items) ? order.items : [];
  const rows = items.map((it) => `<tr${it.free ? ' style="background:#eef8ef"' : ""}><td style="padding:6px 10px;border-bottom:1px solid #eee">${esc(it.name)}${it.color ? ` — Couleur : <strong>${esc(it.color)}</strong>` : ""}${it.free ? ' <span style="color:#0F6B5B;font-weight:bold">(OFFERT)</span>' : ""}</td><td style="padding:6px 10px;border-bottom:1px solid #eee;text-align:center">${it.qty}</td><td style="padding:6px 10px;border-bottom:1px solid #eee;text-align:right">${it.free ? '<span style="color:#0F6B5B;font-weight:bold">Offert</span>' : `${(it.price * it.qty).toFixed(2)} €`}</td></tr>`).join("");
  const free = items.find((it) => it.free);
  // Même équipement acheté et offert (offre « 1 acheté = 1 offert ») ou autre équipement offert (ex. 1 Ace Gourde = 1 Ace Vibe).
  const sameItem = free && items.some((it) => !it.free && it.name === free.name);
  const freeBlock = !free ? "" : sameItem
    ? `<p style="background:#eef8ef;border-radius:8px;padding:10px 12px;font-size:14px">🎁 <strong>Offre 1 acheté = 1 offert</strong> : ${esc(free.name)} offert en couleur <strong>${esc(free.color || "unique")}</strong>.<br/>Couleur(s) achetée(s) : <strong>${items.filter((it) => !it.free && it.name === free.name).map((it) => esc(it.color || "unique")).join(", ") || "—"}</strong>.</p>`
    : `<p style="background:#eef8ef;border-radius:8px;padding:10px 12px;font-size:14px">🎁 <strong>Article offert</strong> : ${esc(free.name)} en couleur <strong>${esc(free.color || "unique")}</strong>.</p>`;
  const d1 = new Date(); d1.setDate(d1.getDate() + 7); const d2 = new Date(); d2.setDate(d2.getDate() + 10);
  const fmt = (d: Date) => d.toLocaleDateString("fr-FR");
  const addr = [order.address, `${order.postal_code || ""} ${order.city || ""}`.trim(), COUNTRY[order.country] || order.country].filter(Boolean).join(", ");
  const promoLine = promoLabel(order.promo_code);

  const html = `
  <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#13302A">
    <h2 style="color:#1F4A38">Merci pour votre commande ${order.first_name || ""} !</h2>
    <p>Votre commande <strong>${order.order_number}</strong> a bien été confirmée.</p>
    <h3 style="color:#0F6B5B;margin-bottom:4px">Récapitulatif</h3>
    <table style="width:100%;border-collapse:collapse;font-size:14px">
      <thead><tr style="background:#f4f7f2"><th style="padding:6px 10px;text-align:left">Équipement</th><th style="padding:6px 10px">Qté</th><th style="padding:6px 10px;text-align:right">Total</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    ${freeBlock}
    <p style="text-align:right;margin:6px 0">Sous-total : ${Number(order.subtotal).toFixed(2)} €<br/>
    Livraison : ${Number(order.shipping).toFixed(2)} €${Number(order.discount) > 0 ? `<br/>Réduction${order.promo_code ? ` (${esc(order.promo_code)})` : ""} : -${Number(order.discount).toFixed(2)} €` : ""}<br/>
    <strong style="font-size:16px">Total : ${Number(order.total).toFixed(2)} €</strong></p>
    <h3 style="color:#0F6B5B;margin-bottom:4px">Facture</h3>
    <p style="font-size:13px;color:#555">
      ${inv.raison_sociale || "Recycl'ace & Sports"} — ${inv.address || "8 rue Jadin, 75017 Paris"}<br/>
      SIREN ${inv.siren || "933 433 989"} · TVA ${inv.tva || "FR55933433989"}<br/>
      N° de commande : ${order.order_number} · Date : ${fmt(new Date(order.created_at || Date.now()))}<br/>
      Code promo : ${promoLine}<br/>
      Livré à : ${addr}
    </p>
    <p><strong>Livraison estimée : entre le ${fmt(d1)} et le ${fmt(d2)}.</strong></p>
    <p>Toute l'équipe Recycl'ace vous remercie chaleureusement pour votre achat et votre engagement 🌱</p>
    <p style="font-size:13px;color:#555">Une question ? Écrivez-nous à <a href="mailto:${inv.email || "recyclace@gmail.com"}">${inv.email || "recyclace@gmail.com"}</a>.</p>
  </div>`;

  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [order.email], bcc: ["recyclace@gmail.com"], reply_to: process.env.RESEND_REPLY_TO || "recyclace@gmail.com", subject: `Recycl'ace — Confirmation de commande ${order.order_number}`, html }),
    });
  } catch (e) { console.error("[email] échec envoi", e); }
}

// E-mail de suivi d'expédition (envoyé quand l'admin renseigne le numéro de suivi).
export async function sendTrackingEmail(order: any) {
  const key = process.env.RESEND_API_KEY;
  if (!key) { console.info("[email] RESEND_API_KEY manquante, e-mail de suivi non envoyé"); return false; }
  const tracking = (order.tracking_number || "").toString().trim();
  if (!tracking) return false; // garde-fou : jamais d'e-mail de suivi vide
  const from = process.env.RESEND_FROM || "Recycl'ace <onboarding@resend.dev>";

  let inv: any = {};
  try { const db = adminDb(); if (db) { const { data } = await db.from("admin_config").select("invoice").eq("id", 1).maybeSingle(); inv = data?.invoice || {}; } } catch {}

  const carrier = (order.carrier || "").toString().trim();
  const trackUrl = `https://www.laposte.fr/outils/suivre-vos-envois?code=${encodeURIComponent(tracking)}`;
  const d1 = new Date(); d1.setDate(d1.getDate() + 2); const d2 = new Date(); d2.setDate(d2.getDate() + 5);
  const fmt = (d: Date) => d.toLocaleDateString("fr-FR");
  const addr = [order.address, `${order.postal_code || ""} ${order.city || ""}`.trim(), order.country].filter(Boolean).join(", ");

  const html = `
  <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#13302A">
    <h2 style="color:#1F4A38">Votre commande est en route ${order.first_name || ""} ! 📦</h2>
    <p>Bonne nouvelle : votre commande <strong>${order.order_number}</strong> vient d'être expédiée.</p>
    <div style="background:#f4f7f2;border-radius:12px;padding:16px;margin:16px 0">
      <p style="margin:0 0 6px">Numéro de suivi :</p>
      <p style="margin:0;font-size:20px;font-weight:800;color:#0F6B5B">${tracking}</p>
      ${carrier ? `<p style="margin:8px 0 0;font-size:13px;color:#555">Transporteur : ${carrier}</p>` : ""}
      <p style="margin:12px 0 0"><a href="${trackUrl}" style="background:#1F4A38;color:#fff;text-decoration:none;padding:10px 18px;border-radius:999px;font-weight:700;display:inline-block">Suivre mon colis</a></p>
    </div>
    <p>Livraison estimée : entre le <strong>${fmt(d1)}</strong> et le <strong>${fmt(d2)}</strong>.</p>
    <p style="font-size:13px;color:#555">Livré à : ${addr}</p>
    <p>Merci encore pour votre engagement 🌱</p>
    <p style="font-size:13px;color:#555">Une question ? Écrivez-nous à <a href="mailto:${inv.email || "recyclace@gmail.com"}">${inv.email || "recyclace@gmail.com"}</a>.</p>
  </div>`;

  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [order.email], bcc: ["recyclace@gmail.com"], reply_to: process.env.RESEND_REPLY_TO || "recyclace@gmail.com", subject: `Recycl'ace — Votre commande ${order.order_number} a été expédiée`, html }),
    });
    return r.ok;
  } catch (e) { console.error("[email] échec envoi suivi", e); return false; }
}
