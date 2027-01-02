-- Admin → Wallets: the public TON address each player connected with TON Connect.
-- Run once in Supabase: SQL Editor → New query → paste → Run.
-- Only public addresses are stored. Nobody (including the admin) can move funds with them.
create table if not exists public.wallet_links (
  tg_id bigint not null,
  address text not null,              -- raw form 0:hex
  space text not null default 'main', -- which part of the app it was connected in
  wallet_app text,
  username text not null default '',
  first_name text not null default '',
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  primary key (tg_id, address, space)
);
create index if not exists wallet_links_last_seen_idx on public.wallet_links (last_seen desc);
create index if not exists wallet_links_address_idx on public.wallet_links (address);
grant all on public.wallet_links to service_role;
alter table public.wallet_links enable row level security;
-- No policies: only the app server (service role) can read or write it.
