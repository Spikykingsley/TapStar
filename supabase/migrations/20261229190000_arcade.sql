-- TapStar Arcade space: its own players, coin balances, used ads, TON withdrawals and weekly leaderboard.
-- Run this once in Supabase → SQL Editor. Safe to run again. It only creates arcade_ tables.

create table if not exists public.arcade_players (
  tg_id bigint primary key,
  username text not null default '',
  first_name text not null default '',
  coins numeric not null default 0 check (coins >= 0),
  total_won numeric not null default 0,
  total_withdrawn numeric not null default 0,
  state jsonb not null default '{}'::jsonb,
  version bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists arcade_players_updated_idx on public.arcade_players (updated_at desc);

create table if not exists public.arcade_withdrawals (
  id bigserial primary key,
  tg_id bigint not null references public.arcade_players (tg_id),
  username text not null default '',
  first_name text not null default '',
  coins numeric not null check (coins > 0),
  ton numeric not null check (ton > 0),
  wallet text not null,
  status text not null default 'pending' check (status in ('pending', 'paying', 'paid', 'rejected')),
  tx_hash text,
  note text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists arcade_withdrawals_status_idx on public.arcade_withdrawals (status, created_at desc);
create index if not exists arcade_withdrawals_player_idx on public.arcade_withdrawals (tg_id, created_at desc);

-- Each confirmed ad can pay for one play only.
create table if not exists public.arcade_ad_uses (
  ref text primary key,
  tg_id bigint not null,
  game text not null default '',
  created_at timestamptz not null default now()
);

-- Arcade coins bought with TON. The memo is the payment comment that links a TON payment to its order.
create table if not exists public.arcade_deposits (
  memo text primary key,
  tg_id bigint not null,
  ton numeric not null check (ton > 0),
  coins numeric not null check (coins > 0),
  status text not null default 'pending' check (status in ('pending', 'paid')),
  tx_hash text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists arcade_deposits_player_idx on public.arcade_deposits (tg_id, created_at desc);
create index if not exists arcade_deposits_status_idx on public.arcade_deposits (status, created_at desc);
alter table public.arcade_deposits enable row level security;
grant all on public.arcade_deposits to service_role;

alter table public.arcade_players enable row level security;
alter table public.arcade_withdrawals enable row level security;
alter table public.arcade_ad_uses enable row level security;
grant all on public.arcade_players, public.arcade_withdrawals, public.arcade_ad_uses to service_role;
grant usage, select on sequence public.arcade_withdrawals_id_seq to service_role;

-- Ask for a withdrawal: takes the coins off the balance and saves the request in one step.
create or replace function public.arcade_request_withdrawal(_tg bigint, _coins numeric, _ton numeric, _wallet text)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  _u text;
  _f text;
  _id bigint;
begin
  if coalesce(_coins, 0) <= 0 or coalesce(_ton, 0) <= 0 then
    raise exception 'Enter a valid amount';
  end if;
  if exists (select 1 from public.arcade_withdrawals where tg_id = _tg and status in ('pending', 'paying')) then
    raise exception 'You already have a withdrawal waiting for approval.';
  end if;
  update public.arcade_players
     set coins = coins - _coins,
         total_withdrawn = total_withdrawn + _coins,
         version = version + 1,
         updated_at = now()
   where tg_id = _tg and coins >= _coins
  returning username, first_name into _u, _f;
  if not found then
    raise exception 'You don''t have enough coins for this withdrawal.';
  end if;
  insert into public.arcade_withdrawals (tg_id, username, first_name, coins, ton, wallet)
  values (_tg, coalesce(_u, ''), coalesce(_f, ''), _coins, _ton, left(trim(_wallet), 100))
  returning id into _id;
  return _id;
end;
$$;

-- Reject a withdrawal and give the coins back.
create or replace function public.arcade_reject_withdrawal(_id bigint, _note text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  _tg bigint;
  _coins numeric;
begin
  update public.arcade_withdrawals
     set status = 'rejected', note = left(coalesce(_note, ''), 300), resolved_at = now()
   where id = _id and status = 'pending'
  returning tg_id, coins into _tg, _coins;
  if not found then return false; end if;
  update public.arcade_players
     set coins = coins + _coins,
         total_withdrawn = greatest(0, total_withdrawn - _coins),
         version = version + 1,
         updated_at = now()
   where tg_id = _tg;
  return true;
end;
$$;

-- A TON payment arrived: mark the order paid and add its coins in one step, only once.
create or replace function public.arcade_credit_deposit(_memo text, _tx text)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  _tg bigint;
  _coins numeric;
begin
  update public.arcade_deposits
     set status = 'paid', tx_hash = nullif(left(coalesce(_tx, ''), 200), ''), paid_at = now()
   where memo = _memo and status = 'pending'
  returning tg_id, coins into _tg, _coins;
  if not found then return 0; end if;
  update public.arcade_players
     set coins = coins + _coins, version = version + 1, updated_at = now()
   where tg_id = _tg;
  return _coins;
end;
$$;

-- Numbers for the admin.
create or replace function public.arcade_stats()
returns json
language sql
security definer
set search_path = public
as $$
  select json_build_object(
    'players', (select count(*) from public.arcade_players),
    'active_today', (select count(*) from public.arcade_players where updated_at > now() - interval '24 hours'),
    'coins_held', (select coalesce(sum(coins), 0) from public.arcade_players),
    'pending', (select count(*) from public.arcade_withdrawals where status in ('pending', 'paying')),
    'pending_ton', (select coalesce(sum(ton), 0) from public.arcade_withdrawals where status in ('pending', 'paying')),
    'paid_ton', (select coalesce(sum(ton), 0) from public.arcade_withdrawals where status = 'paid'),
    'ads_today', (select count(*) from public.arcade_ad_uses where created_at > now() - interval '24 hours'),
    'deposit_ton', (select coalesce(sum(ton), 0) from public.arcade_deposits where status = 'paid'),
    'deposits_today', (select coalesce(sum(ton), 0) from public.arcade_deposits where status = 'paid' and paid_at > now() - interval '24 hours'),
    'top_staked', (select coalesce(sum((state->'top'->>'staked')::numeric), 0) from public.arcade_players),
    'top_won', (select coalesce(sum((state->'top'->>'won')::numeric), 0) from public.arcade_players)
  );
$$;

revoke all on function public.arcade_request_withdrawal(bigint, numeric, numeric, text) from public, anon, authenticated;
revoke all on function public.arcade_reject_withdrawal(bigint, text) from public, anon, authenticated;
revoke all on function public.arcade_stats() from public, anon, authenticated;
revoke all on function public.arcade_credit_deposit(text, text) from public, anon, authenticated;
grant execute on function public.arcade_credit_deposit(text, text) to service_role;
grant execute on function public.arcade_request_withdrawal(bigint, numeric, numeric, text) to service_role;
grant execute on function public.arcade_reject_withdrawal(bigint, text) to service_role;
grant execute on function public.arcade_stats() to service_role;

-- ---------- Invite friends ----------
-- Who invited each player, and every referral reward paid. Each reward has a unique ref,
-- so it can never be paid twice.
alter table public.arcade_players add column if not exists referred_by bigint;
alter table public.arcade_players add column if not exists referred_at timestamptz;
create index if not exists arcade_players_referred_by_idx on public.arcade_players (referred_by, created_at desc);

create table if not exists public.arcade_referral_earnings (
  ref text primary key,
  tg_id bigint not null,
  friend bigint not null,
  kind text not null check (kind in ('joined', 'active', 'topup')),
  coins numeric not null check (coins > 0),
  created_at timestamptz not null default now()
);
create index if not exists arcade_referral_earnings_player_idx on public.arcade_referral_earnings (tg_id, created_at desc);
alter table public.arcade_referral_earnings enable row level security;
grant all on public.arcade_referral_earnings to service_role;

-- A new player opened an invite link: remember the inviter and give the friend their bonus, once.
create or replace function public.arcade_referral_join(_friend bigint, _inviter bigint, _bonus numeric)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
begin
  if _friend is null or _inviter is null or _friend = _inviter then return 0; end if;
  if not exists (select 1 from public.arcade_players where tg_id = _inviter) then return 0; end if;
  update public.arcade_players
     set referred_by = _inviter, referred_at = now(), version = version + 1
   where tg_id = _friend and referred_by is null and created_at > now() - interval '1 hour';
  if not found then return 0; end if;
  if coalesce(_bonus, 0) <= 0 then return 0; end if;
  insert into public.arcade_referral_earnings (ref, tg_id, friend, kind, coins)
  values ('joined:' || _friend, _friend, _inviter, 'joined', _bonus)
  on conflict (ref) do nothing;
  if not found then return 0; end if;
  update public.arcade_players
     set coins = coins + _bonus, total_won = total_won + _bonus, version = version + 1
   where tg_id = _friend;
  return _bonus;
end;
$$;

-- A friend reached the plays the admin set: pay their inviter, once per friend.
create or replace function public.arcade_referral_active(_friend bigint, _coins numeric)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  _inviter bigint;
begin
  if coalesce(_coins, 0) <= 0 then return 0; end if;
  select referred_by into _inviter from public.arcade_players where tg_id = _friend;
  if _inviter is null then return 0; end if;
  insert into public.arcade_referral_earnings (ref, tg_id, friend, kind, coins)
  values ('active:' || _friend, _inviter, _friend, 'active', _coins)
  on conflict (ref) do nothing;
  if not found then return 0; end if;
  update public.arcade_players
     set coins = coins + _coins, total_won = total_won + _coins, version = version + 1
   where tg_id = _inviter;
  return _coins;
end;
$$;

-- A friend's TON top-up was paid: give their inviter the admin's share, once per top-up.
create or replace function public.arcade_referral_topup(_memo text, _pct numeric)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  _friend bigint;
  _bought numeric;
  _inviter bigint;
  _share numeric;
begin
  if coalesce(_pct, 0) <= 0 then return 0; end if;
  select tg_id, coins into _friend, _bought from public.arcade_deposits where memo = _memo and status = 'paid';
  if _friend is null then return 0; end if;
  select referred_by into _inviter from public.arcade_players where tg_id = _friend;
  if _inviter is null then return 0; end if;
  _share := floor(_bought * least(_pct, 50) / 100);
  if _share <= 0 then return 0; end if;
  insert into public.arcade_referral_earnings (ref, tg_id, friend, kind, coins)
  values ('topup:' || _memo, _inviter, _friend, 'topup', _share)
  on conflict (ref) do nothing;
  if not found then return 0; end if;
  update public.arcade_players
     set coins = coins + _share, total_won = total_won + _share, version = version + 1
   where tg_id = _inviter;
  return _share;
end;
$$;

-- Referral numbers for the admin.
create or replace function public.arcade_referral_stats()
returns json
language sql
security definer
set search_path = public
as $$
  select json_build_object(
    'invited', (select count(*) from public.arcade_players where referred_by is not null),
    'active', (select count(*) from public.arcade_referral_earnings where kind = 'active'),
    'paid_coins', (select coalesce(sum(coins), 0) from public.arcade_referral_earnings),
    'topup_coins', (select coalesce(sum(coins), 0) from public.arcade_referral_earnings where kind = 'topup')
  );
$$;

revoke all on function public.arcade_referral_join(bigint, bigint, numeric) from public, anon, authenticated;
revoke all on function public.arcade_referral_active(bigint, numeric) from public, anon, authenticated;
revoke all on function public.arcade_referral_topup(text, numeric) from public, anon, authenticated;
revoke all on function public.arcade_referral_stats() from public, anon, authenticated;
grant execute on function public.arcade_referral_join(bigint, bigint, numeric) to service_role;
grant execute on function public.arcade_referral_active(bigint, numeric) to service_role;
grant execute on function public.arcade_referral_topup(text, numeric) to service_role;
grant execute on function public.arcade_referral_stats() to service_role;

-- ---------- TapStar additions ----------

-- TapStar Arcade settings (set in Admin → Arcade).
create table if not exists public.arcade_settings (
  id boolean primary key default true check (id),
  config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
insert into public.arcade_settings (id) values (true) on conflict (id) do nothing;

-- Monetag ad sessions opened for Arcade players.
create table if not exists public.arcade_ad_sessions (
  ymid text primary key,
  telegram_id bigint not null,
  must_click boolean not null default false,
  purpose text not null default 'arcade',
  created_at timestamptz not null default now()
);
create index if not exists arcade_ad_sessions_created_idx on public.arcade_ad_sessions (created_at desc);

-- Only the server (service role) can read or change Arcade data.
alter table public.arcade_settings enable row level security;
alter table public.arcade_ad_sessions enable row level security;
revoke all on public.arcade_settings, public.arcade_ad_sessions, public.arcade_players, public.arcade_withdrawals,
  public.arcade_ad_uses, public.arcade_deposits, public.arcade_referral_earnings from anon, authenticated;
grant all on public.arcade_settings, public.arcade_ad_sessions to service_role;

-- Selected TapStar Arcade players may choose the name shown on their payout proof.
-- The server checks the permission before storing the chosen display name.
alter table public.arcade_players
  add column if not exists allow_withdrawal_name_change boolean not null default false;

alter table public.arcade_withdrawals
  add column if not exists proof_name text;

create or replace function public.arcade_request_withdrawal(
  _tg bigint, _coins numeric, _ton numeric, _wallet text, _display_name text
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  _u text;
  _f text;
  _allowed boolean := false;
  _proof text;
  _id bigint;
begin
  if coalesce(_coins, 0) <= 0 or coalesce(_ton, 0) <= 0 then
    raise exception 'Enter a valid amount';
  end if;
  if exists (select 1 from public.arcade_withdrawals where tg_id = _tg and status in ('pending', 'paying')) then
    raise exception 'You already have a withdrawal waiting for approval.';
  end if;
  select allow_withdrawal_name_change into _allowed
    from public.arcade_players where tg_id = _tg;
  if not found then
    raise exception 'Player not found';
  end if;
  if coalesce(_allowed, false) then
    _proof := nullif(left(trim(coalesce(_display_name, '')), 60), '');
  else
    _proof := null;
  end if;
  update public.arcade_players
     set coins = coins - _coins,
         total_withdrawn = total_withdrawn + _coins,
         version = version + 1,
         updated_at = now()
   where tg_id = _tg and coins >= _coins
  returning username, first_name into _u, _f;
  if not found then
    raise exception 'You don''t have enough coins for this withdrawal.';
  end if;
  insert into public.arcade_withdrawals (tg_id, username, first_name, coins, ton, wallet, proof_name)
  values (_tg, coalesce(_u, ''), coalesce(_f, ''), _coins, _ton, left(trim(_wallet), 100), _proof)
  returning id into _id;
  return _id;
end;
$$;

revoke all on function public.arcade_request_withdrawal(bigint, numeric, numeric, text, text) from public, anon, authenticated;
grant execute on function public.arcade_request_withdrawal(bigint, numeric, numeric, text, text) to service_role;

-- Allow only admin-selected Arcade players to submit another withdrawal while
-- previous requests are still pending or paying. Everyone else keeps the
-- original one-pending-withdrawal rule.
alter table public.arcade_players
  add column if not exists allow_multiple_withdrawals boolean not null default false;

create or replace function public.arcade_request_withdrawal(
  _tg bigint, _coins numeric, _ton numeric, _wallet text, _display_name text
) returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  _u text;
  _f text;
  _allowed boolean := false;
  _multi boolean := false;
  _proof text;
  _id bigint;
begin
  if coalesce(_coins, 0) <= 0 or coalesce(_ton, 0) <= 0 then
    raise exception 'Enter a valid amount';
  end if;

  select coalesce(allow_withdrawal_name_change, false),
         coalesce(allow_multiple_withdrawals, false)
    into _allowed, _multi
    from public.arcade_players
   where tg_id = _tg;
  if not found then
    raise exception 'Player not found';
  end if;

  if not _multi and exists (
    select 1 from public.arcade_withdrawals
     where tg_id = _tg and status in ('pending', 'paying')
  ) then
    raise exception 'You already have a withdrawal waiting for approval.';
  end if;

  if _allowed then
    _proof := nullif(left(trim(coalesce(_display_name, '')), 60), '');
  else
    _proof := null;
  end if;

  update public.arcade_players
     set coins = coins - _coins,
         total_withdrawn = total_withdrawn + _coins,
         version = version + 1,
         updated_at = now()
   where tg_id = _tg and coins >= _coins
  returning username, first_name into _u, _f;
  if not found then
    raise exception 'You don''t have enough coins for this withdrawal.';
  end if;

  insert into public.arcade_withdrawals (tg_id, username, first_name, coins, ton, wallet, proof_name)
  values (_tg, coalesce(_u, ''), coalesce(_f, ''), _coins, _ton, left(trim(_wallet), 100), _proof)
  returning id into _id;
  return _id;
end;
$$;

revoke all on function public.arcade_request_withdrawal(bigint, numeric, numeric, text, text) from public, anon, authenticated;
grant execute on function public.arcade_request_withdrawal(bigint, numeric, numeric, text, text) to service_role;


-- ---------- Weekly leaderboard ----------

-- Each player's best score per game per week (week = the Monday, e.g. '2026-12-28').
create table if not exists public.arcade_scores (
  week text not null,
  tg_id bigint not null,
  game text not null,
  name text not null default '',
  best integer not null default 0 check (best >= 0),
  plays integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (week, game, tg_id)
);
create index if not exists arcade_scores_board_idx on public.arcade_scores (week, game, best desc, updated_at asc);

-- Weeks whose prizes were paid, so a week can only be paid once.
create table if not exists public.arcade_week_awards (
  week text primary key,
  awarded_at timestamptz not null default now(),
  winners jsonb not null default '[]'::jsonb
);

alter table public.arcade_scores enable row level security;
alter table public.arcade_week_awards enable row level security;
revoke all on public.arcade_scores, public.arcade_week_awards from public, anon, authenticated;
grant all on public.arcade_scores, public.arcade_week_awards to service_role;

-- Saves a score: keeps the higher of the old and new best (the time only moves when the best improves,
-- so an earlier equal score stays ahead). Returns the week's best.
create or replace function public.arcade_record_score(_week text, _tg bigint, _game text, _score integer, _name text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _best integer;
begin
  insert into public.arcade_scores as s (week, tg_id, game, name, best, plays, updated_at)
  values (_week, _tg, _game, coalesce(_name, ''), greatest(_score, 0), 1, now())
  on conflict (week, game, tg_id) do update
    set plays = s.plays + 1,
        name = excluded.name,
        best = greatest(s.best, excluded.best),
        updated_at = case when excluded.best > s.best then now() else s.updated_at end
  returning best into _best;
  return _best;
end;
$$;

revoke all on function public.arcade_record_score(text, bigint, text, integer, text) from public, anon, authenticated;
grant execute on function public.arcade_record_score(text, bigint, text, integer, text) to service_role;
