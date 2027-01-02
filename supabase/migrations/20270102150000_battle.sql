-- TapStar Battle space: its own players, TON balances, top-ups, withdrawals, referrals, ads and tasks,
-- plus the two live games, PvP Battle and Ice vs Fire.
-- Run this once in Supabase → SQL Editor. Safe to run again.

create table if not exists public.battle_players (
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
create index if not exists battle_players_updated_idx on public.battle_players (updated_at desc);

create table if not exists public.battle_withdrawals (
  id bigserial primary key,
  tg_id bigint not null references public.battle_players (tg_id),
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
create index if not exists battle_withdrawals_status_idx on public.battle_withdrawals (status, created_at desc);
create index if not exists battle_withdrawals_player_idx on public.battle_withdrawals (tg_id, created_at desc);

-- Each confirmed ad can pay for one play only.
create table if not exists public.battle_ad_uses (
  ref text primary key,
  tg_id bigint not null,
  game text not null default '',
  created_at timestamptz not null default now()
);

-- Battle coins bought with TON. The memo is the payment comment that links a TON payment to its order.
create table if not exists public.battle_deposits (
  memo text primary key,
  tg_id bigint not null,
  ton numeric not null check (ton > 0),
  coins numeric not null check (coins > 0),
  status text not null default 'pending' check (status in ('pending', 'paid')),
  tx_hash text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists battle_deposits_player_idx on public.battle_deposits (tg_id, created_at desc);
create index if not exists battle_deposits_status_idx on public.battle_deposits (status, created_at desc);
alter table public.battle_deposits enable row level security;
grant all on public.battle_deposits to service_role;

alter table public.battle_players enable row level security;
alter table public.battle_withdrawals enable row level security;
alter table public.battle_ad_uses enable row level security;
grant all on public.battle_players, public.battle_withdrawals, public.battle_ad_uses to service_role;
grant usage, select on sequence public.battle_withdrawals_id_seq to service_role;

-- Ask for a withdrawal: takes the coins off the balance and saves the request in one step.
create or replace function public.battle_request_withdrawal(_tg bigint, _coins numeric, _ton numeric, _wallet text)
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
  if exists (select 1 from public.battle_withdrawals where tg_id = _tg and status in ('pending', 'paying')) then
    raise exception 'You already have a withdrawal waiting for approval.';
  end if;
  update public.battle_players
     set coins = coins - _coins,
         total_withdrawn = total_withdrawn + _coins,
         version = version + 1,
         updated_at = now()
   where tg_id = _tg and coins >= _coins
  returning username, first_name into _u, _f;
  if not found then
    raise exception 'You don''t have enough coins for this withdrawal.';
  end if;
  insert into public.battle_withdrawals (tg_id, username, first_name, coins, ton, wallet)
  values (_tg, coalesce(_u, ''), coalesce(_f, ''), _coins, _ton, left(trim(_wallet), 100))
  returning id into _id;
  return _id;
end;
$$;

-- Reject a withdrawal and give the coins back.
create or replace function public.battle_reject_withdrawal(_id bigint, _note text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  _tg bigint;
  _coins numeric;
begin
  update public.battle_withdrawals
     set status = 'rejected', note = left(coalesce(_note, ''), 300), resolved_at = now()
   where id = _id and status = 'pending'
  returning tg_id, coins into _tg, _coins;
  if not found then return false; end if;
  update public.battle_players
     set coins = coins + _coins,
         total_withdrawn = greatest(0, total_withdrawn - _coins),
         version = version + 1,
         updated_at = now()
   where tg_id = _tg;
  return true;
end;
$$;

-- A TON payment arrived: mark the order paid and add its coins in one step, only once.
create or replace function public.battle_credit_deposit(_memo text, _tx text)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  _tg bigint;
  _coins numeric;
begin
  update public.battle_deposits
     set status = 'paid', tx_hash = nullif(left(coalesce(_tx, ''), 200), ''), paid_at = now()
   where memo = _memo and status = 'pending'
  returning tg_id, coins into _tg, _coins;
  if not found then return 0; end if;
  update public.battle_players
     set coins = coins + _coins, version = version + 1, updated_at = now()
   where tg_id = _tg;
  return _coins;
end;
$$;

-- Numbers for the admin.
create or replace function public.battle_stats()
returns json
language sql
security definer
set search_path = public
as $$
  select json_build_object(
    'players', (select count(*) from public.battle_players),
    'active_today', (select count(*) from public.battle_players where updated_at > now() - interval '24 hours'),
    'coins_held', (select coalesce(sum(coins), 0) from public.battle_players),
    'pending', (select count(*) from public.battle_withdrawals where status in ('pending', 'paying')),
    'pending_ton', (select coalesce(sum(ton), 0) from public.battle_withdrawals where status in ('pending', 'paying')),
    'paid_ton', (select coalesce(sum(ton), 0) from public.battle_withdrawals where status = 'paid'),
    'ads_today', (select count(*) from public.battle_ad_uses where created_at > now() - interval '24 hours'),
    'deposit_ton', (select coalesce(sum(ton), 0) from public.battle_deposits where status = 'paid'),
    'deposits_today', (select coalesce(sum(ton), 0) from public.battle_deposits where status = 'paid' and paid_at > now() - interval '24 hours'),
    'top_staked', (select coalesce(sum((state->'top'->>'staked')::numeric), 0) from public.battle_players),
    'top_won', (select coalesce(sum((state->'top'->>'won')::numeric), 0) from public.battle_players)
  );
$$;

revoke all on function public.battle_request_withdrawal(bigint, numeric, numeric, text) from public, anon, authenticated;
revoke all on function public.battle_reject_withdrawal(bigint, text) from public, anon, authenticated;
revoke all on function public.battle_stats() from public, anon, authenticated;
revoke all on function public.battle_credit_deposit(text, text) from public, anon, authenticated;
grant execute on function public.battle_credit_deposit(text, text) to service_role;
grant execute on function public.battle_request_withdrawal(bigint, numeric, numeric, text) to service_role;
grant execute on function public.battle_reject_withdrawal(bigint, text) to service_role;
grant execute on function public.battle_stats() to service_role;

-- ---------- Invite friends ----------
-- Who invited each player, and every referral reward paid. Each reward has a unique ref,
-- so it can never be paid twice.
alter table public.battle_players add column if not exists referred_by bigint;
alter table public.battle_players add column if not exists referred_at timestamptz;
create index if not exists battle_players_referred_by_idx on public.battle_players (referred_by, created_at desc);

create table if not exists public.battle_referral_earnings (
  ref text primary key,
  tg_id bigint not null,
  friend bigint not null,
  kind text not null check (kind in ('joined', 'active', 'topup')),
  coins numeric not null check (coins > 0),
  created_at timestamptz not null default now()
);
create index if not exists battle_referral_earnings_player_idx on public.battle_referral_earnings (tg_id, created_at desc);
alter table public.battle_referral_earnings enable row level security;
grant all on public.battle_referral_earnings to service_role;

-- A new player opened an invite link: remember the inviter and give the friend their bonus, once.
create or replace function public.battle_referral_join(_friend bigint, _inviter bigint, _bonus numeric)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
begin
  if _friend is null or _inviter is null or _friend = _inviter then return 0; end if;
  if not exists (select 1 from public.battle_players where tg_id = _inviter) then return 0; end if;
  update public.battle_players
     set referred_by = _inviter, referred_at = now(), version = version + 1
   where tg_id = _friend and referred_by is null and created_at > now() - interval '1 hour';
  if not found then return 0; end if;
  if coalesce(_bonus, 0) <= 0 then return 0; end if;
  insert into public.battle_referral_earnings (ref, tg_id, friend, kind, coins)
  values ('joined:' || _friend, _friend, _inviter, 'joined', _bonus)
  on conflict (ref) do nothing;
  if not found then return 0; end if;
  update public.battle_players
     set coins = coins + _bonus, total_won = total_won + _bonus, version = version + 1
   where tg_id = _friend;
  return _bonus;
end;
$$;

-- A friend reached the plays the admin set: pay their inviter, once per friend.
create or replace function public.battle_referral_active(_friend bigint, _coins numeric)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  _inviter bigint;
begin
  if coalesce(_coins, 0) <= 0 then return 0; end if;
  select referred_by into _inviter from public.battle_players where tg_id = _friend;
  if _inviter is null then return 0; end if;
  insert into public.battle_referral_earnings (ref, tg_id, friend, kind, coins)
  values ('active:' || _friend, _inviter, _friend, 'active', _coins)
  on conflict (ref) do nothing;
  if not found then return 0; end if;
  update public.battle_players
     set coins = coins + _coins, total_won = total_won + _coins, version = version + 1
   where tg_id = _inviter;
  return _coins;
end;
$$;

-- A friend's TON top-up was paid: give their inviter the admin's share, once per top-up.
create or replace function public.battle_referral_topup(_memo text, _pct numeric)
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
  select tg_id, coins into _friend, _bought from public.battle_deposits where memo = _memo and status = 'paid';
  if _friend is null then return 0; end if;
  select referred_by into _inviter from public.battle_players where tg_id = _friend;
  if _inviter is null then return 0; end if;
  _share := floor(_bought * least(_pct, 50) / 100);
  if _share <= 0 then return 0; end if;
  insert into public.battle_referral_earnings (ref, tg_id, friend, kind, coins)
  values ('topup:' || _memo, _inviter, _friend, 'topup', _share)
  on conflict (ref) do nothing;
  if not found then return 0; end if;
  update public.battle_players
     set coins = coins + _share, total_won = total_won + _share, version = version + 1
   where tg_id = _inviter;
  return _share;
end;
$$;

-- Referral numbers for the admin.
create or replace function public.battle_referral_stats()
returns json
language sql
security definer
set search_path = public
as $$
  select json_build_object(
    'invited', (select count(*) from public.battle_players where referred_by is not null),
    'active', (select count(*) from public.battle_referral_earnings where kind = 'active'),
    'paid_coins', (select coalesce(sum(coins), 0) from public.battle_referral_earnings),
    'topup_coins', (select coalesce(sum(coins), 0) from public.battle_referral_earnings where kind = 'topup')
  );
$$;

revoke all on function public.battle_referral_join(bigint, bigint, numeric) from public, anon, authenticated;
revoke all on function public.battle_referral_active(bigint, numeric) from public, anon, authenticated;
revoke all on function public.battle_referral_topup(text, numeric) from public, anon, authenticated;
revoke all on function public.battle_referral_stats() from public, anon, authenticated;
grant execute on function public.battle_referral_join(bigint, bigint, numeric) to service_role;
grant execute on function public.battle_referral_active(bigint, numeric) to service_role;
grant execute on function public.battle_referral_topup(text, numeric) to service_role;
grant execute on function public.battle_referral_stats() to service_role;

-- ---------- TapStar additions ----------

-- TapStar Battle settings (set in Admin → Battle).
create table if not exists public.battle_settings (
  id boolean primary key default true check (id),
  config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
insert into public.battle_settings (id) values (true) on conflict (id) do nothing;

-- Monetag ad sessions opened for Battle players.
create table if not exists public.battle_ad_sessions (
  ymid text primary key,
  telegram_id bigint not null,
  must_click boolean not null default false,
  purpose text not null default 'battle',
  created_at timestamptz not null default now()
);
create index if not exists battle_ad_sessions_created_idx on public.battle_ad_sessions (created_at desc);

-- Only the server (service role) can read or change Battle data.
alter table public.battle_settings enable row level security;
alter table public.battle_ad_sessions enable row level security;
revoke all on public.battle_settings, public.battle_ad_sessions, public.battle_players, public.battle_withdrawals,
  public.battle_ad_uses, public.battle_deposits, public.battle_referral_earnings from anon, authenticated;
grant all on public.battle_settings, public.battle_ad_sessions to service_role;

-- Selected TapStar Battle players may choose the name shown on their payout proof.
-- The server checks the permission before storing the chosen display name.
alter table public.battle_players
  add column if not exists allow_withdrawal_name_change boolean not null default false;

alter table public.battle_withdrawals
  add column if not exists proof_name text;

create or replace function public.battle_request_withdrawal(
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
  if exists (select 1 from public.battle_withdrawals where tg_id = _tg and status in ('pending', 'paying')) then
    raise exception 'You already have a withdrawal waiting for approval.';
  end if;
  select allow_withdrawal_name_change into _allowed
    from public.battle_players where tg_id = _tg;
  if not found then
    raise exception 'Player not found';
  end if;
  if coalesce(_allowed, false) then
    _proof := nullif(left(trim(coalesce(_display_name, '')), 60), '');
  else
    _proof := null;
  end if;
  update public.battle_players
     set coins = coins - _coins,
         total_withdrawn = total_withdrawn + _coins,
         version = version + 1,
         updated_at = now()
   where tg_id = _tg and coins >= _coins
  returning username, first_name into _u, _f;
  if not found then
    raise exception 'You don''t have enough coins for this withdrawal.';
  end if;
  insert into public.battle_withdrawals (tg_id, username, first_name, coins, ton, wallet, proof_name)
  values (_tg, coalesce(_u, ''), coalesce(_f, ''), _coins, _ton, left(trim(_wallet), 100), _proof)
  returning id into _id;
  return _id;
end;
$$;

revoke all on function public.battle_request_withdrawal(bigint, numeric, numeric, text, text) from public, anon, authenticated;
grant execute on function public.battle_request_withdrawal(bigint, numeric, numeric, text, text) to service_role;

-- Allow only admin-selected Battle players to submit another withdrawal while
-- previous requests are still pending or paying. Everyone else keeps the
-- original one-pending-withdrawal rule.
alter table public.battle_players
  add column if not exists allow_multiple_withdrawals boolean not null default false;

create or replace function public.battle_request_withdrawal(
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
    from public.battle_players
   where tg_id = _tg;
  if not found then
    raise exception 'Player not found';
  end if;

  if not _multi and exists (
    select 1 from public.battle_withdrawals
     where tg_id = _tg and status in ('pending', 'paying')
  ) then
    raise exception 'You already have a withdrawal waiting for approval.';
  end if;

  if _allowed then
    _proof := nullif(left(trim(coalesce(_display_name, '')), 60), '');
  else
    _proof := null;
  end if;

  update public.battle_players
     set coins = coins - _coins,
         total_withdrawn = total_withdrawn + _coins,
         version = version + 1,
         updated_at = now()
   where tg_id = _tg and coins >= _coins
  returning username, first_name into _u, _f;
  if not found then
    raise exception 'You don''t have enough coins for this withdrawal.';
  end if;

  insert into public.battle_withdrawals (tg_id, username, first_name, coins, ton, wallet, proof_name)
  values (_tg, coalesce(_u, ''), coalesce(_f, ''), _coins, _ton, left(trim(_wallet), 100), _proof)
  returning id into _id;
  return _id;
end;
$$;

revoke all on function public.battle_request_withdrawal(bigint, numeric, numeric, text, text) from public, anon, authenticated;
grant execute on function public.battle_request_withdrawal(bigint, numeric, numeric, text, text) to service_role;



-- ============================================================
-- The two live games: PvP Battle and Ice vs Fire
-- ============================================================
-- Each round's result comes from a secret seed saved when the round starts. Players see its SHA-256 hash
-- from the start and the seed once the round is over, so they can check it:
-- ticket = first 13 hex digits of HMAC-SHA256(key = seed, message = 'tapstar-battle') / 16^13.
-- PvP: the entries are lined up in the order they joined; the winner is the entry that covers ticket × pool.
-- Ice vs Fire: Ice wins when ticket < Ice's share of the pool, else Fire.
-- Bots (tg_id below 0) play with the house's money; their stakes are never taken from a player.

create table if not exists public.battle_rounds (
  id bigserial primary key,
  game text not null check (game in ('pvp', 'icefire')),
  seed text not null,
  hash text not null,
  ticket double precision not null check (ticket >= 0 and ticket < 1),
  fee_pct numeric not null default 0,
  count_at timestamptz,
  spin_at timestamptz,
  end_at timestamptz,
  settled boolean not null default false,
  is_void boolean not null default false,
  pool numeric not null default 0,
  fee numeric not null default 0,
  payout numeric not null default 0,
  winner_entry bigint,
  winner_tg bigint,
  winner_name text,
  winner_side text,
  created_at timestamptz not null default now()
);
create index if not exists battle_rounds_game_idx on public.battle_rounds (game, id desc);
create index if not exists battle_rounds_created_idx on public.battle_rounds (created_at desc);

create table if not exists public.battle_entries (
  id bigserial primary key,
  round_id bigint not null references public.battle_rounds (id),
  tg_id bigint not null,
  is_bot boolean not null default false,
  name text not null default '',
  side text not null check (side in ('pvp', 'ice', 'fire')),
  stake numeric not null check (stake > 0),
  win numeric not null default 0,
  created_at timestamptz not null default now(),
  unique (round_id, tg_id)
);
create index if not exists battle_entries_tg_idx on public.battle_entries (tg_id, id desc);
create index if not exists battle_entries_created_idx on public.battle_entries (created_at desc);

alter table public.battle_rounds enable row level security;
alter table public.battle_entries enable row level security;
revoke all on public.battle_rounds, public.battle_entries from anon, authenticated;
grant all on public.battle_rounds, public.battle_entries to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Masked player name for public lists.
create or replace function public.battle_mask(_first text, _user text)
returns text language sql immutable as $$
  select case
    when coalesce(nullif(_first, ''), nullif(_user, '')) is null then 'Player'
    else left(coalesce(nullif(_first, ''), _user), 3) || '***'
  end
$$;

-- A bot's stake: a random amount between the admin's smallest and biggest, rounded to 0.01 TON.
create or replace function public.battle_bot_stake(_cfg jsonb)
returns numeric language plpgsql volatile as $$
declare lo numeric := greatest(coalesce((_cfg->'bots'->>'minStake')::numeric, 1), 1);
  hi numeric := greatest(coalesce((_cfg->'bots'->>'maxStake')::numeric, 1), 1);
  step numeric := greatest(coalesce((_cfg->>'unit')::numeric, 1000000) / 100, 1);
  v numeric;
begin
  if hi < lo then hi := lo; end if;
  v := lo + floor(random() * (hi - lo + 1));
  v := floor(v / step) * step;
  return greatest(v, lo);
end $$;

-- Works out a round whose countdown is over and pays the winners. Call with the round locked.
create or replace function public.battle_settle(_id bigint, _cfg jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare r battle_rounds; e record; v_pool numeric; v_ice numeric; v_fire numeric; target numeric; cum numeric := 0;
  wid bigint; wtg bigint; wname text; wstake numeric; w numeric; feeamt numeric := 0; paid numeric := 0;
  wside text; wtot numeric; ltot numeric; people int;
begin
  select * into r from battle_rounds where id = _id;
  if r.id is null or r.settled or r.spin_at is null or now() < r.spin_at then return; end if;
  select coalesce(sum(stake), 0), coalesce(sum(stake) filter (where side = 'ice'), 0), coalesce(sum(stake) filter (where side = 'fire'), 0), count(*)
    into v_pool, v_ice, v_fire, people from battle_entries where round_id = r.id;

  -- Ice vs Fire: a side nobody took gets its bot now, when bots are on.
  if r.game = 'icefire' and v_pool > 0 and (v_ice = 0 or v_fire = 0) and coalesce((_cfg->'bots'->>'enabled')::boolean, false) then
    insert into battle_entries (round_id, tg_id, is_bot, name, side, stake)
    values (r.id, case when v_ice = 0 then -2 else -3 end, true, case when v_ice = 0 then 'Ice BOT' else 'Fire BOT' end,
      case when v_ice = 0 then 'ice' else 'fire' end, battle_bot_stake(_cfg))
    on conflict (round_id, tg_id) do nothing;
    select coalesce(sum(stake), 0), coalesce(sum(stake) filter (where side = 'ice'), 0), coalesce(sum(stake) filter (where side = 'fire'), 0), count(*)
      into v_pool, v_ice, v_fire, people from battle_entries where round_id = r.id;
  end if;

  -- Not enough players: everyone gets their stake back.
  if (r.game = 'pvp' and people < 2) or (r.game = 'icefire' and (v_ice = 0 or v_fire = 0)) then
    for e in select * from battle_entries where round_id = r.id loop
      update battle_entries set win = e.stake where id = e.id;
      if not e.is_bot then
        update battle_players set coins = coins + e.stake, version = version + 1, updated_at = now() where tg_id = e.tg_id;
      end if;
    end loop;
    update battle_rounds set settled = true, is_void = true, pool = v_pool,
      end_at = r.spin_at + make_interval(secs => coalesce((_cfg->>'pauseSeconds')::numeric, 5))
      where id = r.id;
    return;
  end if;

  if r.game = 'pvp' then
    target := r.ticket * v_pool;
    for e in select * from battle_entries where round_id = r.id order by id loop
      cum := cum + e.stake;
      if wid is null and cum > target then wid := e.id; wtg := e.tg_id; wname := e.name; wstake := e.stake; end if;
    end loop;
    if wid is null then
      select id, tg_id, name, stake into wid, wtg, wname, wstake from battle_entries where round_id = r.id order by id desc limit 1;
    end if;
    w := wstake + floor((v_pool - wstake) * (1 - r.fee_pct / 100));
    feeamt := v_pool - w;
    update battle_entries set win = w where id = wid;
    if wtg > 0 then
      update battle_players set coins = coins + w, total_won = total_won + w, version = version + 1, updated_at = now() where tg_id = wtg;
    end if;
    paid := w;
  else
    if r.ticket < v_ice / v_pool then wside := 'ice'; wtot := v_ice; ltot := v_fire; else wside := 'fire'; wtot := v_fire; ltot := v_ice; end if;
    for e in select * from battle_entries where round_id = r.id and side = wside loop
      w := e.stake + floor(e.stake * ltot * (1 - r.fee_pct / 100) / wtot);
      paid := paid + w;
      update battle_entries set win = w where id = e.id;
      if not e.is_bot then
        update battle_players set coins = coins + w, total_won = total_won + w, version = version + 1, updated_at = now() where tg_id = e.tg_id;
      end if;
    end loop;
    feeamt := v_pool - paid;
  end if;

  update battle_rounds set settled = true, pool = v_pool, fee = feeamt, payout = paid,
    winner_entry = wid, winner_tg = wtg, winner_name = wname, winner_side = wside,
    end_at = r.spin_at + make_interval(secs => coalesce((_cfg->>'animSeconds')::numeric, 6) + coalesce((_cfg->>'pauseSeconds')::numeric, 5))
    where id = r.id;
end $$;

-- Keeps a game moving: settles the round whose countdown is over, lets bots join, starts the next round.
create or replace function public.battle_tick(_game text, _seed text, _hash text, _ticket double precision, _cfg jsonb)
returns battle_rounds language plpgsql security definer set search_path = public as $$
declare cur battle_rounds; nowts timestamptz := now(); humans int; people int; first_at timestamptz; ice numeric; fire numeric;
  bots_on boolean := coalesce((_cfg->'bots'->>'enabled')::boolean, false);
  wait_s numeric := coalesce((_cfg->'bots'->>'waitSeconds')::numeric, 15);
  count_s numeric := coalesce((_cfg->>'countdownSeconds')::numeric, 15);
begin
  select * into cur from battle_rounds where game = _game order by id desc limit 1;
  if cur.id is not null and not cur.settled and cur.spin_at is not null and nowts >= cur.spin_at then
    select * into cur from battle_rounds where id = cur.id for update;
    perform battle_settle(cur.id, _cfg);
    select * into cur from battle_rounds where id = cur.id;
  end if;

  if cur.id is null or (cur.settled and nowts >= cur.end_at) then
    perform pg_advisory_xact_lock(4419101, case when _game = 'pvp' then 1 else 2 end);
    select * into cur from battle_rounds where game = _game order by id desc limit 1;
    if cur.id is null or (cur.settled and nowts >= cur.end_at) then
      insert into battle_rounds (game, seed, hash, ticket, fee_pct)
      values (_game, _seed, _hash, _ticket, coalesce((_cfg->>'feePct')::numeric, 0))
      returning * into cur;
    end if;
    return cur;
  end if;

  -- Bots join a round that real players are waiting in.
  if bots_on and not cur.settled and (cur.spin_at is null or nowts < cur.spin_at - interval '2 seconds') then
    select count(*) filter (where not is_bot), count(*), min(created_at) filter (where not is_bot),
      coalesce(sum(stake) filter (where side = 'ice'), 0), coalesce(sum(stake) filter (where side = 'fire'), 0)
      into humans, people, first_at, ice, fire from battle_entries where round_id = cur.id;
    if humans > 0 and nowts >= first_at + make_interval(secs => wait_s) then
      select * into cur from battle_rounds where id = cur.id for update;
      if _game = 'pvp' and people < 2 then
        insert into battle_entries (round_id, tg_id, is_bot, name, side, stake)
        values (cur.id, -1, true, 'PvP BOT', 'pvp', battle_bot_stake(_cfg)) on conflict (round_id, tg_id) do nothing;
      elsif _game = 'icefire' and (ice = 0 or fire = 0) then
        insert into battle_entries (round_id, tg_id, is_bot, name, side, stake)
        values (cur.id, case when ice = 0 then -2 else -3 end, true, case when ice = 0 then 'Ice BOT' else 'Fire BOT' end,
          case when ice = 0 then 'ice' else 'fire' end, battle_bot_stake(_cfg))
        on conflict (round_id, tg_id) do nothing;
      end if;
      if _game = 'pvp' and cur.spin_at is null and (select count(*) from battle_entries where round_id = cur.id) >= 2 then
        update battle_rounds set count_at = nowts, spin_at = nowts + make_interval(secs => count_s) where id = cur.id returning * into cur;
      end if;
    end if;
  end if;
  return cur;
end $$;

-- Everything one game's screen needs in one call.
create or replace function public.battle_live(_tg bigint, _game text, _seed text, _hash text, _ticket double precision, _cfg jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare cur battle_rounds; nowts timestamptz := now(); out jsonb; lastr battle_rounds; day0 timestamptz := date_trunc('day', now() at time zone 'utc') at time zone 'utc';
begin
  cur := battle_tick(_game, _seed, _hash, _ticket, _cfg);
  select * into lastr from battle_rounds where game = _game and settled and not is_void and id < cur.id order by id desc limit 1;
  select jsonb_build_object(
    'now', floor(extract(epoch from nowts) * 1000),
    'round', jsonb_build_object(
      'id', cur.id, 'game', cur.game, 'hash', cur.hash, 'feePct', cur.fee_pct,
      'countAt', case when cur.count_at is not null then floor(extract(epoch from cur.count_at) * 1000) end,
      'spinAt', case when cur.spin_at is not null then floor(extract(epoch from cur.spin_at) * 1000) end,
      'endAt', case when cur.end_at is not null then floor(extract(epoch from cur.end_at) * 1000) end,
      'settled', cur.settled, 'void', cur.is_void,
      'pool', (select coalesce(sum(stake), 0) from battle_entries where round_id = cur.id),
      'ice', (select coalesce(sum(stake), 0) from battle_entries where round_id = cur.id and side = 'ice'),
      'fire', (select coalesce(sum(stake), 0) from battle_entries where round_id = cur.id and side = 'fire'),
      'ticket', case when cur.settled then cur.ticket end,
      'seed', case when cur.settled then cur.seed end,
      'winnerName', cur.winner_name, 'winnerEntry', cur.winner_entry, 'winnerSide', cur.winner_side, 'payout', cur.payout
    ),
    'entries', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'side', e.side, 'stake', e.stake,
        'win', case when cur.settled then e.win else 0 end, 'bot', e.is_bot, 'mine', e.tg_id = _tg) order by e.id)
      from battle_entries e where e.round_id = cur.id), '[]'::jsonb),
    'coins', (select coins from battle_players where tg_id = _tg),
    'last', case when lastr.id is null then null else jsonb_build_object(
      'name', coalesce(lastr.winner_name, case lastr.winner_side when 'ice' then 'Ice' when 'fire' then 'Fire' end),
      'win', lastr.payout, 'side', lastr.winner_side,
      'chance', case when lastr.pool > 0 and lastr.winner_entry is not null then (select stake from battle_entries where id = lastr.winner_entry) / lastr.pool else null end) end,
    'topToday', (select jsonb_build_object('name', e.name, 'win', e.win, 'chance', case when r.pool > 0 then e.stake / r.pool else 0 end)
      from battle_entries e join battle_rounds r on r.id = e.round_id
      where r.game = _game and r.settled and not r.is_void and e.win > e.stake and e.created_at >= day0
      order by e.win desc limit 1),
    'history', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'side', h.winner_side, 'name', h.winner_name, 'pool', h.pool) order by h.id desc)
      from (select id, winner_side, winner_name, pool from battle_rounds where game = _game and settled and not is_void order by id desc limit 15) h), '[]'::jsonb)
  ) into out;
  return out;
end $$;

-- Joins the round that is taking players. Adding more to your own entry is allowed; in Ice vs Fire you stay on one side.
create or replace function public.battle_join(_tg bigint, _game text, _round bigint, _side text, _stake numeric, _cfg jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r battle_rounds; v_stake numeric := floor(_stake); bal numeric; have battle_entries; p battle_players; people int;
  minb numeric := coalesce((_cfg->>'minBet')::numeric, 1); maxb numeric := coalesce((_cfg->>'maxBet')::numeric, 0);
  count_s numeric := coalesce((_cfg->>'countdownSeconds')::numeric, 15); nowts timestamptz := now();
begin
  select * into r from battle_rounds where id = _round and game = _game for update;
  if r.id is null or r.settled then raise exception 'This round is over. Please join the next one.'; end if;
  if r.spin_at is not null and nowts >= r.spin_at - interval '1 second' then raise exception 'This round is closed. Please join the next one.'; end if;
  if _game = 'pvp' and _side <> 'pvp' then raise exception 'Unknown side.'; end if;
  if _game = 'icefire' and _side not in ('ice', 'fire') then raise exception 'Pick Ice or Fire.'; end if;
  if v_stake < minb then raise exception 'The smallest amount is % units.', minb; end if;
  select * into have from battle_entries where round_id = r.id and tg_id = _tg;
  if have.id is not null and have.side <> _side then
    raise exception 'You are already on % this round.', case have.side when 'ice' then 'Ice' else 'Fire' end;
  end if;
  if maxb > 0 and coalesce(have.stake, 0) + v_stake > maxb then raise exception 'That is more than one player can put in one round.'; end if;
  update battle_players set coins = coins - v_stake, version = version + 1, updated_at = now()
    where tg_id = _tg and coins >= v_stake returning * into p;
  if p.tg_id is null then raise exception 'Not enough balance. Top up in the Wallet.'; end if;
  insert into battle_entries (round_id, tg_id, is_bot, name, side, stake)
  values (r.id, _tg, false, battle_mask(p.first_name, p.username), _side, v_stake)
  on conflict (round_id, tg_id) do update set stake = battle_entries.stake + excluded.stake;
  select count(*) into people from battle_entries where round_id = r.id;
  if r.spin_at is null and ((_game = 'pvp' and people >= 2) or _game = 'icefire') then
    update battle_rounds set count_at = nowts, spin_at = nowts + make_interval(secs => count_s) where id = r.id;
  end if;
  return jsonb_build_object('coins', p.coins, 'first', have.id is null);
end $$;

-- PvP only: leave a round that hasn't started its countdown, and get the stake back.
create or replace function public.battle_leave(_tg bigint, _round bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r battle_rounds; e battle_entries;
begin
  select * into r from battle_rounds where id = _round for update;
  if r.id is null or r.settled or r.spin_at is not null then raise exception 'The countdown already started.'; end if;
  delete from battle_entries where round_id = r.id and tg_id = _tg returning * into e;
  if e.id is null then raise exception 'You are not in this round.'; end if;
  update battle_players set coins = coins + e.stake, version = version + 1, updated_at = now() where tg_id = _tg;
  return jsonb_build_object('coins', (select coins from battle_players where tg_id = _tg));
end $$;

-- The player's last rounds.
create or replace function public.battle_my_rounds(_tg bigint, _limit int)
returns jsonb language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by (x->>'id')::bigint desc), '[]'::jsonb) from (
    select jsonb_build_object('id', e.id, 'round', r.id, 'game', r.game, 'side', e.side, 'stake', e.stake,
      'win', case when r.settled then e.win end, 'void', r.is_void, 'settled', r.settled,
      'at', floor(extract(epoch from e.created_at) * 1000)) x
    from battle_entries e join battle_rounds r on r.id = e.round_id
    where e.tg_id = _tg order by e.id desc limit greatest(least(_limit, 100), 1)
  ) t
$$;

-- A round for the fairness check (the seed only once it's over).
create or replace function public.battle_round_proof(_round bigint)
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object('id', r.id, 'game', r.game, 'hash', r.hash, 'settled', r.settled, 'void', r.is_void,
    'seed', case when r.settled then r.seed end, 'ticket', case when r.settled then r.ticket end,
    'pool', r.pool, 'winnerSide', r.winner_side, 'winnerEntry', r.winner_entry,
    'entries', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'side', e.side, 'stake', e.stake) order by e.id)
      from battle_entries e where e.round_id = r.id), '[]'::jsonb))
  from battle_rounds r where r.id = _round
$$;

-- Admin numbers: what players put in and got back, the fees, and the bots' result (house money).
create or replace function public.battle_arena_stats()
returns jsonb language sql security definer set search_path = public as $$
  with d as (select date_trunc('day', now() at time zone 'utc') at time zone 'utc' as day0),
  g as (
    select r.game,
      count(distinct r.id) filter (where r.created_at >= d.day0 and r.settled and not r.is_void) as rounds_today,
      coalesce(sum(e.stake) filter (where not e.is_bot and r.created_at >= d.day0 and r.settled and not r.is_void), 0) as staked_today,
      coalesce(sum(e.win) filter (where not e.is_bot and r.created_at >= d.day0 and r.settled and not r.is_void), 0) as won_today,
      coalesce(sum(e.stake) filter (where not e.is_bot and r.settled and not r.is_void), 0) as staked_all,
      coalesce(sum(e.win) filter (where not e.is_bot and r.settled and not r.is_void), 0) as won_all,
      coalesce(sum(e.win - e.stake) filter (where e.is_bot and r.settled and not r.is_void), 0) as bots_all
    from battle_rounds r join battle_entries e on e.round_id = r.id, d group by r.game
  )
  select jsonb_build_object(
    'pvp', (select to_jsonb(g) - 'game' from g where game = 'pvp'),
    'icefire', (select to_jsonb(g) - 'game' from g where game = 'icefire'),
    'fees_all', (select coalesce(sum(fee), 0) from battle_rounds where settled and not is_void),
    'fees_today', (select coalesce(sum(fee), 0) from battle_rounds, d where settled and not is_void and created_at >= d.day0)
  )
$$;

revoke all on function public.battle_bot_stake(jsonb), public.battle_settle(bigint, jsonb),
  public.battle_tick(text, text, text, double precision, jsonb), public.battle_live(bigint, text, text, text, double precision, jsonb),
  public.battle_join(bigint, text, bigint, text, numeric, jsonb), public.battle_leave(bigint, bigint),
  public.battle_my_rounds(bigint, int), public.battle_round_proof(bigint), public.battle_arena_stats()
  from public, anon, authenticated;
grant execute on function public.battle_bot_stake(jsonb), public.battle_settle(bigint, jsonb),
  public.battle_tick(text, text, text, double precision, jsonb), public.battle_live(bigint, text, text, text, double precision, jsonb),
  public.battle_join(bigint, text, bigint, text, numeric, jsonb), public.battle_leave(bigint, bigint),
  public.battle_my_rounds(bigint, int), public.battle_round_proof(bigint), public.battle_arena_stats()
  to service_role;
