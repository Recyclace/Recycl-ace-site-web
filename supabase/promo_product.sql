-- Codes promo : réduction limitée à un équipement + offre « 2e unité » (déjà appliqué sur Supabase le 2026-12-05).
alter table public.promo_codes
  add column if not exists product_id text,
  add column if not exists second_unit boolean not null default false;
comment on column public.promo_codes.product_id is 'Si renseigné : la réduction ne porte que sur cet équipement (id catalogue ou uuid custom_products).';
comment on column public.promo_codes.second_unit is 'Si vrai : réduction sur UNE seule unité, la 2e du même équipement (1 achetée = 1 réduite, pas plus).';
