-- Admin withdrawal offers: the wallet the player gives when accepting, and the payment reference the admin saves when marking paid.
alter table public.admin_withdrawal_offers
  add column if not exists wallet text check (wallet is null or char_length(wallet) <= 120),
  add column if not exists payment_ref text check (payment_ref is null or char_length(payment_ref) <= 200);
notify pgrst, 'reload schema';
