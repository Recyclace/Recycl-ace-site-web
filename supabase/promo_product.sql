-- Codes promo : réduction limitée à un équipement + offre « 2e unité » (déjà appliqué sur Supabase le 2026-12-05).
alter table public.promo_codes
  add column if not exists product_id text,
  add column if not exists second_unit boolean not null default false;
comment on column public.promo_codes.product_id is 'Si renseigné : la réduction ne porte que sur cet équipement (id catalogue ou uuid custom_products).';
comment on column public.promo_codes.second_unit is 'Si vrai : réduction sur UNE seule unité, la 2e du même équipement (1 achetée = 1 réduite, pas plus).';

-- Type « 1 acheté = 1 offert » (bogo) autorisé (appliqué sur Supabase le 2026-12-05).
alter table public.promo_codes drop constraint if exists promo_codes_kind_check;
alter table public.promo_codes add constraint promo_codes_kind_check check (kind = any (array['percent','amount','free_shipping','bogo']));

-- Type « 1 acheté = 1 autre équipement offert » (gift) : ex. 1 Ace Gourde achetée = 1 Ace Vibe offert (appliqué sur Supabase le 2026-12-07).
alter table public.promo_codes add column if not exists gift_product_id text;
comment on column public.promo_codes.gift_product_id is 'Type gift : équipement offert (id catalogue ou uuid custom_products) pour l''achat de product_id.';
alter table public.promo_codes drop constraint if exists promo_codes_kind_check;
alter table public.promo_codes add constraint promo_codes_kind_check check (kind = any (array['percent','amount','free_shipping','bogo','gift']));
