-- Lucky Pilot predictor: rounds are made ahead of time and kept in a queue, so the admin-only
-- Predictor bot can show the exact stop points of the next rounds. Players never see this table.
create table if not exists public.aviator_round_queue (
  id bigserial primary key,
  seed text not null,
  hash text not null unique,
  crash numeric not null check (crash >= 1),
  created_at timestamptz not null default now()
);
alter table public.aviator_round_queue enable row level security;
revoke all on public.aviator_round_queue from anon, authenticated;
grant all on public.aviator_round_queue to service_role;
grant usage, select on sequence public.aviator_round_queue_id_seq to service_role;

-- Same as before, plus: a new round takes the oldest queued round, and the reply says how many are queued.
create or replace function public.aviator_live(
  _tg bigint, _seed text, _hash text, _crash numeric, _payout numeric, _bet_s numeric, _pause_s numeric
) returns jsonb language plpgsql security definer set search_path = public as $$
declare cur aviator_rounds; q aviator_round_queue; st timestamptz; fly timestamptz; out jsonb; nowts timestamptz := now();
begin
  perform aviator_settle_due();
  select * into cur from aviator_rounds order by id desc limit 1;
  if cur.id is null or nowts >= cur.crash_at + make_interval(secs => _pause_s) then
    perform pg_advisory_xact_lock(4419001);
    select * into cur from aviator_rounds order by id desc limit 1;
    if cur.id is null or nowts >= cur.crash_at + make_interval(secs => _pause_s) then
      st := nowts;
      fly := st + make_interval(secs => _bet_s);
      -- Use the oldest pre-made round from the queue (so the admin predictor is exact); fall back to the fresh one.
      delete from aviator_round_queue where id = (select id from aviator_round_queue order by id limit 1 for update skip locked)
        returning * into q;
      if q.id is not null then
        _seed := q.seed; _hash := q.hash; _crash := q.crash;
      end if;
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
    'queued', (select count(*) from aviator_round_queue),
    'coins', (select coins from aviator_players where tg_id = _tg),
    'freeUsed', exists (select 1 from aviator_bets where tg_id = _tg and free and created_at >= date_trunc('day', nowts at time zone 'utc') at time zone 'utc'),
    'rain', (select jsonb_build_object('id', r.id, 'coinsEach', r.coins_each, 'left', r.left_count,
        'endsAt', floor(extract(epoch from r.ends_at) * 1000),
        'caught', exists (select 1 from aviator_rain_claims c where c.rain_id = r.id and c.tg_id = _tg))
      from aviator_rains r where r.ends_at > nowts and r.left_count > 0 order by r.id desc limit 1)
  ) into out;
  return out;
end $$;

revoke all on function public.aviator_live(bigint, text, text, numeric, numeric, numeric, numeric) from public, anon, authenticated;
grant execute on function public.aviator_live(bigint, text, text, numeric, numeric, numeric, numeric) to service_role;
