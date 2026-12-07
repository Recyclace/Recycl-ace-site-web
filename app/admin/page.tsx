"use client";
import { useEffect, useState } from "react";
import { useLang } from "@/context/LanguageContext";
import { products as seed, tField } from "@/lib/products";
import AdminStats from "@/components/AdminStats";
import AdminFaq from "@/components/AdminFaq";
import { buildXlsx } from "@/lib/xlsx";

// Codes promo admin = MAJUSCULES ; codes cadeau (gift_codes) = minuscules.
const isGiftCode = (c?: string | null) => !!c && /[a-z]/.test(c) && c === c.toLowerCase();
const PF_ALL = "__all__", PF_ANY = "__any__", PF_NONE = "__none__", PF_GIFT = "__gift__";

type Override = { id: string; price?: number | null; image_url?: string; colors?: any[]; name_fr?: string; name_en?: string; description_fr?: string; description_en?: string; badge_fr?: string; badge_en?: string; discount?: number; active?: boolean; sort?: number };
type Rev = { id: string; name: string; rating: number; text: string; approved: boolean };
type Sub = { id: string; email: string; type: string; created_at: string };
type Promo = { id: string; code: string; kind: string; value: number; expires_at: string | null; max_uses: number | null; uses: number; active: boolean; product_id?: string | null; second_unit?: boolean | null; gift_product_id?: string | null };
type Point = { id: string; kind: string; city: string; lat: number; lng: number };
type Cust = { id?: string; slug?: string; name_fr: string; name_en: string; category_fr: string; category_en: string; description_fr: string; description_en: string; price: number | string; badge_fr: string; badge_en: string; image_url: string; colors?: any[]; active?: boolean };
type Order = { id: string; order_number: string; created_at: string; first_name: string; last_name: string; email: string; phone: string; address: string; postal_code: string; city: string; country: string; items: any; total: number; subtotal?: number | null; shipping?: number | null; discount?: number | null; promo_code?: string | null; status: string; tracking_number?: string | null; carrier?: string | null; tracking_sent_at?: string | null };
type Tab = "products" | "orders" | "stats" | "reviews" | "newsletter" | "faq" | "shipping" | "promos" | "map" | "settings";

const emptyCust: Cust = { name_fr: "", name_en: "", category_fr: "", category_en: "", description_fr: "", description_en: "", price: "", badge_fr: "", badge_en: "", image_url: "", colors: [] };
const ORDER_STATUS = ["a_livrer", "en_cours", "livree", "remboursee", "abandon"];

export default function AdminPage() {
  const { t, lang } = useLang();
  const en = lang === "en";
  const [unlocked, setUnlocked] = useState(false);
  const [user, setUser] = useState(""); const [code, setCode] = useState(""); const [error, setError] = useState(false);
  const [tab, setTab] = useState<Tab>("products");

  const [overrides, setOverrides] = useState<Record<string, Override>>({});
  const [editId, setEditId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Override>({ id: "" });
  const [prodNote, setProdNote] = useState(""); const [saved, setSaved] = useState("");
  const [customs, setCustoms] = useState<any[]>([]); const [cust, setCust] = useState<Cust>(emptyCust); const [uploading, setUploading] = useState("");

  const [reviews, setReviews] = useState<Rev[]>([]); const [revNote, setRevNote] = useState("");
  const [subs, setSubs] = useState<Sub[]>([]); const [subNote, setSubNote] = useState("");
  const [ship, setShip] = useState<{ country: string; price: number }[]>([]); const [saleC, setSaleC] = useState<string[]>([]); const [shipNote, setShipNote] = useState("");
  const [promos, setPromos] = useState<Promo[]>([]); const [promoDraft, setPromoDraft] = useState({ code: "", kind: "percent", value: 10, expires_at: "", max_uses: "", product_id: "", second_unit: false, gift_product_id: "" }); const [promoNote, setPromoNote] = useState("");
  const [points, setPoints] = useState<Point[]>([]); const [pointDraft, setPointDraft] = useState({ kind: "club", city: "", lat: "", lng: "" }); const [mapNote, setMapNote] = useState("");
  const [orders, setOrders] = useState<Order[]>([]); const [orderNote, setOrderNote] = useState(""); const [promoFilter, setPromoFilter] = useState(PF_ALL);
  const [trk, setTrk] = useState<Record<string, { num: string; carrier: string }>>({}); const [trkBusy, setTrkBusy] = useState("");
  const [invoice, setInvoice] = useState<Record<string, string>>({}); const [newCode, setNewCode] = useState(""); const [setNoteMsg, setSetNoteMsg] = useState("");

  const H = (c: string) => ({ "x-admin-code": c });
  const JH = (c: string) => ({ "Content-Type": "application/json", "x-admin-code": c });
  const noteFrom = (d: any) => (d.error === "service_role_missing" ? (en ? "Add SUPABASE_SERVICE_ROLE_KEY in Vercel to save here." : "Ajoutez SUPABASE_SERVICE_ROLE_KEY dans Vercel pour enregistrer ici.") : "");

  const fetchProducts = async (c: string) => { try { const d = await (await fetch("/api/admin/products", { headers: H(c) })).json(); setProdNote(noteFrom(d)); const m: Record<string, Override> = {}; (d.overrides || []).forEach((o: Override) => (m[o.id] = o)); setOverrides(m); } catch { setProdNote("Erreur."); } try { const d = await (await fetch("/api/admin/customproducts", { headers: H(c) })).json(); setCustoms(d.products || []); } catch {} };
  const fetchReviews = async (c: string) => { try { const d = await (await fetch("/api/admin/reviews", { headers: H(c) })).json(); setRevNote(noteFrom(d)); setReviews(d.reviews || []); } catch { setRevNote("Erreur."); } };
  const fetchSubs = async (c: string) => { try { const d = await (await fetch("/api/admin/newsletter", { headers: H(c) })).json(); setSubNote(noteFrom(d)); setSubs(d.subscribers || []); } catch { setSubNote("Erreur."); } };
  const fetchSettings = async (c: string) => { try { const d = await (await fetch("/api/admin/settings", { headers: H(c) })).json(); setShipNote(noteFrom(d)); if (d.public) { setShip(Object.entries(d.public.shipping || {}).map(([country, price]) => ({ country, price: Number(price) }))); setSaleC(d.public.sale_countries || []); } if (d.invoice) setInvoice(d.invoice); } catch { setShipNote("Erreur."); } };
  const fetchPromos = async (c: string) => { try { const d = await (await fetch("/api/admin/promos", { headers: H(c) })).json(); setPromoNote(noteFrom(d)); setPromos(d.promos || []); } catch { setPromoNote("Erreur."); } };
  const fetchPoints = async (c: string) => { try { const d = await (await fetch("/api/admin/mappoints", { headers: H(c) })).json(); setMapNote(noteFrom(d)); setPoints(d.points || []); } catch { setMapNote("Erreur."); } };
  const fetchOrders = async (c: string) => { try { const d = await (await fetch("/api/admin/orders", { headers: H(c) })).json(); setOrderNote(noteFrom(d)); const os = d.orders || []; setOrders(os); const seed: Record<string, { num: string; carrier: string }> = {}; os.forEach((o: Order) => { seed[o.id] = { num: o.tracking_number || "", carrier: o.carrier || "" }; }); setTrk(seed); } catch { setOrderNote("Erreur."); } };

  useEffect(() => { const sc = sessionStorage.getItem("ra_admin_code"); if (sessionStorage.getItem("ra_admin") === "1" && sc) { setUnlocked(true); setCode(sc); } }, []);
  useEffect(() => { if (!unlocked) return; const fn = ({ products: fetchProducts, orders: fetchOrders, reviews: fetchReviews, newsletter: fetchSubs, shipping: fetchSettings, promos: (c: string) => { fetchPromos(c); fetchProducts(c); }, map: fetchPoints, settings: fetchSettings } as Record<string, (c: string) => void>)[tab]; if (fn) fn(code); }, [tab, unlocked]);

  const tryUnlock = async () => { try { const d = await (await fetch("/api/admin/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ user, code }) })).json(); if (d.ok) { setUnlocked(true); sessionStorage.setItem("ra_admin", "1"); sessionStorage.setItem("ra_admin_code", code); fetchProducts(code); } else setError(true); } catch { setError(true); } };

  const uploadFile = (file: File, setter: (u: string) => void, key: string) => { setUploading(key); const r = new FileReader(); r.onload = async () => { try { const d = await (await fetch("/api/admin/upload", { method: "POST", headers: JH(code), body: JSON.stringify({ name: file.name, dataUrl: r.result }) })).json(); if (d.url) setter(d.url); } finally { setUploading(""); } }; r.readAsDataURL(file); };

  // Produits
  const startEdit = (id: string) => { const o = overrides[id] || {}; setEditId(id); setDraft({ id, price: o.price ?? undefined, image_url: o.image_url || "", name_fr: o.name_fr || "", name_en: o.name_en || "", description_fr: o.description_fr || "", description_en: o.description_en || "", badge_fr: o.badge_fr || "", badge_en: o.badge_en || "", colors: o.colors || [], discount: o.discount ?? 0, active: o.active === false ? false : true, sort: o.sort ?? 0 }); setSaved(""); };
  const saveDraft = async () => { await fetch("/api/admin/products", { method: "POST", headers: JH(code), body: JSON.stringify({ action: "save", override: draft }) }); setSaved(en ? "Saved ✓" : "Enregistré ✓"); fetchProducts(code); };
  const resetDraft = async (id: string) => { await fetch("/api/admin/products", { method: "POST", headers: JH(code), body: JSON.stringify({ action: "reset", id }) }); setEditId(null); fetchProducts(code); };
  const saveCust = async () => { await fetch("/api/admin/customproducts", { method: "POST", headers: JH(code), body: JSON.stringify({ product: cust }) }); setCust(emptyCust); fetchProducts(code); };
  const delCust = async (id: string) => { await fetch("/api/admin/customproducts", { method: "POST", headers: JH(code), body: JSON.stringify({ action: "delete", id }) }); fetchProducts(code); };
  const moderate = async (id: string, action: "approve" | "delete", approved?: boolean) => { await fetch("/api/admin/reviews", { method: "POST", headers: JH(code), body: JSON.stringify({ action, id, approved }) }); fetchReviews(code); };

  const toggleSale = (c: string) => setSaleC((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]));
  const saveShipping = async () => { const shipping: Record<string, number> = {}; ship.forEach((r) => { if (r.country.trim()) shipping[r.country.trim().toUpperCase()] = Number(r.price) || 0; }); await fetch("/api/admin/settings", { method: "POST", headers: JH(code), body: JSON.stringify({ section: "shipping", shipping, sale_countries: saleC.map((c) => c.toUpperCase()) }) }); setSaved(en ? "Saved ✓" : "Enregistré ✓"); fetchSettings(code); };
  const savePromo = async () => { const d = await (await fetch("/api/admin/promos", { method: "POST", headers: JH(code), body: JSON.stringify({ ...promoDraft, second_unit: false }) })).json().catch(() => ({})); if (!d.ok) { setPromoNote(d.error === "product_required" ? (en ? "Choose the item that must be bought." : "Choisissez l'équipement à acheter.") : d.error === "gift_required" ? (en ? "Choose the free item." : "Choisissez l'équipement offert.") : d.error === "invalid_value" ? (en ? "Percentage must be between 1 and 100." : "Le pourcentage doit être entre 1 et 100.") : d.error === "code_required" ? (en ? "Enter a code." : "Saisissez un code.") : (d.error || "Erreur.")); return; } setPromoNote(""); setPromoDraft({ code: "", kind: "percent", value: 10, expires_at: "", max_uses: "", product_id: "", second_unit: false, gift_product_id: "" }); fetchPromos(code); };
  const productOptions = [...seed.map((p) => ({ id: p.id, name: overrides[p.id]?.name_fr || p.name.fr })), ...customs.map((c: any) => ({ id: String(c.id), name: c.name_fr || "Produit" }))];
  const productName = (id?: string | null) => (id ? productOptions.find((p) => p.id === id)?.name || id : "");
  const delPromo = async (id: string) => { await fetch("/api/admin/promos", { method: "POST", headers: JH(code), body: JSON.stringify({ action: "delete", id }) }); fetchPromos(code); };
  const addPoint = async () => { await fetch("/api/admin/mappoints", { method: "POST", headers: JH(code), body: JSON.stringify(pointDraft) }); setPointDraft({ kind: "club", city: "", lat: "", lng: "" }); fetchPoints(code); };
  const delPoint = async (id: string) => { await fetch("/api/admin/mappoints", { method: "POST", headers: JH(code), body: JSON.stringify({ action: "delete", id }) }); fetchPoints(code); };
  const setOrderStatus = async (id: string, status: string) => { await fetch("/api/admin/orders", { method: "POST", headers: JH(code), body: JSON.stringify({ action: "status", id, status }) }); fetchOrders(code); };
  const delOrder = async (id: string) => { if (!confirm(en ? "Delete this order?" : "Supprimer cette commande ?")) return; await fetch("/api/admin/orders", { method: "POST", headers: JH(code), body: JSON.stringify({ action: "delete", id }) }); fetchOrders(code); };
  const saveTracking = async (id: string, notify: boolean, resend: boolean) => {
    const cur = trk[id] || { num: "", carrier: "" };
    if (notify && !cur.num.trim()) { setOrderNote(en ? "Enter a tracking number first." : "Renseignez d'abord un numéro de suivi."); return; }
    setTrkBusy(id);
    try {
      const d = await (await fetch("/api/admin/orders", { method: "POST", headers: JH(code), body: JSON.stringify({ action: "tracking", id, tracking_number: cur.num, carrier: cur.carrier, notify, resend }) })).json();
      if (d.error === "tracking_empty") setOrderNote(en ? "Enter a tracking number first." : "Renseignez d'abord un numéro de suivi.");
      else if (d.emailed) setOrderNote(en ? "Tracking saved & e-mail sent ✓" : "Suivi enregistré & e-mail envoyé ✓");
      else if (d.already_sent) setOrderNote(en ? "Already notified — use « resend »." : "Déjà notifié — utilisez « renvoyer ».");
      else if (d.email_error) setOrderNote(en ? "Saved, but e-mail failed (check RESEND)." : "Enregistré, mais l'e-mail a échoué (vérifiez RESEND).");
      else setOrderNote(en ? "Tracking saved ✓" : "Suivi enregistré ✓");
    } finally { setTrkBusy(""); fetchOrders(code); }
  };
  const fullAddr = (o: Order) => [o.address, [o.postal_code, o.city].filter(Boolean).join(" "), o.country].filter(Boolean).join(", ");
  // Article(s) offert(s) par un code promo (« 1 acheté = 1 offert », « 1 Ace Gourde = 1 Ace Vibe offert »…)
  const paidStr = (o: Order) => Array.isArray(o.items) ? o.items.filter((it: any) => !it.free).map((it: any) => `${it.name}${it.color ? ` (${it.color})` : ""} x${it.qty}`).join(" ; ") : "";
  const giftStr = (o: Order) => Array.isArray(o.items) ? o.items.filter((it: any) => it.free).map((it: any) => `${it.name}${it.color ? ` (${it.color})` : ""}${it.qty > 1 ? ` x${it.qty}` : ""}`).join(" ; ") : "";
  // --- Filtre par code promo ---
  const usedPromoCodes = [...new Set(orders.map((o) => o.promo_code).filter((c): c is string => !!c && !isGiftCode(c)))].sort();
  const usedGiftCodes = [...new Set(orders.map((o) => o.promo_code).filter((c): c is string => isGiftCode(c)))].sort();
  const filteredOrders = orders.filter((o) => {
    const c = o.promo_code || "";
    if (promoFilter === PF_ALL) return true;
    if (promoFilter === PF_ANY) return !!c;
    if (promoFilter === PF_NONE) return !c;
    if (promoFilter === PF_GIFT) return isGiftCode(c);
    return c === promoFilter;
  });
  const promoTypeLabel = (c?: string | null) => (!c ? "" : isGiftCode(c) ? (en ? "Gift code" : "Code cadeau") : (en ? "Promo code" : "Code promo"));
  const filterSlug = promoFilter === PF_ALL ? "toutes" : promoFilter === PF_ANY ? "avec-code" : promoFilter === PF_NONE ? "sans-code" : promoFilter === PF_GIFT ? "codes-cadeau" : promoFilter.replace(/[^a-z0-9_-]/gi, "_");
  const num = (v: any) => Math.round((Number(v) || 0) * 100) / 100;

  const orderMatrix = (): (string | number)[][] => [["N", "Date", en ? "Last name" : "Nom", en ? "First name" : "Prenom", en ? "Address" : "Adresse", "Email", en ? "Phone" : "Telephone", en ? "Order" : "Commande", en ? "Free gift" : "Cadeau offert", en ? "Subtotal (EUR)" : "Sous-total (EUR)", en ? "Discount (EUR)" : "Reduction (EUR)", en ? "Shipping (EUR)" : "Livraison (EUR)", "Total (EUR)", en ? "Promo code" : "Code promo", en ? "Code type" : "Type de code", en ? "Status" : "Statut", en ? "Tracking" : "Suivi"],
    ...filteredOrders.map((o) => [o.order_number || "", new Date(o.created_at).toLocaleDateString("fr-FR"), o.last_name, o.first_name, fullAddr(o), o.email, o.phone, paidStr(o), giftStr(o) || (en ? "none" : "aucun"), num(o.subtotal), num(o.discount), num(o.shipping), num(o.total), o.promo_code || (en ? "none" : "aucun"), promoTypeLabel(o.promo_code), stLabel(o.status), o.tracking_number || ""])];
  const dl = (blob: Blob, name: string) => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  const today = () => new Date().toISOString().slice(0, 10);
  const exportCSV = () => { const csv = orderMatrix().map((r) => r.map((v) => `"${String(typeof v === "number" ? v.toFixed(2).replace(".", ",") : v ?? "").replace(/"/g, '""')}"`).join(";")).join("\n"); dl(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }), `commandes-${filterSlug}-${today()}.csv`); };
  const exportXLS = () => dl(buildXlsx(orderMatrix(), "Commandes"), `commandes-${filterSlug}-${today()}.xlsx`);
  const saveInvoice = async () => { await fetch("/api/admin/settings", { method: "POST", headers: JH(code), body: JSON.stringify({ section: "invoice", invoice }) }); setSetNoteMsg(en ? "Saved ✓" : "Enregistré ✓"); };
  const savePassword = async () => { const d = await (await fetch("/api/admin/settings", { method: "POST", headers: JH(code), body: JSON.stringify({ section: "password", newCode }) })).json(); if (d.ok) { setSetNoteMsg(en ? "Password changed ✓" : "Mot de passe modifié ✓"); sessionStorage.setItem("ra_admin_code", newCode); setCode(newCode); setNewCode(""); } else setSetNoteMsg(d.error === "code_too_short" ? (en ? "Min 6 characters." : "6 caractères minimum.") : "Erreur."); };

  const input = "w-full rounded-xl border border-foret/15 px-3 py-2 text-sm";
  const field = (label: string, key: keyof Override, type: "text" | "number" = "text") => (<label className="block"><span className="mb-1 block text-xs font-semibold text-encre/60">{label}</span><input type={type} value={(draft as any)[key] ?? ""} onChange={(e) => setDraft({ ...draft, [key]: type === "number" ? (e.target.value === "" ? undefined : parseFloat(e.target.value)) : e.target.value })} className={input} /></label>);
  const cf = (label: string, key: keyof Cust, type = "text") => (<label className="block"><span className="mb-1 block text-xs font-semibold text-encre/60">{label}</span><input type={type} value={(cust as any)[key] ?? ""} onChange={(e) => setCust({ ...cust, [key]: e.target.value })} className={input} /></label>);
  const variantRow = (list: any[], setList: (v: any[]) => void, prefix: string) => (
    <div className="space-y-2">
      <span className="block text-xs font-semibold text-encre/60">{en ? "Colour variants (name + colour + image)" : "Variantes de couleur (nom + teinte + image)"}</span>
      {list.map((c, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg border border-foret/10 p-2">
          <input value={c.name_fr || ""} onChange={(e) => setList(list.map((x, j) => j === i ? { ...x, name_fr: e.target.value } : x))} placeholder={en ? "Name" : "Nom"} className="w-24 rounded border border-foret/15 px-2 py-1 text-xs" />
          <input type="color" value={c.hex || "#0F6B5B"} onChange={(e) => setList(list.map((x, j) => j === i ? { ...x, hex: e.target.value } : x))} className="h-8 w-8 rounded" />
          {c.image_url && <img src={c.image_url} alt="" className="h-8 w-8 rounded object-contain" />}
          <input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && uploadFile(e.target.files[0], (u) => setList(list.map((x, j) => j === i ? { ...x, image_url: u } : x)), prefix + i)} className="text-[10px]" />
          {uploading === prefix + i && <span className="text-xs text-encre/50">…</span>}
          <button onClick={() => setList(list.filter((_, j) => j !== i))} className="ml-auto text-terre hover:underline">×</button>
        </div>
      ))}
      <button onClick={() => setList([...list, { name_fr: "", hex: "#0F6B5B", image_url: "" }])} className="text-xs font-semibold text-emeraude hover:underline">+ {en ? "variant" : "variante"}</button>
    </div>
  );
  const stLabel = (s: string) => ({ a_livrer: en ? "To ship" : "À livrer", en_cours: en ? "Shipping" : "En cours", livree: en ? "Delivered" : "Livrée", remboursee: en ? "Refunded" : "Remboursée", abandon: en ? "Abandoned" : "Abandon" }[s] || s);

  if (!unlocked) return (
    <div className="container-x flex min-h-[60vh] items-center justify-center py-20"><div className="card w-full max-w-sm p-8 text-center">
      <h1 className="h-display text-2xl text-encre">{t.admin.title}</h1><p className="mt-2 text-sm text-encre/60">{en ? "Restricted access" : "Accès réservé"}</p>
      <input value={user} onChange={(e) => { setUser(e.target.value); setError(false); }} placeholder={en ? "Username" : "Identifiant"} className="mt-5 w-full rounded-xl border border-foret/15 px-4 py-3 text-center focus:border-emeraude focus:outline-none" />
      <input type="password" value={code} onChange={(e) => { setCode(e.target.value); setError(false); }} onKeyDown={(e) => e.key === "Enter" && tryUnlock()} placeholder={t.admin.codePlaceholder} className="mt-3 w-full rounded-xl border border-foret/15 px-4 py-3 text-center focus:border-emeraude focus:outline-none" />
      {error && <p className="mt-2 text-sm text-terre">{t.admin.wrong}</p>}<button onClick={tryUnlock} className="btn-primary mt-4 w-full">{t.admin.enter}</button>
    </div></div>
  );

  const tabs: [Tab, string][] = [["products", en ? "Products" : "Produits"], ["orders", en ? "Orders" : "Commandes"], ["stats", en ? "Stats" : "Statistiques"], ["reviews", en ? "Reviews" : "Avis"], ["newsletter", "Newsletter"], ["faq", "FAQ"], ["shipping", en ? "Shipping" : "Livraison"], ["promos", en ? "Promos" : "Codes promo"], ["map", en ? "Map" : "Carte"], ["settings", en ? "Settings" : "Paramètres"]];
  const fileInput = (key: string, cb: (u: string) => void) => (<div><input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && uploadFile(e.target.files[0], cb, key)} className="text-xs" />{uploading === key && <span className="ml-2 text-xs text-encre/50">…</span>}</div>);

  return (
    <div className="container-x py-12">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3"><h1 className="h-display text-3xl text-encre">{t.admin.title}</h1><button onClick={() => { sessionStorage.removeItem("ra_admin"); sessionStorage.removeItem("ra_admin_code"); setUnlocked(false); }} className="btn-outline">{t.admin.logout}</button></div>
      <div className="mb-8 flex flex-wrap gap-1 rounded-2xl border border-foret/15 p-1">{tabs.map(([k, label]) => (<button key={k} onClick={() => setTab(k)} className={`rounded-full px-4 py-2 text-sm font-semibold ${tab === k ? "bg-foret text-white" : "text-foret"}`}>{label}</button>))}</div>

      {tab === "stats" && <AdminStats />}
      {tab === "faq" && <AdminFaq />}

      {tab === "products" && (<>
        {prodNote && <p className="mb-4 rounded-xl bg-terre/10 p-3 text-sm text-terre">{prodNote}</p>}
        <div className="grid gap-8 lg:grid-cols-[1.2fr_1fr]">
          <div className="card overflow-x-auto"><table className="w-full text-sm"><thead className="bg-foret/5 text-left text-encre/60"><tr><th className="px-4 py-3">{t.admin.name}</th><th className="px-4 py-3">{t.admin.price}</th><th className="px-4 py-3">Promo</th><th className="px-4 py-3">Visible</th><th className="px-4 py-3"></th></tr></thead>
            <tbody>{seed.map((p) => { const o = overrides[p.id] || {}; const price = o.price ?? p.price; const active = o.active === false ? false : true; return (<tr key={p.id} className="border-t border-foret/5"><td className="px-4 py-3 font-medium text-encre">{o.name_fr || tField(p.name, lang)}</td><td className="px-4 py-3 text-encre/70">{Number(price).toFixed(2)} €</td><td className="px-4 py-3 text-encre/70">{o.discount ? `-${o.discount}%` : "—"}</td><td className="px-4 py-3">{active ? <span className="text-emeraude">✓</span> : <span className="text-terre">✕</span>}</td><td className="px-4 py-3 text-right"><button onClick={() => startEdit(p.id)} className="text-emeraude hover:underline">{t.admin.edit}</button></td></tr>); })}</tbody></table></div>
          <div className="card h-fit space-y-3 p-6">{editId ? (<>
            <h2 className="font-display text-lg text-encre">{en ? "Edit" : "Modifier"} — {tField(seed.find((p) => p.id === editId)!.name, lang)}</h2>
            <p className="text-xs text-encre/50">{en ? "Leave a field empty to keep the default." : "Laissez un champ vide pour garder la valeur par défaut."}</p>
            <div><span className="mb-1 block text-xs font-semibold text-encre/60">{en ? "Main image" : "Image principale"}</span>{draft.image_url && <img src={draft.image_url} alt="" className="mb-2 h-20 w-20 rounded-lg border border-foret/10 object-contain" />}{fileInput("prod", (u) => setDraft({ ...draft, image_url: u }))}</div>
            <div className="rounded-xl bg-foret/5 p-3">
              <button onClick={() => { const pr = seed.find((x) => x.id === editId)!; setDraft({ ...draft, colors: pr.colors.map((c) => ({ name_fr: c.name.fr, name_en: c.name.en, hex: c.hex, image_url: c.images[0] })) }); }} className="mb-2 text-xs font-semibold text-emeraude hover:underline">{en ? "Load current variants" : "Reprendre les variantes actuelles"}</button>
              {variantRow(draft.colors || [], (v) => setDraft({ ...draft, colors: v }), "dv")}
              <p className="mt-1 text-[10px] text-encre/40">{en ? "Empty = keep default variants." : "Vide = garder les variantes par défaut."}</p>
            </div>
            <div className="grid grid-cols-2 gap-3">{field(en ? "Price (€)" : "Prix (€)", "price", "number")}{field(en ? "Discount (%)" : "Réduction (%)", "discount", "number")}</div>
            <label className="flex items-center gap-2 text-sm text-encre"><input type="checkbox" checked={draft.active !== false} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />{en ? "Visible on the site" : "Visible sur le site"}</label>
            {field(en ? "Order" : "Ordre", "sort", "number")}{field(en ? "Name (FR)" : "Nom (FR)", "name_fr")}{field(en ? "Name (EN)" : "Nom (EN)", "name_en")}{field("Description (FR)", "description_fr")}{field("Description (EN)", "description_en")}
            <div className="grid grid-cols-2 gap-3">{field("Badge (FR)", "badge_fr")}{field("Badge (EN)", "badge_en")}</div>
            <div className="flex items-center gap-2 pt-1"><button onClick={saveDraft} className="btn-primary flex-1">{t.admin.save}</button><button onClick={() => resetDraft(editId)} className="btn-outline">{en ? "Reset" : "Réinit."}</button><button onClick={() => setEditId(null)} className="btn-ghost">×</button></div>
            {saved && <p className="text-sm font-semibold text-emeraude">{saved}</p>}
          </>) : <p className="text-sm text-encre/60">{en ? "Select a product to edit (price, image, visibility…)." : "Sélectionnez un produit à modifier (prix, image, visibilité…)."}</p>}</div>
        </div>

        {/* Création de produit + produits personnalisés */}
        <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_1.1fr]">
          <div className="card h-fit space-y-3 p-6">
            <h2 className="font-display text-lg text-encre">{en ? "Create a new product" : "Créer un nouvel équipement"}</h2>
            <div><span className="mb-1 block text-xs font-semibold text-encre/60">{en ? "Image" : "Image"}</span>{cust.image_url && <img src={cust.image_url} alt="" className="mb-2 h-20 w-20 rounded-lg border border-foret/10 object-contain" />}{fileInput("cust", (u) => setCust({ ...cust, image_url: u }))}</div>
            {variantRow(cust.colors || [], (v) => setCust({ ...cust, colors: v }), "cv")}
            <div className="grid grid-cols-2 gap-3">{cf(en ? "Name (FR)" : "Nom (FR)", "name_fr")}{cf(en ? "Name (EN)" : "Nom (EN)", "name_en")}</div>
            <div className="grid grid-cols-2 gap-3">{cf(en ? "Category (FR)" : "Catégorie (FR)", "category_fr")}{cf(en ? "Category (EN)" : "Catégorie (EN)", "category_en")}</div>
            {cf(en ? "Price (€)" : "Prix (€)", "price", "number")}
            {cf("Description (FR)", "description_fr")}{cf("Description (EN)", "description_en")}
            <div className="grid grid-cols-2 gap-3">{cf("Badge (FR)", "badge_fr")}{cf("Badge (EN)", "badge_en")}</div>
            <button onClick={saveCust} className="btn-primary w-full">{cust.id ? t.admin.save : (en ? "Create product" : "Créer le produit")}</button>
            {cust.id && <button onClick={() => setCust(emptyCust)} className="text-xs text-encre/50 hover:underline">{en ? "cancel edit" : "annuler la modification"}</button>}
          </div>
          <div className="card overflow-x-auto"><table className="w-full text-sm"><thead className="bg-foret/5 text-left text-encre/60"><tr><th className="px-3 py-3"></th><th className="px-3 py-3">{en ? "Custom products" : "Produits créés"}</th><th className="px-3 py-3">{t.admin.price}</th><th className="px-3 py-3"></th></tr></thead>
            <tbody>{customs.length === 0 && <tr><td colSpan={4} className="px-3 py-6 text-center text-encre/50">{en ? "No custom product yet." : "Aucun produit créé pour l'instant."}</td></tr>}
              {customs.map((c) => (<tr key={c.id} className="border-t border-foret/5"><td className="px-3 py-2">{c.image_url && <img src={c.image_url} alt="" className="h-10 w-10 rounded object-contain" />}</td><td className="px-3 py-2 font-medium text-encre">{c.name_fr}</td><td className="px-3 py-2 text-encre/70">{Number(c.price).toFixed(2)} €</td><td className="px-3 py-2 text-right"><button onClick={() => setCust({ id: c.id, slug: c.slug, name_fr: c.name_fr || "", name_en: c.name_en || "", category_fr: c.category_fr || "", category_en: c.category_en || "", description_fr: c.description_fr || "", description_en: c.description_en || "", price: c.price, badge_fr: c.badge_fr || "", badge_en: c.badge_en || "", image_url: c.image_url || "", colors: c.colors || [] })} className="mr-3 text-emeraude hover:underline">{t.admin.edit}</button><button onClick={() => delCust(c.id)} className="text-terre hover:underline">{t.admin.delete}</button></td></tr>))}</tbody></table></div>
        </div>
      </>)}

      {tab === "orders" && (<div>
        {orderNote && <p className="mb-4 rounded-xl bg-terre/10 p-3 text-sm text-terre">{orderNote}</p>}
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="block"><span className="mb-1 block text-xs font-semibold text-encre/60">{en ? "Filter by promo code" : "Filtrer par code promo"}</span>
              <select value={promoFilter} onChange={(e) => setPromoFilter(e.target.value)} className="rounded-xl border border-foret/15 bg-white px-3 py-2 text-sm">
                <option value={PF_ALL}>{en ? "All orders" : "Toutes les commandes"}</option>
                <option value={PF_ANY}>{en ? "With a code" : "Avec un code"}</option>
                <option value={PF_NONE}>{en ? "Without code" : "Sans code"}</option>
                {usedPromoCodes.length > 0 && <optgroup label={en ? "Promo codes" : "Codes promo"}>{usedPromoCodes.map((c) => <option key={c} value={c}>{c}</option>)}</optgroup>}
                {usedGiftCodes.length > 0 && <optgroup label={en ? "Gift codes (free Ace Gourde)" : "Codes cadeau (Ace Gourde offerte)"}><option value={PF_GIFT}>{en ? "All gift codes" : "Tous les codes cadeau"}</option>{usedGiftCodes.map((c) => <option key={c} value={c}>{c}</option>)}</optgroup>}
              </select>
            </label>
            <p className="pb-2 text-sm text-encre/60">{filteredOrders.length} {en ? "order(s)" : "commande(s)"} · {filteredOrders.reduce((s, o) => s + num(o.total), 0).toFixed(2)} EUR{filteredOrders.some((o) => num(o.discount) > 0) ? ` · ${en ? "discounts" : "réductions"} ${filteredOrders.reduce((s, o) => s + num(o.discount), 0).toFixed(2)} EUR` : ""}</p>
          </div>
          <div className="flex flex-wrap gap-2"><button onClick={exportCSV} className="btn-outline">{en ? "Export CSV" : "Exporter CSV"}</button><button onClick={exportXLS} className="btn-outline">{en ? "Export Excel" : "Exporter Excel"}</button></div>
        </div>
        <div className="card overflow-x-auto"><table className="w-full whitespace-nowrap text-sm"><thead className="bg-foret/5 text-left text-encre/60"><tr><th className="px-3 py-3">N</th><th className="px-3 py-3">Date</th><th className="px-3 py-3">{en ? "Last name" : "Nom"}</th><th className="px-3 py-3">{en ? "First name" : "Prenom"}</th><th className="px-3 py-3">{en ? "Address" : "Adresse"}</th><th className="px-3 py-3">Email</th><th className="px-3 py-3">{en ? "Phone" : "Telephone"}</th><th className="px-3 py-3">{en ? "Order" : "Commande"}</th><th className="px-3 py-3">Total</th><th className="px-3 py-3">{en ? "Promo code" : "Code promo"}</th><th className="px-3 py-3">{en ? "Status" : "Statut"}</th><th className="px-3 py-3">{en ? "Shipping / Tracking" : "Expédition / Suivi"}</th></tr></thead>
          <tbody>{filteredOrders.length === 0 && <tr><td colSpan={12} className="px-3 py-6 text-center text-encre/50">{orders.length ? (en ? "No order matches this filter." : "Aucune commande pour ce filtre.") : (en ? "No orders yet." : "Aucune commande pour le moment.")}</td></tr>}
            {filteredOrders.map((o) => (<tr key={o.id} className="border-t border-foret/5 align-top"><td className="px-3 py-3 font-mono font-semibold text-encre">{o.order_number}</td><td className="px-3 py-3 text-encre/60">{new Date(o.created_at).toLocaleDateString()}</td><td className="px-3 py-3 text-encre">{o.last_name}</td><td className="px-3 py-3 text-encre">{o.first_name}</td><td className="whitespace-normal px-3 py-3 text-encre/70">{fullAddr(o)}</td><td className="px-3 py-3 text-encre/70">{o.email}</td><td className="px-3 py-3 text-encre/70">{o.phone}</td><td className="whitespace-normal px-3 py-3 text-encre/70">{paidStr(o) || "-"}{giftStr(o) && <div className="mt-1 inline-block rounded-lg bg-emeraude/10 px-2 py-1 text-xs font-semibold text-emeraude">🎁 {en ? "Free gift: " : "Cadeau offert : "}{giftStr(o)}</div>}</td><td className="px-3 py-3 font-semibold text-encre">{Number(o.total).toFixed(2)} EUR{num(o.discount) > 0 && <span className="block text-[11px] font-normal text-terre">-{num(o.discount).toFixed(2)} EUR</span>}</td><td className="px-3 py-3">{o.promo_code ? <button onClick={() => setPromoFilter(o.promo_code!)} title={en ? "Filter on this code" : "Filtrer sur ce code"} className={`rounded-full px-2 py-0.5 font-mono text-xs font-semibold ${isGiftCode(o.promo_code) ? "bg-parme/60 text-encre" : "bg-lime/30 text-foret"}`}>{o.promo_code}</button> : <span className="text-encre/30">—</span>}</td><td className="px-3 py-3"><div className="flex items-center gap-2"><select value={o.status} onChange={(e) => setOrderStatus(o.id, e.target.value)} className="rounded-lg border border-foret/15 px-2 py-1 text-sm">{ORDER_STATUS.map((sv) => <option key={sv} value={sv}>{stLabel(sv)}</option>)}</select><button onClick={() => delOrder(o.id)} title={en ? "Delete" : "Supprimer"} className="text-terre hover:opacity-70">🗑</button></div></td>
            <td className="px-3 py-3"><div className="flex min-w-[190px] flex-col gap-1">
              <input value={trk[o.id]?.num ?? ""} onChange={(e) => setTrk((p) => ({ ...p, [o.id]: { num: e.target.value, carrier: p[o.id]?.carrier ?? "" } }))} placeholder={en ? "Tracking number" : "N° de suivi"} className="w-44 rounded border border-foret/15 px-2 py-1 text-xs" />
              <input value={trk[o.id]?.carrier ?? ""} onChange={(e) => setTrk((p) => ({ ...p, [o.id]: { num: p[o.id]?.num ?? "", carrier: e.target.value } }))} placeholder={en ? "Carrier (optional)" : "Transporteur (facultatif)"} className="w-44 rounded border border-foret/15 px-2 py-1 text-xs" />
              <div className="flex flex-wrap items-center gap-2">
                <button disabled={trkBusy === o.id} onClick={() => saveTracking(o.id, true, false)} className="rounded-lg bg-foret px-2 py-1 text-[11px] font-semibold text-white disabled:opacity-50">{trkBusy === o.id ? "…" : (en ? "Save + notify" : "Enregistrer + notifier")}</button>
                <button disabled={trkBusy === o.id} onClick={() => saveTracking(o.id, false, false)} title={en ? "Save without e-mail" : "Enregistrer sans e-mail"} className="text-[10px] text-encre/50 underline">{en ? "save only" : "enregistrer seul"}</button>
              </div>
              {o.tracking_sent_at
                ? <span className="text-[10px] text-emeraude">✓ {en ? "notified on" : "notifié le"} {new Date(o.tracking_sent_at).toLocaleDateString()} · <button onClick={() => saveTracking(o.id, true, true)} className="underline">{en ? "resend" : "renvoyer"}</button></span>
                : (o.tracking_number ? <span className="text-[10px] text-encre/40">{en ? "saved, not notified" : "enregistré, non notifié"}</span> : null)}
            </div></td></tr>))}</tbody></table></div>
        <p className="mt-3 text-xs text-encre/50">{en ? "Invoice (PDF) generation from selected orders will arrive with the Stripe payment module." : "La generation de factures (PDF) a partir des commandes selectionnees arrivera avec le module de paiement Stripe."}</p>
      </div>)}

      {tab === "reviews" && (<div>{revNote && <p className="mb-4 rounded-xl bg-terre/10 p-3 text-sm text-terre">{revNote}</p>}
        <div className="card overflow-x-auto"><table className="w-full text-sm"><thead className="bg-foret/5 text-left text-encre/60"><tr><th className="px-4 py-3">Avis</th><th className="px-4 py-3">Note</th><th className="px-4 py-3">Statut</th><th className="px-4 py-3"></th></tr></thead>
          <tbody>{reviews.length === 0 && <tr><td colSpan={4} className="px-4 py-6 text-center text-encre/50">{en ? "No submitted reviews." : "Aucun avis soumis."}</td></tr>}{reviews.map((r) => (<tr key={r.id} className="border-t border-foret/5"><td className="px-4 py-3"><span className="font-medium text-encre">{r.name}</span><br /><span className="text-encre/60">{r.text}</span></td><td className="px-4 py-3 text-encre/70">{r.rating}/5</td><td className="px-4 py-3">{r.approved ? <span className="text-emeraude">{en ? "Published" : "Publié"}</span> : <span className="text-terre">{en ? "Pending" : "En attente"}</span>}</td><td className="px-4 py-3 text-right"><button onClick={() => moderate(r.id, "approve", !r.approved)} className="mr-3 text-emeraude hover:underline">{r.approved ? (en ? "Hide" : "Masquer") : (en ? "Publish" : "Publier")}</button><button onClick={() => moderate(r.id, "delete")} className="text-terre hover:underline">{t.admin.delete}</button></td></tr>))}</tbody></table></div></div>)}

      {tab === "newsletter" && (<div>{subNote && <p className="mb-4 rounded-xl bg-terre/10 p-3 text-sm text-terre">{subNote}</p>}
        <div className="mb-4 flex gap-4 text-sm text-encre/70"><span className="rounded-full bg-foret/8 px-3 py-1">{en ? "Individuals" : "Particuliers"} : {subs.filter((s) => s.type === "particulier").length}</span><span className="rounded-full bg-terre/10 px-3 py-1">Clubs : {subs.filter((s) => s.type === "club").length}</span></div>
        <div className="card overflow-x-auto"><table className="w-full text-sm"><thead className="bg-foret/5 text-left text-encre/60"><tr><th className="px-4 py-3">E-mail</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Date</th></tr></thead><tbody>{subs.length === 0 && <tr><td colSpan={3} className="px-4 py-6 text-center text-encre/50">{en ? "No subscribers yet." : "Aucun inscrit."}</td></tr>}{subs.map((s) => (<tr key={s.id} className="border-t border-foret/5"><td className="px-4 py-3 text-encre">{s.email}</td><td className="px-4 py-3 text-encre/70">{s.type}</td><td className="px-4 py-3 text-encre/60">{new Date(s.created_at).toLocaleDateString()}</td></tr>))}</tbody></table></div></div>)}

      {tab === "shipping" && (<div className="max-w-2xl">{shipNote && <p className="mb-4 rounded-xl bg-terre/10 p-3 text-sm text-terre">{shipNote}</p>}
        <div className="card space-y-4 p-6"><h2 className="font-display text-lg text-encre">{en ? "Shipping fees & sale countries" : "Frais de port & pays de vente"}</h2><p className="text-xs text-encre/50">{en ? "Uncheck a country to disable purchases from there." : "Décochez un pays pour désactiver l'achat depuis ce pays."}</p>
          <p className="rounded-xl bg-emeraude/10 p-3 text-xs text-emeraude">{en ? "France applies the automatic grid: ≤ 20 € → 6.99 € · > 20 € → 3.99 € · ≥ 75 € → free. Other countries use the flat rate below (also free from 75 €)." : "La France applique automatiquement la grille : ≤ 20 € → 6,99 € · > 20 € → 3,99 € · ≥ 75 € → offerte. Les autres pays utilisent le forfait ci-dessous (offerte aussi dès 75 €)."}</p>
          <div className="space-y-2">{ship.map((r, i) => (<div key={i} className="flex items-center gap-2"><input value={r.country} onChange={(e) => setShip(ship.map((x, j) => j === i ? { ...x, country: e.target.value } : x))} placeholder="FR" className="w-24 rounded-xl border border-foret/15 px-3 py-2 text-sm uppercase" /><input type="number" step="0.01" value={r.price} onChange={(e) => setShip(ship.map((x, j) => j === i ? { ...x, price: parseFloat(e.target.value) || 0 } : x))} className="w-24 rounded-xl border border-foret/15 px-3 py-2 text-sm" /> <span className="text-sm text-encre/50">€</span><label className="ml-2 flex items-center gap-1 text-sm text-encre"><input type="checkbox" checked={saleC.includes(r.country.toUpperCase())} onChange={() => toggleSale(r.country.toUpperCase())} />{en ? "on sale" : "vente"}</label><button onClick={() => setShip(ship.filter((_, j) => j !== i))} className="ml-auto text-terre hover:underline">×</button></div>))}</div>
          <button onClick={() => setShip([...ship, { country: "", price: 0 }])} className="text-sm font-semibold text-emeraude hover:underline">+ {en ? "Add a country" : "Ajouter un pays"}</button>
          <div className="flex items-center gap-3 pt-2"><button onClick={saveShipping} className="btn-primary">{t.admin.save}</button>{saved && <span className="text-sm font-semibold text-emeraude">{saved}</span>}</div></div></div>)}

      {tab === "promos" && (<div className="grid gap-8 lg:grid-cols-[1fr_1fr]">{promoNote && <p className="lg:col-span-2 rounded-xl bg-terre/10 p-3 text-sm text-terre">{promoNote}</p>}
        <div className="card h-fit space-y-3 p-6"><h2 className="font-display text-lg text-encre">{en ? "New promo code" : "Nouveau code promo"}</h2>
          <label className="block"><span className="mb-1 block text-xs font-semibold text-encre/60">Code</span><input value={promoDraft.code} onChange={(e) => setPromoDraft({ ...promoDraft, code: e.target.value.toUpperCase() })} placeholder="BIENVENUE10" className={input + " uppercase"} /></label>
          <label className="block"><span className="mb-1 block text-xs font-semibold text-encre/60">Type</span><select value={promoDraft.kind} onChange={(e) => setPromoDraft({ ...promoDraft, kind: e.target.value })} className={input}><option value="percent">{en ? "% off price" : "% sur le prix"}</option><option value="amount">{en ? "€ off price" : "€ sur le prix"}</option><option value="free_shipping">{en ? "Free shipping" : "Livraison offerte"}</option><option value="bogo">{en ? "Buy 1, get 1 free" : "1 acheté = 1 offert"}</option><option value="gift">{en ? "Buy 1, get another item free" : "1 acheté = 1 autre équipement offert"}</option></select></label>
          {promoDraft.kind === "bogo" && <p className="rounded-xl bg-foret/5 p-3 text-xs text-encre/70">{en ? "The customer buys 1 unit of the chosen item and gets a 2nd one free, in the colour of their choice (a window opens when they apply the code). Only 1 free unit per order." : "L'acheteur achète 1 exemplaire de l'équipement choisi et reçoit le 2e gratuitement, dans la couleur de son choix (une fenêtre s'ouvre quand il valide le code). 1 seul offert par commande."}</p>}
          {promoDraft.kind === "gift" && <p className="rounded-xl bg-foret/5 p-3 text-xs text-encre/70">{en ? "The customer buys 1 unit of the first item and gets 1 unit of the second item free, in the colour of their choice (a window opens when they apply the code). E.g. 1 Ace Gourde bought = 1 Ace Vibe free. Only 1 free unit per order." : "L'acheteur achète 1 exemplaire du 1er équipement et reçoit 1 exemplaire du 2e gratuitement, dans la couleur de son choix (une fenêtre s'ouvre quand il valide le code). Ex. : 1 Ace Gourde achetée = 1 Ace Vibe offert. 1 seul offert par commande."}</p>}
          {promoDraft.kind !== "free_shipping" && promoDraft.kind !== "bogo" && promoDraft.kind !== "gift" && <label className="block"><span className="mb-1 block text-xs font-semibold text-encre/60">{en ? "Value" : "Valeur"}</span><input type="number" value={promoDraft.value} onChange={(e) => setPromoDraft({ ...promoDraft, value: parseFloat(e.target.value) || 0 })} className={input} /></label>}
          <label className="block"><span className="mb-1 block text-xs font-semibold text-encre/60">{promoDraft.kind === "bogo" ? (en ? "Item concerned *" : "Équipement concerné *") : promoDraft.kind === "gift" ? (en ? "Item to buy *" : "Équipement à acheter *") : (en ? "Applies to" : "S'applique à")}</span><select value={promoDraft.product_id} onChange={(e) => setPromoDraft({ ...promoDraft, product_id: e.target.value })} className={input}><option value="">{promoDraft.kind === "bogo" || promoDraft.kind === "gift" ? (en ? "— Choose the item —" : "— Choisir l'équipement —") : (en ? "Whole cart" : "Tout le panier")}</option>{productOptions.map((p) => <option key={p.id} value={p.id}>{en ? "Only: " : "Uniquement : "}{p.name}</option>)}</select></label>
          {promoDraft.kind === "gift" && <label className="block"><span className="mb-1 block text-xs font-semibold text-encre/60">{en ? "Free item *" : "Équipement offert *"}</span><select value={promoDraft.gift_product_id} onChange={(e) => setPromoDraft({ ...promoDraft, gift_product_id: e.target.value })} className={input}><option value="">{en ? "— Choose the free item —" : "— Choisir l'équipement offert —"}</option>{productOptions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
          <div className="grid grid-cols-2 gap-3"><label className="block"><span className="mb-1 block text-xs font-semibold text-encre/60">{en ? "Expires on" : "Expire le"}</span><input type="date" value={promoDraft.expires_at} onChange={(e) => setPromoDraft({ ...promoDraft, expires_at: e.target.value })} className={input} /></label><label className="block"><span className="mb-1 block text-xs font-semibold text-encre/60">{en ? "Max uses" : "Nb d'utilisations"}</span><input type="number" value={promoDraft.max_uses} onChange={(e) => setPromoDraft({ ...promoDraft, max_uses: e.target.value })} placeholder="∞" className={input} /></label></div>
          <button onClick={savePromo} className="btn-primary w-full">{en ? "Create" : "Créer"}</button></div>
        <div className="card overflow-x-auto"><table className="w-full text-sm"><thead className="bg-foret/5 text-left text-encre/60"><tr><th className="px-3 py-3">Code</th><th className="px-3 py-3">{en ? "Reduction" : "Réduction"}</th><th className="px-3 py-3">{en ? "Limit" : "Limite"}</th><th className="px-3 py-3"></th></tr></thead><tbody>{promos.length === 0 && <tr><td colSpan={4} className="px-3 py-6 text-center text-encre/50">{en ? "No promo codes." : "Aucun code."}</td></tr>}{promos.map((p) => (<tr key={p.id} className="border-t border-foret/5"><td className="px-3 py-3 font-mono font-semibold text-encre">{p.code}</td><td className="px-3 py-3 text-encre/70">{p.kind === "gift" ? <>{en ? "1 bought = 1 free: " : "1 acheté = 1 offert : "}<strong>{productName(p.gift_product_id)}</strong><div className="text-[11px] text-encre/50">{en ? "When buying: " : "Pour l'achat de : "}{productName(p.product_id)}</div></> : p.kind === "bogo" || (p.second_unit && p.kind === "percent" && Number(p.value) >= 100) ? (en ? "Buy 1, get 1 free" : "1 acheté = 1 offert") : p.kind === "free_shipping" ? (en ? "Free shipping" : "Livraison offerte") : p.kind === "percent" ? `-${p.value}%` : `-${p.value}€`}{p.second_unit && !(p.kind === "percent" && Number(p.value) >= 100) && <span className="ml-1 rounded-full bg-terre/10 px-2 py-0.5 text-[11px] font-semibold text-terre">{en ? "on 2nd unit" : "sur la 2e unité"}</span>}{p.product_id && p.kind !== "gift" && <div className="text-[11px] text-encre/50">{en ? "Only: " : "Uniquement : "}{productName(p.product_id)}</div>}</td><td className="px-3 py-3 text-encre/60">{p.expires_at || "∞"}{p.max_uses ? ` · ${p.uses}/${p.max_uses}` : ""}</td><td className="px-3 py-3 text-right"><button onClick={() => delPromo(p.id)} className="text-terre hover:underline">{t.admin.delete}</button></td></tr>))}</tbody></table></div></div>)}

      {tab === "map" && (<div className="grid gap-8 lg:grid-cols-[1fr_1.3fr]">{mapNote && <p className="lg:col-span-2 rounded-xl bg-terre/10 p-3 text-sm text-terre">{mapNote}</p>}
        <div className="card h-fit space-y-3 p-6"><h2 className="font-display text-lg text-encre">{en ? "Add a point" : "Ajouter un point"}</h2>
          <label className="block"><span className="mb-1 block text-xs font-semibold text-encre/60">Type</span><select value={pointDraft.kind} onChange={(e) => setPointDraft({ ...pointDraft, kind: e.target.value })} className={input}><option value="club">Club</option><option value="shop">{en ? "Store" : "Magasin"}</option></select></label>
          <label className="block"><span className="mb-1 block text-xs font-semibold text-encre/60">{en ? "City" : "Ville"}</span><input value={pointDraft.city} onChange={(e) => setPointDraft({ ...pointDraft, city: e.target.value })} className={input} /></label>
          <div className="grid grid-cols-2 gap-3"><label className="block"><span className="mb-1 block text-xs font-semibold text-encre/60">Latitude</span><input value={pointDraft.lat} onChange={(e) => setPointDraft({ ...pointDraft, lat: e.target.value })} placeholder="48.85" className={input} /></label><label className="block"><span className="mb-1 block text-xs font-semibold text-encre/60">Longitude</span><input value={pointDraft.lng} onChange={(e) => setPointDraft({ ...pointDraft, lng: e.target.value })} placeholder="2.35" className={input} /></label></div>
          <p className="text-[11px] text-encre/50">{en ? "Coordinates from Google Maps (right-click → numbers)." : "Coordonnées via Google Maps (clic droit → les chiffres)."}</p>
          <button onClick={addPoint} className="btn-primary w-full">{en ? "Add" : "Ajouter"}</button></div>
        <div className="card overflow-x-auto"><table className="w-full text-sm"><thead className="bg-foret/5 text-left text-encre/60"><tr><th className="px-3 py-3">Type</th><th className="px-3 py-3">{en ? "City" : "Ville"}</th><th className="px-3 py-3">Lat</th><th className="px-3 py-3">Lng</th><th className="px-3 py-3"></th></tr></thead><tbody>{points.map((p) => (<tr key={p.id} className="border-t border-foret/5"><td className="px-3 py-3">{p.kind === "shop" ? (en ? "Store" : "Magasin") : "Club"}</td><td className="px-3 py-3 text-encre">{p.city}</td><td className="px-3 py-3 text-encre/60">{Number(p.lat).toFixed(3)}</td><td className="px-3 py-3 text-encre/60">{Number(p.lng).toFixed(3)}</td><td className="px-3 py-3 text-right"><button onClick={() => delPoint(p.id)} className="text-terre hover:underline">{t.admin.delete}</button></td></tr>))}</tbody></table></div></div>)}

      {tab === "settings" && (<div className="grid gap-8 lg:grid-cols-2">
        <div className="card h-fit space-y-3 p-6"><h2 className="font-display text-lg text-encre">{en ? "Change admin password" : "Changer le mot de passe admin"}</h2><input type="password" value={newCode} onChange={(e) => setNewCode(e.target.value)} placeholder={en ? "New code (min 6)" : "Nouveau code (6 min)"} className={input} /><button onClick={savePassword} className="btn-primary w-full">{t.admin.save}</button>{setNoteMsg && <p className="text-sm font-semibold text-emeraude">{setNoteMsg}</p>}</div>
        <div className="card h-fit space-y-3 p-6"><h2 className="font-display text-lg text-encre">{en ? "Invoice details" : "Informations de facturation"}</h2><p className="text-xs text-encre/50">{en ? "Used on invoices (store update)." : "Utilisées sur les factures (mise à jour boutique)."}</p>{["raison_sociale", "siren", "tva", "email", "phone", "address", "mentions"].map((k) => (<label key={k} className="block"><span className="mb-1 block text-xs font-semibold text-encre/60">{k}</span><input value={invoice[k] || ""} onChange={(e) => setInvoice({ ...invoice, [k]: e.target.value })} className={input} /></label>))}<button onClick={saveInvoice} className="btn-primary w-full">{t.admin.save}</button></div>
      </div>)}
    </div>
  );
}
