alter table public.admin_withdrawal_offers
  add column if not exists min_amount numeric(14,2),
  add column if not exists max_amount numeric(14,2);
