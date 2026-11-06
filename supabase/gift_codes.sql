-- ============================================================
--  Codes cadeau à usage unique : 1 Ace Gourde offerte + livraison offerte
--  (déjà appliqué sur le projet Supabase le 06/11/2026)
--  Les codes eux-mêmes ne sont PAS dans ce fichier (dépôt GitHub public).
-- ============================================================
create table if not exists public.gift_codes (
  code        text primary key check (code = lower(code) and length(code) between 4 and 40),
  product_id  text not null default 'ace-gourde',
  note        text,                         -- ex. 'lot-1', 'test'
  used_at     timestamptz,                  -- NULL = code encore disponible
  order_id    uuid references public.orders(id) on delete set null,
  created_at  timestamptz not null default now()
);
alter table public.gift_codes enable row level security;
revoke all on public.gift_codes from anon, authenticated;   -- accès serveur (service_role) uniquement

-- Ajouter des codes :
--   insert into public.gift_codes (code, note) values ('abcdef1234','lot-2');
-- Voir les codes utilisés :
--   select g.code, g.used_at, o.order_number, o.email from public.gift_codes g left join public.orders o on o.id = g.order_id where g.used_at is not null;
-- Réactiver un code (ex. le code de test) :
--   update public.gift_codes set used_at = null, order_id = null where code = 'fgggffh548';
