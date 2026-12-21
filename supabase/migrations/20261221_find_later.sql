-- Bulk Finder — Find later sync (v4.02)
-- HOW TO RUN: Supabase dashboard > SQL Editor > paste > Run. Safe twice.
create table if not exists public.find_later (
  user_id uuid not null references auth.users(id) on delete cascade,
  part_key text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, part_key)
);
alter table public.find_later enable row level security;
grant select, insert, update, delete on public.find_later to authenticated;
revoke all on public.find_later from anon;
drop policy if exists "own find later" on public.find_later;
create policy "own find later" on public.find_later for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
do $$ begin
  alter publication supabase_realtime add table public.find_later;
exception when duplicate_object then null; end $$;
