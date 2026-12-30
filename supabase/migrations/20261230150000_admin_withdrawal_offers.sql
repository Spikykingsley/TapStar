create table if not exists public.admin_withdrawal_offers (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null,
  telegram_id bigint not null,
  app_scope text not null check (app_scope in ('main','arcade','casino','spin','all')),
  display_username text not null check (char_length(display_username) between 3 and 32),
  amount numeric(14,2) not null check (amount > 0),
  currency text not null check (currency in ('TON','STARS')),
  status text not null default 'pending' check (status in ('pending','accepted','rejected','paid')),
  created_by bigint not null,
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  paid_at timestamptz
);
create index if not exists admin_withdrawal_offers_user_idx on public.admin_withdrawal_offers (telegram_id, app_scope, created_at desc);
create index if not exists admin_withdrawal_offers_status_idx on public.admin_withdrawal_offers (status, created_at desc);
alter table public.admin_withdrawal_offers enable row level security;
revoke all on public.admin_withdrawal_offers from anon, authenticated;
grant all on public.admin_withdrawal_offers to service_role;