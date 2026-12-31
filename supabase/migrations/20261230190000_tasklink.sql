-- App tasks: tasks that send players to one of your other apps and pay only when they really did it.
-- Run once in Supabase → SQL Editor. Safe to run again.
create table if not exists public.tasklink_config (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- One row per player per task: their value when they tapped Go, and when it was paid.
create table if not exists public.tasklink_starts (
  space text not null,
  task_id text not null,
  tg_id bigint not null,
  baseline numeric not null default 0,
  started_at timestamptz not null default now(),
  claimed_at timestamptz,
  coins numeric not null default 0,
  final_value numeric,
  primary key (space, task_id, tg_id)
);
create index if not exists tasklink_starts_task_idx on public.tasklink_starts (task_id);

alter table public.tasklink_config enable row level security;
alter table public.tasklink_starts enable row level security;
revoke all on public.tasklink_config from public, anon, authenticated;
revoke all on public.tasklink_starts from public, anon, authenticated;
grant all on public.tasklink_config to service_role;
grant all on public.tasklink_starts to service_role;
-- No policies: only the app's server (service role) reads or writes these tables.

-- TapStar: adds App task coins to a player's main TapStar balance in one step.
create or replace function public.tasklink_credit_main(_tg bigint, _coins numeric)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update profiles set coins = coins + _coins, total_earned = total_earned + _coins, updated_at = now()
  where telegram_id = _tg;
  return found;
end $$;
revoke all on function public.tasklink_credit_main(bigint, numeric) from public, anon, authenticated;
grant execute on function public.tasklink_credit_main(bigint, numeric) to service_role;
