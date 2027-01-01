-- Lucky Pilot Games tab predictor: every game (Keno, Limbo, Plinko, Balloon, Mines, Tower, Chicken Road)
-- keeps a queue of random seeds made ahead of time. A new game takes the oldest seed and its outcome
-- comes from that seed, so the admin-only Predictor bot can show what the next games will bring.
-- Players never see this table. Safe to run more than once.
create table if not exists public.aviator_game_queue (
  id bigserial primary key,
  game text not null,
  seed text not null,
  created_at timestamptz not null default now()
);
create index if not exists aviator_game_queue_game_idx on public.aviator_game_queue (game, id);
alter table public.aviator_game_queue enable row level security;
revoke all on public.aviator_game_queue from anon, authenticated;
grant all on public.aviator_game_queue to service_role;
grant usage, select on sequence public.aviator_game_queue_id_seq to service_role;

-- Tops a game's queue up to _keep seeds (two calls at once may add a few extra, which is harmless).
create or replace function public.aviator_game_fill(_game text, _keep int default 10)
returns void language plpgsql security definer set search_path = public as $$
declare have int;
begin
  select count(*) into have from aviator_game_queue where game = _game;
  if have < _keep then
    insert into aviator_game_queue (game, seed)
    select _game, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
    from generate_series(1, _keep - have);
  end if;
end $$;

-- Takes the oldest seed of a game (each seed is used once), then tops the queue up.
create or replace function public.aviator_game_seed(_game text, _keep int default 10)
returns text language plpgsql security definer set search_path = public as $$
declare s text;
begin
  delete from aviator_game_queue
  where id = (select id from aviator_game_queue where game = _game order by id limit 1 for update skip locked)
  returning seed into s;
  if s is null then
    s := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  end if;
  perform aviator_game_fill(_game, _keep);
  return s;
end $$;

revoke all on function public.aviator_game_fill(text, int) from public, anon, authenticated;
revoke all on function public.aviator_game_seed(text, int) from public, anon, authenticated;
grant execute on function public.aviator_game_fill(text, int) to service_role;
grant execute on function public.aviator_game_seed(text, int) to service_role;
