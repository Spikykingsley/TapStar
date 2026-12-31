-- Aviator (Lucky Pilot) space: its own players, coin balances, crash rounds, bets, used ads and TON withdrawals.
-- Run this once in Supabase → SQL Editor. Safe to run again.

create table if not exists public.aviator_players (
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
create index if not exists aviator_players_updated_idx on public.aviator_players (updated_at desc);

create table if not exists public.aviator_withdrawals (
  id bigserial primary key,
  tg_id bigint not null references public.aviator_players (tg_id),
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
create index if not exists aviator_withdrawals_status_idx on public.aviator_withdrawals (status, created_at desc);
create index if not exists aviator_withdrawals_player_idx on public.aviator_withdrawals (tg_id, created_at desc);

-- Each confirmed ad can pay for one play only.
create table if not exists public.aviator_ad_uses (
  ref text primary key,
  tg_id bigint not null,
  game text not null default '',
  created_at timestamptz not null default now()
);

-- Aviator coins bought with TON. The memo is the payment comment that links a TON payment to its order.
create table if not exists public.aviator_deposits (
  memo text primary key,
  tg_id bigint not null,
  ton numeric not null check (ton > 0),
  coins numeric not null check (coins > 0),
  status text not null default 'pending' check (status in ('pending', 'paid')),
  tx_hash text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists aviator_deposits_player_idx on public.aviator_deposits (tg_id, created_at desc);
create index if not exists aviator_deposits_status_idx on public.aviator_deposits (status, created_at desc);
alter table public.aviator_deposits enable row level security;
grant all on public.aviator_deposits to service_role;

alter table public.aviator_players enable row level security;
alter table public.aviator_withdrawals enable row level security;
alter table public.aviator_ad_uses enable row level security;
grant all on public.aviator_players, public.aviator_withdrawals, public.aviator_ad_uses to service_role;
grant usage, select on sequence public.aviator_withdrawals_id_seq to service_role;

-- Ask for a withdrawal: takes the coins off the balance and saves the request in one step.
create or replace function public.aviator_request_withdrawal(_tg bigint, _coins numeric, _ton numeric, _wallet text)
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
  if exists (select 1 from public.aviator_withdrawals where tg_id = _tg and status in ('pending', 'paying')) then
    raise exception 'You already have a withdrawal waiting for approval.';
  end if;
  update public.aviator_players
     set coins = coins - _coins,
         total_withdrawn = total_withdrawn + _coins,
         version = version + 1,
         updated_at = now()
   where tg_id = _tg and coins >= _coins
  returning username, first_name into _u, _f;
  if not found then
    raise exception 'You don''t have enough coins for this withdrawal.';
  end if;
  insert into public.aviator_withdrawals (tg_id, username, first_name, coins, ton, wallet)
  values (_tg, coalesce(_u, ''), coalesce(_f, ''), _coins, _ton, left(trim(_wallet), 100))
  returning id into _id;
  return _id;
end;
$$;

-- Reject a withdrawal and give the coins back.
create or replace function public.aviator_reject_withdrawal(_id bigint, _note text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  _tg bigint;
  _coins numeric;
begin
  update public.aviator_withdrawals
     set status = 'rejected', note = left(coalesce(_note, ''), 300), resolved_at = now()
   where id = _id and status = 'pending'
  returning tg_id, coins into _tg, _coins;
  if not found then return false; end if;
  update public.aviator_players
     set coins = coins + _coins,
         total_withdrawn = greatest(0, total_withdrawn - _coins),
         version = version + 1,
         updated_at = now()
   where tg_id = _tg;
  return true;
end;
$$;

-- A TON payment arrived: mark the order paid and add its coins in one step, only once.
create or replace function public.aviator_credit_deposit(_memo text, _tx text)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  _tg bigint;
  _coins numeric;
begin
  update public.aviator_deposits
     set status = 'paid', tx_hash = nullif(left(coalesce(_tx, ''), 200), ''), paid_at = now()
   where memo = _memo and status = 'pending'
  returning tg_id, coins into _tg, _coins;
  if not found then return 0; end if;
  update public.aviator_players
     set coins = coins + _coins, version = version + 1, updated_at = now()
   where tg_id = _tg;
  return _coins;
end;
$$;

-- Numbers for the admin.
create or replace function public.aviator_stats()
returns json
language sql
security definer
set search_path = public
as $$
  select json_build_object(
    'players', (select count(*) from public.aviator_players),
    'active_today', (select count(*) from public.aviator_players where updated_at > now() - interval '24 hours'),
    'coins_held', (select coalesce(sum(coins), 0) from public.aviator_players),
    'pending', (select count(*) from public.aviator_withdrawals where status in ('pending', 'paying')),
    'pending_ton', (select coalesce(sum(ton), 0) from public.aviator_withdrawals where status in ('pending', 'paying')),
    'paid_ton', (select coalesce(sum(ton), 0) from public.aviator_withdrawals where status = 'paid'),
    'ads_today', (select count(*) from public.aviator_ad_uses where created_at > now() - interval '24 hours'),
    'deposit_ton', (select coalesce(sum(ton), 0) from public.aviator_deposits where status = 'paid'),
    'deposits_today', (select coalesce(sum(ton), 0) from public.aviator_deposits where status = 'paid' and paid_at > now() - interval '24 hours'),
    'top_staked', (select coalesce(sum((state->'top'->>'staked')::numeric), 0) from public.aviator_players),
    'top_won', (select coalesce(sum((state->'top'->>'won')::numeric), 0) from public.aviator_players)
  );
$$;

revoke all on function public.aviator_request_withdrawal(bigint, numeric, numeric, text) from public, anon, authenticated;
revoke all on function public.aviator_reject_withdrawal(bigint, text) from public, anon, authenticated;
revoke all on function public.aviator_stats() from public, anon, authenticated;
revoke all on function public.aviator_credit_deposit(text, text) from public, anon, authenticated;
grant execute on function public.aviator_credit_deposit(text, text) to service_role;
grant execute on function public.aviator_request_withdrawal(bigint, numeric, numeric, text) to service_role;
grant execute on function public.aviator_reject_withdrawal(bigint, text) to service_role;
grant execute on function public.aviator_stats() to service_role;

-- ---------- Invite friends ----------
-- Who invited each player, and every referral reward paid. Each reward has a unique ref,
-- so it can never be paid twice.
alter table public.aviator_players add column if not exists referred_by bigint;
alter table public.aviator_players add column if not exists referred_at timestamptz;
create index if not exists aviator_players_referred_by_idx on public.aviator_players (referred_by, created_at desc);

create table if not exists public.aviator_referral_earnings (
  ref text primary key,
  tg_id bigint not null,
  friend bigint not null,
  kind text not null check (kind in ('joined', 'active', 'topup')),
  coins numeric not null check (coins > 0),
  created_at timestamptz not null default now()
);
create index if not exists aviator_referral_earnings_player_idx on public.aviator_referral_earnings (tg_id, created_at desc);
alter table public.aviator_referral_earnings enable row level security;
grant all on public.aviator_referral_earnings to service_role;

-- A new player opened an invite link: remember the inviter and give the friend their bonus, once.
create or replace function public.aviator_referral_join(_friend bigint, _inviter bigint, _bonus numeric)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
begin
  if _friend is null or _inviter is null or _friend = _inviter then return 0; end if;
  if not exists (select 1 from public.aviator_players where tg_id = _inviter) then return 0; end if;
  update public.aviator_players
     set referred_by = _inviter, referred_at = now(), version = version + 1
   where tg_id = _friend and referred_by is null and created_at > now() - interval '1 hour';
  if not found then return 0; end if;
  if coalesce(_bonus, 0) <= 0 then return 0; end if;
  insert into public.aviator_referral_earnings (ref, tg_id, friend, kind, coins)
  values ('joined:' || _friend, _friend, _inviter, 'joined', _bonus)
  on conflict (ref) do nothing;
  if not found then return 0; end if;
  update public.aviator_players
     set coins = coins + _bonus, total_won = total_won + _bonus, version = version + 1
   where tg_id = _friend;
  return _bonus;
end;
$$;

-- A friend reached the plays the admin set: pay their inviter, once per friend.
create or replace function public.aviator_referral_active(_friend bigint, _coins numeric)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  _inviter bigint;
begin
  if coalesce(_coins, 0) <= 0 then return 0; end if;
  select referred_by into _inviter from public.aviator_players where tg_id = _friend;
  if _inviter is null then return 0; end if;
  insert into public.aviator_referral_earnings (ref, tg_id, friend, kind, coins)
  values ('active:' || _friend, _inviter, _friend, 'active', _coins)
  on conflict (ref) do nothing;
  if not found then return 0; end if;
  update public.aviator_players
     set coins = coins + _coins, total_won = total_won + _coins, version = version + 1
   where tg_id = _inviter;
  return _coins;
end;
$$;

-- A friend's TON top-up was paid: give their inviter the admin's share, once per top-up.
create or replace function public.aviator_referral_topup(_memo text, _pct numeric)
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
  select tg_id, coins into _friend, _bought from public.aviator_deposits where memo = _memo and status = 'paid';
  if _friend is null then return 0; end if;
  select referred_by into _inviter from public.aviator_players where tg_id = _friend;
  if _inviter is null then return 0; end if;
  _share := floor(_bought * least(_pct, 50) / 100);
  if _share <= 0 then return 0; end if;
  insert into public.aviator_referral_earnings (ref, tg_id, friend, kind, coins)
  values ('topup:' || _memo, _inviter, _friend, 'topup', _share)
  on conflict (ref) do nothing;
  if not found then return 0; end if;
  update public.aviator_players
     set coins = coins + _share, total_won = total_won + _share, version = version + 1
   where tg_id = _inviter;
  return _share;
end;
$$;

-- Referral numbers for the admin.
create or replace function public.aviator_referral_stats()
returns json
language sql
security definer
set search_path = public
as $$
  select json_build_object(
    'invited', (select count(*) from public.aviator_players where referred_by is not null),
    'active', (select count(*) from public.aviator_referral_earnings where kind = 'active'),
    'paid_coins', (select coalesce(sum(coins), 0) from public.aviator_referral_earnings),
    'topup_coins', (select coalesce(sum(coins), 0) from public.aviator_referral_earnings where kind = 'topup')
  );
$$;

revoke all on function public.aviator_referral_join(bigint, bigint, numeric) from public, anon, authenticated;
revoke all on function public.aviator_referral_active(bigint, numeric) from public, anon, authenticated;
revoke all on function public.aviator_referral_topup(text, numeric) from public, anon, authenticated;
revoke all on function public.aviator_referral_stats() from public, anon, authenticated;
grant execute on function public.aviator_referral_join(bigint, bigint, numeric) to service_role;
grant execute on function public.aviator_referral_active(bigint, numeric) to service_role;
grant execute on function public.aviator_referral_topup(text, numeric) to service_role;
grant execute on function public.aviator_referral_stats() to service_role;

-- ---------- TapStar additions ----------

-- TapStar Aviator settings (set in Admin → Aviator).
create table if not exists public.aviator_settings (
  id boolean primary key default true check (id),
  config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
insert into public.aviator_settings (id) values (true) on conflict (id) do nothing;

-- Monetag ad sessions opened for Aviator players.
create table if not exists public.aviator_ad_sessions (
  ymid text primary key,
  telegram_id bigint not null,
  must_click boolean not null default false,
  purpose text not null default 'aviator',
  created_at timestamptz not null default now()
);
create index if not exists aviator_ad_sessions_created_idx on public.aviator_ad_sessions (created_at desc);

-- Only the server (service role) can read or change Aviator data.
alter table public.aviator_settings enable row level security;
alter table public.aviator_ad_sessions enable row level security;
revoke all on public.aviator_settings, public.aviator_ad_sessions, public.aviator_players, public.aviator_withdrawals,
  public.aviator_ad_uses, public.aviator_deposits, public.aviator_referral_earnings from anon, authenticated;
grant all on public.aviator_settings, public.aviator_ad_sessions to service_role;

-- Selected TapStar Aviator players may choose the name shown on their payout proof.
-- The server checks the permission before storing the chosen display name.
alter table public.aviator_players
  add column if not exists allow_withdrawal_name_change boolean not null default false;

alter table public.aviator_withdrawals
  add column if not exists proof_name text;

create or replace function public.aviator_request_withdrawal(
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
  if exists (select 1 from public.aviator_withdrawals where tg_id = _tg and status in ('pending', 'paying')) then
    raise exception 'You already have a withdrawal waiting for approval.';
  end if;
  select allow_withdrawal_name_change into _allowed
    from public.aviator_players where tg_id = _tg;
  if not found then
    raise exception 'Player not found';
  end if;
  if coalesce(_allowed, false) then
    _proof := nullif(left(trim(coalesce(_display_name, '')), 60), '');
  else
    _proof := null;
  end if;
  update public.aviator_players
     set coins = coins - _coins,
         total_withdrawn = total_withdrawn + _coins,
         version = version + 1,
         updated_at = now()
   where tg_id = _tg and coins >= _coins
  returning username, first_name into _u, _f;
  if not found then
    raise exception 'You don''t have enough coins for this withdrawal.';
  end if;
  insert into public.aviator_withdrawals (tg_id, username, first_name, coins, ton, wallet, proof_name)
  values (_tg, coalesce(_u, ''), coalesce(_f, ''), _coins, _ton, left(trim(_wallet), 100), _proof)
  returning id into _id;
  return _id;
end;
$$;

revoke all on function public.aviator_request_withdrawal(bigint, numeric, numeric, text, text) from public, anon, authenticated;
grant execute on function public.aviator_request_withdrawal(bigint, numeric, numeric, text, text) to service_role;

-- Allow only admin-selected Aviator players to submit another withdrawal while
-- previous requests are still pending or paying. Everyone else keeps the
-- original one-pending-withdrawal rule.
alter table public.aviator_players
  add column if not exists allow_multiple_withdrawals boolean not null default false;

create or replace function public.aviator_request_withdrawal(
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
    from public.aviator_players
   where tg_id = _tg;
  if not found then
    raise exception 'Player not found';
  end if;

  if not _multi and exists (
    select 1 from public.aviator_withdrawals
     where tg_id = _tg and status in ('pending', 'paying')
  ) then
    raise exception 'You already have a withdrawal waiting for approval.';
  end if;

  if _allowed then
    _proof := nullif(left(trim(coalesce(_display_name, '')), 60), '');
  else
    _proof := null;
  end if;

  update public.aviator_players
     set coins = coins - _coins,
         total_withdrawn = total_withdrawn + _coins,
         version = version + 1,
         updated_at = now()
   where tg_id = _tg and coins >= _coins
  returning username, first_name into _u, _f;
  if not found then
    raise exception 'You don''t have enough coins for this withdrawal.';
  end if;

  insert into public.aviator_withdrawals (tg_id, username, first_name, coins, ton, wallet, proof_name)
  values (_tg, coalesce(_u, ''), coalesce(_f, ''), _coins, _ton, left(trim(_wallet), 100), _proof)
  returning id into _id;
  return _id;
end;
$$;

revoke all on function public.aviator_request_withdrawal(bigint, numeric, numeric, text, text) from public, anon, authenticated;
grant execute on function public.aviator_request_withdrawal(bigint, numeric, numeric, text, text) to service_role;


-- ============================================================
-- Crash game: shared rounds, bets, free bets, cashback and coin rain
-- ============================================================

create table if not exists public.aviator_rounds (
  id bigserial primary key,
  seed text not null,
  hash text not null,
  crash numeric(12,2) not null check (crash >= 1),
  payout_pct numeric not null default 97,
  start_at timestamptz not null,
  fly_at timestamptz not null,
  crash_at timestamptz not null,
  settled boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists aviator_rounds_crash_idx on public.aviator_rounds (crash_at desc);
create index if not exists aviator_rounds_unsettled_idx on public.aviator_rounds (id) where not settled;

create table if not exists public.aviator_bets (
  id bigserial primary key,
  round_id bigint not null references public.aviator_rounds (id),
  tg_id bigint not null references public.aviator_players (tg_id),
  slot smallint not null check (slot in (1, 2)),
  stake numeric not null check (stake > 0),
  free boolean not null default false,
  auto_cashout numeric(12,2) check (auto_cashout is null or auto_cashout >= 1.01),
  cashout_mult numeric(12,2),
  win numeric not null default 0,
  created_at timestamptz not null default now(),
  unique (round_id, tg_id, slot)
);
create index if not exists aviator_bets_tg_idx on public.aviator_bets (tg_id, id desc);
create index if not exists aviator_bets_created_idx on public.aviator_bets (created_at desc);
create index if not exists aviator_bets_free_idx on public.aviator_bets (tg_id, created_at) where free;

create table if not exists public.aviator_cashback_claims (
  tg_id bigint not null references public.aviator_players (tg_id),
  week date not null,
  coins numeric not null,
  created_at timestamptz not null default now(),
  primary key (tg_id, week)
);

create table if not exists public.aviator_rains (
  id bigserial primary key,
  coins_each numeric not null check (coins_each > 0),
  total integer not null check (total > 0),
  left_count integer not null check (left_count >= 0),
  ends_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists public.aviator_rain_claims (
  rain_id bigint not null references public.aviator_rains (id),
  tg_id bigint not null references public.aviator_players (tg_id),
  coins numeric not null,
  created_at timestamptz not null default now(),
  primary key (rain_id, tg_id)
);

alter table public.aviator_rounds enable row level security;
alter table public.aviator_bets enable row level security;
alter table public.aviator_cashback_claims enable row level security;
alter table public.aviator_rains enable row level security;
alter table public.aviator_rain_claims enable row level security;
revoke all on public.aviator_rounds, public.aviator_bets, public.aviator_cashback_claims, public.aviator_rains, public.aviator_rain_claims from anon, authenticated;
grant all on public.aviator_rounds, public.aviator_bets, public.aviator_cashback_claims, public.aviator_rains, public.aviator_rain_claims to service_role;
grant usage, select on all sequences in schema public to service_role;

-- The multiplier after `secs` seconds of flight (the app uses the same formula).
create or replace function public.aviator_mult_at(secs double precision)
returns numeric language sql immutable as $$
  select floor(exp(0.07 * greatest(secs, 0)) * 100) / 100.0
$$;

-- Masked player name for public lists.
create or replace function public.aviator_mask(_first text, _user text)
returns text language sql immutable as $$
  select case
    when coalesce(nullif(_first, ''), nullif(_user, '')) is null then 'Pilot'
    else left(coalesce(nullif(_first, ''), _user), 3) || '***'
  end
$$;

-- Pays out auto cash-outs of every round that has crashed and is not settled yet.
create or replace function public.aviator_settle_due()
returns void language plpgsql security definer set search_path = public as $$
declare r record; b record; w numeric;
begin
  for r in select * from aviator_rounds where not settled and crash_at <= now() order by id for update skip locked loop
    for b in select * from aviator_bets where round_id = r.id and cashout_mult is null and auto_cashout is not null and auto_cashout <= r.crash for update loop
      w := floor(b.stake * b.auto_cashout);
      if b.free then w := greatest(w - b.stake, 0); end if;
      update aviator_bets set cashout_mult = b.auto_cashout, win = w where id = b.id;
      update aviator_players set coins = coins + w, total_won = total_won + w, version = version + 1, updated_at = now() where tg_id = b.tg_id;
    end loop;
    update aviator_rounds set settled = true where id = r.id;
  end loop;
end $$;

-- Everything the game screen needs in one call. Starts the next round when the last one is over.
-- The server passes a fresh secret seed, its hash and the crash point worked out from it; they are only used
-- when a new round starts. Crash point and seed of a round stay hidden until it has crashed.
create or replace function public.aviator_live(
  _tg bigint, _seed text, _hash text, _crash numeric, _payout numeric, _bet_s numeric, _pause_s numeric
) returns jsonb language plpgsql security definer set search_path = public as $$
declare cur aviator_rounds; st timestamptz; fly timestamptz; out jsonb; nowts timestamptz := now();
begin
  perform aviator_settle_due();
  select * into cur from aviator_rounds order by id desc limit 1;
  if cur.id is null or nowts >= cur.crash_at + make_interval(secs => _pause_s) then
    perform pg_advisory_xact_lock(4419001);
    select * into cur from aviator_rounds order by id desc limit 1;
    if cur.id is null or nowts >= cur.crash_at + make_interval(secs => _pause_s) then
      st := nowts;
      fly := st + make_interval(secs => _bet_s);
      insert into aviator_rounds (seed, hash, crash, payout_pct, start_at, fly_at, crash_at)
      values (_seed, _hash, greatest(_crash, 1), _payout, st, fly, fly + make_interval(secs => ln(greatest(_crash, 1)) / 0.07))
      returning * into cur;
    end if;
  end if;

  select jsonb_build_object(
    'now', floor(extract(epoch from nowts) * 1000),
    'round', jsonb_build_object(
      'id', cur.id, 'hash', cur.hash,
      'startAt', floor(extract(epoch from cur.start_at) * 1000),
      'flyAt', floor(extract(epoch from cur.fly_at) * 1000),
      'crashed', nowts >= cur.crash_at,
      'crash', case when nowts >= cur.crash_at then cur.crash end,
      'crashAt', case when nowts >= cur.crash_at then floor(extract(epoch from cur.crash_at) * 1000) end,
      'seed', case when nowts >= cur.crash_at then cur.seed end,
      'nextAt', case when nowts >= cur.crash_at then floor(extract(epoch from cur.crash_at + make_interval(secs => _pause_s)) * 1000) end
    ),
    'history', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'crash', h.crash) order by h.id desc)
      from (select id, crash from aviator_rounds where crash_at <= nowts order by id desc limit 25) h), '[]'::jsonb),
    'bets', coalesce((select jsonb_agg(jsonb_build_object('name', aviator_mask(p.first_name, p.username), 'stake', b.stake,
        'mult', b.cashout_mult, 'win', b.win, 'free', b.free) order by b.win desc, b.stake desc)
      from aviator_bets b join aviator_players p on p.tg_id = b.tg_id where b.round_id = cur.id), '[]'::jsonb),
    'mine', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'slot', b.slot, 'stake', b.stake, 'free', b.free,
        'auto', b.auto_cashout, 'mult', b.cashout_mult, 'win', b.win) order by b.slot)
      from aviator_bets b where b.round_id = cur.id and b.tg_id = _tg), '[]'::jsonb),
    'coins', (select coins from aviator_players where tg_id = _tg),
    'freeUsed', exists (select 1 from aviator_bets where tg_id = _tg and free and created_at >= date_trunc('day', nowts at time zone 'utc') at time zone 'utc'),
    'rain', (select jsonb_build_object('id', r.id, 'coinsEach', r.coins_each, 'left', r.left_count,
        'endsAt', floor(extract(epoch from r.ends_at) * 1000),
        'caught', exists (select 1 from aviator_rain_claims c where c.rain_id = r.id and c.tg_id = _tg))
      from aviator_rains r where r.ends_at > nowts and r.left_count > 0 order by r.id desc limit 1)
  ) into out;
  return out;
end $$;

-- Places a bet on the round that is taking bets. Free bets: one a day (UTC), slot 1 only, the stake is not taken.
create or replace function public.aviator_place_bet(
  _tg bigint, _round bigint, _slot smallint, _stake numeric, _auto numeric, _free boolean, _min numeric, _max numeric, _free_coins numeric
) returns jsonb language plpgsql security definer set search_path = public as $$
declare r aviator_rounds; bal numeric; bid bigint; stake numeric := floor(_stake);
begin
  select * into r from aviator_rounds where id = _round;
  if r.id is null then raise exception 'This round is over. Please try again.'; end if;
  if now() >= r.fly_at then raise exception 'Bets for this round are closed.'; end if;
  if _slot not in (1, 2) then raise exception 'Unknown bet slot.'; end if;
  if _auto is not null and _auto < 1.01 then raise exception 'Auto cash-out must be at least 1.01x.'; end if;
  if _free then
    if _slot <> 1 then raise exception 'The free bet only works on Bet 1.'; end if;
    perform pg_advisory_xact_lock(4419002, (_tg % 2147483647)::int);
    if exists (select 1 from aviator_bets where tg_id = _tg and free and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc') then
      raise exception 'You already used today''s free bet.';
    end if;
    stake := floor(_free_coins);
    if stake <= 0 then raise exception 'Free bets are off.'; end if;
  else
    if stake < _min then raise exception 'The smallest bet is % coins.', _min; end if;
    if _max > 0 and stake > _max then raise exception 'The biggest bet is % coins.', _max; end if;
    update aviator_players set coins = coins - stake, version = version + 1, updated_at = now()
      where tg_id = _tg and coins >= stake returning coins into bal;
    if bal is null then raise exception 'Not enough coins for this bet.'; end if;
  end if;
  begin
    insert into aviator_bets (round_id, tg_id, slot, stake, free, auto_cashout)
    values (_round, _tg, _slot, stake, _free, _auto) returning id into bid;
  exception when unique_violation then
    raise exception 'You already have a bet in this slot.';
  end;
  return jsonb_build_object('id', bid, 'coins', (select coins from aviator_players where tg_id = _tg));
end $$;

-- Takes back a bet before the plane takes off.
create or replace function public.aviator_cancel_bet(_tg bigint, _bet bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b aviator_bets; r aviator_rounds;
begin
  select * into b from aviator_bets where id = _bet and tg_id = _tg for update;
  if b.id is null then raise exception 'Bet not found.'; end if;
  select * into r from aviator_rounds where id = b.round_id;
  if now() >= r.fly_at then raise exception 'The plane already took off.'; end if;
  delete from aviator_bets where id = b.id;
  if not b.free then
    update aviator_players set coins = coins + b.stake, version = version + 1, updated_at = now() where tg_id = _tg;
  end if;
  return jsonb_build_object('coins', (select coins from aviator_players where tg_id = _tg));
end $$;

-- Cashes a bet out at the multiplier the plane is at right now (database clock).
create or replace function public.aviator_cashout(_tg bigint, _bet bigint, _max_win numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b aviator_bets; r aviator_rounds; m numeric; w numeric; nowts timestamptz := now();
begin
  select * into b from aviator_bets where id = _bet and tg_id = _tg for update;
  if b.id is null then raise exception 'Bet not found.'; end if;
  if b.cashout_mult is not null then raise exception 'This bet is already cashed out.'; end if;
  select * into r from aviator_rounds where id = b.round_id;
  if nowts < r.fly_at then raise exception 'The plane has not taken off yet.'; end if;
  m := aviator_mult_at(extract(epoch from nowts - r.fly_at));
  if nowts >= r.crash_at or m > r.crash then raise exception 'Too late, the plane flew away at %x.', r.crash; end if;
  if m < 1 then m := 1; end if;
  w := floor(b.stake * m);
  if _max_win > 0 and w > _max_win then w := _max_win; end if;
  if b.free then w := greatest(w - b.stake, 0); end if;
  update aviator_bets set cashout_mult = m, win = w where id = b.id;
  update aviator_players set coins = coins + w, total_won = total_won + w, version = version + 1, updated_at = now() where tg_id = _tg;
  return jsonb_build_object('mult', m, 'win', w, 'coins', (select coins from aviator_players where tg_id = _tg));
end $$;

-- The player's last bets, with the crash point once the round is over.
create or replace function public.aviator_my_bets(_tg bigint, _limit int)
returns jsonb language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by (x->>'id')::bigint desc), '[]'::jsonb) from (
    select jsonb_build_object('id', b.id, 'round', b.round_id, 'slot', b.slot, 'stake', b.stake, 'free', b.free,
      'auto', b.auto_cashout, 'mult', b.cashout_mult, 'win', b.win,
      'crash', case when r.crash_at <= now() then r.crash end,
      'at', floor(extract(epoch from b.created_at) * 1000)) x
    from aviator_bets b join aviator_rounds r on r.id = b.round_id
    where b.tg_id = _tg order by b.id desc limit greatest(least(_limit, 100), 1)
  ) t
$$;

-- Biggest wins since a moment (today, this week).
create or replace function public.aviator_top(_since timestamptz, _limit int)
returns jsonb language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select jsonb_build_object('name', aviator_mask(p.first_name, p.username), 'stake', b.stake, 'mult', b.cashout_mult,
      'win', b.win, 'round', b.round_id, 'at', floor(extract(epoch from b.created_at) * 1000)) x
    from aviator_bets b join aviator_players p on p.tg_id = b.tg_id
    where b.created_at >= _since and b.cashout_mult is not null and b.win > 0
    order by b.win desc, b.cashout_mult desc limit greatest(least(_limit, 50), 1)
  ) t
$$;

-- A finished round for the fairness check.
create or replace function public.aviator_round_proof(_round bigint)
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object('id', id, 'hash', hash, 'payoutPct', payout_pct,
    'crash', case when crash_at <= now() then crash end, 'seed', case when crash_at <= now() then seed end)
  from aviator_rounds where id = _round
$$;

-- Weekly cashback: a share of last week's net loss (Monday to Sunday, UTC). Free bets don't count.
create or replace function public.aviator_cashback_info(_tg bigint, _pct numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare wk date := (date_trunc('week', now() at time zone 'utc') - interval '7 days')::date; loss numeric; got numeric;
begin
  select coalesce(sum(case when free then 0 else stake end) - sum(win), 0) into loss
  from aviator_bets where tg_id = _tg
    and created_at >= (wk::timestamp at time zone 'utc') and created_at < ((wk + 7)::timestamp at time zone 'utc');
  select coins into got from aviator_cashback_claims where tg_id = _tg and week = wk;
  return jsonb_build_object('week', wk, 'loss', greatest(loss, 0), 'coins', floor(greatest(loss, 0) * _pct / 100), 'claimed', got is not null);
end $$;

create or replace function public.aviator_claim_cashback(_tg bigint, _pct numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare info jsonb; c numeric;
begin
  perform pg_advisory_xact_lock(4419003, (_tg % 2147483647)::int);
  info := aviator_cashback_info(_tg, _pct);
  if (info->>'claimed')::boolean then raise exception 'You already claimed last week''s cashback.'; end if;
  c := (info->>'coins')::numeric;
  if c <= 0 then raise exception 'No cashback for last week.'; end if;
  insert into aviator_cashback_claims (tg_id, week, coins) values (_tg, (info->>'week')::date, c);
  update aviator_players set coins = coins + c, total_won = total_won + c, version = version + 1, updated_at = now() where tg_id = _tg;
  return jsonb_build_object('coins', c, 'balance', (select coins from aviator_players where tg_id = _tg));
end $$;

-- Coin rain: the admin drops coins for the first players who catch them.
create or replace function public.aviator_start_rain(_each numeric, _count int, _minutes int)
returns bigint language plpgsql security definer set search_path = public as $$
declare rid bigint;
begin
  if _each <= 0 or _count <= 0 or _minutes <= 0 then raise exception 'Fill in coins, players and minutes.'; end if;
  update aviator_rains set ends_at = now() where ends_at > now();
  insert into aviator_rains (coins_each, total, left_count, ends_at)
  values (floor(_each), _count, _count, now() + make_interval(mins => _minutes)) returning id into rid;
  return rid;
end $$;

create or replace function public.aviator_catch_rain(_tg bigint, _rain bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r aviator_rains;
begin
  select * into r from aviator_rains where id = _rain for update;
  if r.id is null or r.ends_at <= now() or r.left_count <= 0 then raise exception 'This coin rain is over.'; end if;
  begin
    insert into aviator_rain_claims (rain_id, tg_id, coins) values (r.id, _tg, r.coins_each);
  exception when unique_violation then
    raise exception 'You already caught this coin rain.';
  end;
  update aviator_rains set left_count = left_count - 1 where id = r.id;
  update aviator_players set coins = coins + r.coins_each, total_won = total_won + r.coins_each, version = version + 1, updated_at = now() where tg_id = _tg;
  return jsonb_build_object('coins', r.coins_each, 'balance', (select coins from aviator_players where tg_id = _tg));
end $$;

-- Admin numbers for the crash game.
create or replace function public.aviator_flight_stats()
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object(
    'rounds_today', (select count(*) from aviator_rounds where created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'),
    'bets_today', (select count(*) from aviator_bets where created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'),
    'staked_today', (select coalesce(sum(stake) filter (where not free), 0) from aviator_bets where created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'),
    'won_today', (select coalesce(sum(win), 0) from aviator_bets where created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'),
    'free_today', (select count(*) from aviator_bets where free and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'),
    'staked_all', (select coalesce(sum(stake) filter (where not free), 0) from aviator_bets),
    'won_all', (select coalesce(sum(win), 0) from aviator_bets),
    'cashback_paid', (select coalesce(sum(coins), 0) from aviator_cashback_claims),
    'rain_paid', (select coalesce(sum(coins), 0) from aviator_rain_claims)
  )
$$;

revoke all on function public.aviator_settle_due(), public.aviator_live(bigint, text, text, numeric, numeric, numeric, numeric),
  public.aviator_place_bet(bigint, bigint, smallint, numeric, numeric, boolean, numeric, numeric, numeric),
  public.aviator_cancel_bet(bigint, bigint), public.aviator_cashout(bigint, bigint, numeric),
  public.aviator_my_bets(bigint, int), public.aviator_top(timestamptz, int), public.aviator_round_proof(bigint),
  public.aviator_cashback_info(bigint, numeric), public.aviator_claim_cashback(bigint, numeric),
  public.aviator_start_rain(numeric, int, int), public.aviator_catch_rain(bigint, bigint), public.aviator_flight_stats()
  from public, anon, authenticated;
grant execute on function public.aviator_settle_due(), public.aviator_live(bigint, text, text, numeric, numeric, numeric, numeric),
  public.aviator_place_bet(bigint, bigint, smallint, numeric, numeric, boolean, numeric, numeric, numeric),
  public.aviator_cancel_bet(bigint, bigint), public.aviator_cashout(bigint, bigint, numeric),
  public.aviator_my_bets(bigint, int), public.aviator_top(timestamptz, int), public.aviator_round_proof(bigint),
  public.aviator_cashback_info(bigint, numeric), public.aviator_claim_cashback(bigint, numeric),
  public.aviator_start_rain(numeric, int, int), public.aviator_catch_rain(bigint, bigint), public.aviator_flight_stats()
  to service_role;
