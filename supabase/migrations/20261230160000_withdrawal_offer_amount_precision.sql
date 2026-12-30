alter table public.admin_withdrawal_offers
  alter column amount type numeric(14,4) using amount::numeric(14,4),
  alter column min_amount type numeric(14,4) using min_amount::numeric(14,4),
  alter column max_amount type numeric(14,4) using max_amount::numeric(14,4);
