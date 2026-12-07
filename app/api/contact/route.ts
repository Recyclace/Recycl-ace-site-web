import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabaseClient";

const LABELS: Record<string, string> = { name: "Nom", email: "E-mail", subject: "Sujet", message: "Message", club: "Club", contact: "Contact", phone: "Téléphone" };

/** Détecte une chaîne aléatoire type "qiQZYHvtVAvUfTWH" (pas d'espace, très peu de voyelles). */
function looksRandom(v: string) {
  const t = (v || "").trim();
  if (t.length < 10 || /\s/.test(t)) return false;
  const vowels = (t.match(/[aeiouAEIOU]/g) || []).length;
  return vowels / t.length < 0.22;
}

/**
 * Domaines d'e-mail jetables / utilisés par les robots de prospection.
 * Ex. reçus : xxx1234@probox.my.id, xxx9973@lemail.my.id → tout le domaine ".my.id" est bloqué.
 * Pour en bloquer un nouveau, ajoutez simplement la fin de l'adresse dans cette liste.
 */
const BLOCKED_DOMAINS = [
  ".my.id", "yopmail.com", "yopmail.fr", "mailinator.com", "guerrillamail.com", "10minutemail.com",
  "tempmail.com", "temp-mail.org", "trashmail.com", "sharklasers.com", "getnada.com", "dispostable.com",
];
const blockedEmail = (email: string) => {
  const e = email.toLowerCase();
  return BLOCKED_DOMAINS.some((d) => (d.startsWith(".") ? e.endsWith(d) : e.endsWith("@" + d) || e.endsWith("." + d)));
};

export async function POST(req: Request) {
  try {
    const { table, fields, subject, guard } = (await req.json()) as { table: string; fields: Record<string, string>; subject: string; guard?: { hp?: string; ts?: number } };
    if (!["contacts", "club_requests"].includes(table)) return NextResponse.json({ error: "bad_table" }, { status: 400 });

    // --- Anti-robots (on renvoie un faux succès pour ne pas informer le bot) ---
    // Les vrais formulaires du site envoient toujours `guard` : un envoi direct sans lui vient d'un robot.
    if (!guard || typeof guard.ts !== "number") return NextResponse.json({ ok: true, spam: true });
    if (guard.hp && guard.hp.trim() !== "") return NextResponse.json({ ok: true, spam: true });
    if (Date.now() - Number(guard.ts) < 3000) return NextResponse.json({ ok: true, spam: true });

    const email = (fields.email || "").trim();
    const message = (fields.message || "").trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return NextResponse.json({ ok: false, error: "invalid_email" });
    if (message.length < 10) return NextResponse.json({ ok: false, error: "too_short" });
    if (looksRandom(message) || looksRandom(fields.name || "") || looksRandom(fields.club || "")) return NextResponse.json({ ok: true, spam: true });
    if (blockedEmail(email)) return NextResponse.json({ ok: true, spam: true });
    // Un seul lien suffit : les fausses demandes « tarif de gros » finissent toutes par un lien
    // (dropshare.online, je-partage.online…). Un vrai client n'a pas besoin d'en mettre.
    const allText = Object.entries(fields).filter(([k]) => k !== "email").map(([, v]) => v).join(" ");
    if (/https?:\/\/|www\.|\b[a-z0-9-]+\.(online|site|xyz|top|click|link|shop|store)\b/i.test(allText)) return NextResponse.json({ ok: true, spam: true });

    // 1) Enregistrement en base
    const { error: dbErr } = await supabase.from(table).insert(fields);

    // 2) E-mail via Resend
    const key = process.env.RESEND_API_KEY;
    if (key) {
      const from = process.env.RESEND_FROM || "Recycl'ace <onboarding@resend.dev>";
      const rows = Object.entries(fields)
        .map(([k, v]) => `<tr><td style="padding:6px 10px;border-bottom:1px solid #eee;font-weight:600">${LABELS[k] || k}</td><td style="padding:6px 10px;border-bottom:1px solid #eee">${String(v || "").replace(/</g, "&lt;")}</td></tr>`)
        .join("");
      const html = `<div style="font-family:Arial,sans-serif;max-width:600px;color:#13302A"><h2 style="color:#1F4A38">${subject}</h2><table style="width:100%;border-collapse:collapse">${rows}</table><p style="font-size:12px;color:#888;margin-top:16px">Message reçu depuis le site recyclace.com</p></div>`;
      try {
        await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from, to: ["recyclace@gmail.com"], reply_to: fields.email || undefined, subject, html }),
        });
      } catch (e) { console.error("[contact] resend échec", e); }
    }
    return NextResponse.json({ ok: !dbErr, demo: !key });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || "error" }, { status: 500 });
  }
}
