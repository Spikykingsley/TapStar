-- Aviator planes and difficulty: every plane has its own shared rounds and its own Predictor queue,
-- and each round remembers the difficulty curve it was made with, so the fairness check still works.
-- Safe to run more than once.

alter table public.aviator_rounds add column if not exists track smallint not null default 1;
alter table public.aviator_rounds add column if not exists curve numeric not null default 1;
create index if not exists aviator_rounds_track_idx on public.aviator_rounds (track, id desc);

alter table public.aviator_round_queue add column if not exists track smallint not null default 1;
alter table public.aviator_round_queue add column if not exists curve numeric not null default 1;
create index if not exists aviator_round_queue_track_idx on public.aviator_round_queue (track, curve, id);

-- Everything one plane's game screen needs. Starts that plane's next round when its last one is over.
-- A new round takes the oldest queued round of this plane and difficulty, so the Predictor is exact.
-- Queued rounds made with another difficulty are thrown away, so a new difficulty applies at once.
create or replace function public.aviator_live_plane(
  _tg bigint, _track smallint, _seed text, _hash text, _crash numeric, _curve numeric,
  _payout numeric, _bet_s numeric, _pause_s numeric
) returns jsonb language plpgsql security definer set search_path = public as $$
declare cur aviator_rounds; q aviator_round_queue; st timestamptz; fly timestamptz; out jsonb; nowts timestamptz := now();
begin
  perform aviator_settle_due();
  delete from aviator_round_queue where track = _track and curve <> _curve;
  select * into cur from aviator_rounds where track = _track order by id desc limit 1;
  if cur.id is null or nowts >= cur.crash_at + make_interval(secs => _pause_s) then
    perform pg_advisory_xact_lock(4419001, _track);
    select * into cur from aviator_rounds where track = _track order by id desc limit 1;
    if cur.id is null or nowts >= cur.crash_at + make_interval(secs => _pause_s) then
      st := nowts;
      fly := st + make_interval(secs => _bet_s);
      delete from aviator_round_queue where id = (
        select id from aviator_round_queue where track = _track and curve = _curve order by id limit 1 for update skip locked
      ) returning * into q;
      if q.id is not null then
        _seed := q.seed; _hash := q.hash; _crash := q.crash;
      end if;
      insert into aviator_rounds (seed, hash, crash, payout_pct, start_at, fly_at, crash_at, track, curve)
      values (_seed, _hash, greatest(_crash, 1), _payout, st, fly, fly + make_interval(secs => ln(greatest(_crash, 1)) / 0.07), _track, _curve)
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
      from (select id, crash from aviator_rounds where track = _track and crash_at <= nowts order by id desc limit 25) h), '[]'::jsonb),
    'bets', coalesce((select jsonb_agg(jsonb_build_object('name', aviator_mask(p.first_name, p.username), 'stake', b.stake,
        'mult', b.cashout_mult, 'win', b.win, 'free', b.free) order by b.win desc, b.stake desc)
      from aviator_bets b join aviator_players p on p.tg_id = b.tg_id where b.round_id = cur.id), '[]'::jsonb),
    'mine', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'slot', b.slot, 'stake', b.stake, 'free', b.free,
        'auto', b.auto_cashout, 'mult', b.cashout_mult, 'win', b.win) order by b.slot)
      from aviator_bets b where b.round_id = cur.id and b.tg_id = _tg), '[]'::jsonb),
    'queued', (select count(*) from aviator_round_queue where track = _track and curve = _curve),
    'coins', (select coins from aviator_players where tg_id = _tg),
    'freeUsed', exists (select 1 from aviator_bets where tg_id = _tg and free and created_at >= date_trunc('day', nowts at time zone 'utc') at time zone 'utc'),
    'rain', (select jsonb_build_object('id', r.id, 'coinsEach', r.coins_each, 'left', r.left_count,
        'endsAt', floor(extract(epoch from r.ends_at) * 1000),
        'caught', exists (select 1 from aviator_rain_claims c where c.rain_id = r.id and c.tg_id = _tg))
      from aviator_rains r where r.ends_at > nowts and r.left_count > 0 order by r.id desc limit 1)
  ) into out;
  return out;
end $$;

-- A finished round for the fairness check, now with its plane and difficulty curve.
create or replace function public.aviator_round_proof(_round bigint)
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object('id', id, 'hash', hash, 'payoutPct', payout_pct, 'curve', curve, 'track', track,
    'crash', case when crash_at <= now() then crash end, 'seed', case when crash_at <= now() then seed end)
  from aviator_rounds where id = _round
$$;

revoke all on function public.aviator_live_plane(bigint, smallint, text, text, numeric, numeric, numeric, numeric, numeric) from public, anon, authenticated;
grant execute on function public.aviator_live_plane(bigint, smallint, text, text, numeric, numeric, numeric, numeric, numeric) to service_role;
revoke all on function public.aviator_round_proof(bigint) from public, anon, authenticated;
grant execute on function public.aviator_round_proof(bigint) to service_role;
