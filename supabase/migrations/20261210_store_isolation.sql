-- Bulk Finder — cross-user isolation (v3.62 / store readiness)
--
-- Optional hardening, NOT required for isolation: add a user_id column
-- to set_parts and bulk_list_items (backfilled from the parent row),
-- stamp it in partRow()/uploadBulkItems()/enqueueBulkPartSync(), and
-- filter the child reads/deletes by it too. The exists-policies below
-- already enforce child-table isolation without those columns; the
-- columns only add a client-side filter where none is possible today.
-- (Audit gap G3/G4 — do this later if you want belt-and-braces on the
-- child tables as well.)
--
-- WHY: the app is about to be demoed from a store account. Today the
-- only thing stopping one account seeing another's sets is whatever
-- RLS was clicked through in the dashboard — no policy lives in this
-- repo, so a fresh project (or a misclick) would leak everything.
-- This file is the definition: run it once and the isolation is
-- in version control, reviewable, and re-runnable.
--
-- HOW TO RUN: Supabase dashboard > SQL Editor > paste > Run.
-- Safe to run twice: RLS enable is idempotent, policies are dropped
-- before they are created, and the Realtime adds check first.
--
-- WHAT IT DOES
--   1. Row Level Security on the four user tables, owned by user_id:
--      a signed-in user can only ever touch their own rows. The child
--      tables (set_parts, bulk_list_items) carry no user_id of their
--      own — their policy goes through the parent row (user_sets /
--      bulk_lists), which is the only ownership link they have.
--   2. Explicit GRANTs (per the Oct 30, 2026 Supabase change, new
--      public tables get NO automatic Data API grants: RLS and grants
--      are separate layers and both are required). Authenticated users
--      get full access to their own rows; anon gets nothing — an
--      anonymous query returns empty on all four tables (verified
--      live 2026-12-10 via the PostgREST count: */0 on each table).
--   3. Realtime: bulk_lists + bulk_list_items join the
--      supabase_realtime publication. The app subscribes to all four
--      tables, but the 2026-11-15 migration only added set_parts +
--      user_sets — bulk-list taps on one device never reached another
--      (silent no-op). This closes that gap.
--
-- WHAT IT DOES NOT TOUCH
--   - set_inventories: public LEGO catalogue data, readable by
--     everyone by design (its own migration already grants that).
--   - Edge Functions: they use the service_role key, which bypasses
--     RLS, so import-set / lookup-moc-photo keep writing
--     set_inventories exactly as before.
--   - No data is moved, deleted, or re-owned. If a row somehow has
--     a NULL user_id it becomes invisible to everyone (including its
--     owner) until it is fixed — check with:
--       select count(*) from public.user_sets where user_id is null;
--       select count(*) from public.bulk_lists where user_id is null;

-- ---------- user_sets: one row per set per account ----------
alter table public.user_sets enable row level security;

grant select, insert, update, delete on public.user_sets to authenticated;
revoke all on public.user_sets from anon;

drop policy if exists "own sets" on public.user_sets;
create policy "own sets"
  on public.user_sets for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ---------- set_parts: owned through the parent set ----------
-- No user_id column: the row belongs to whoever owns user_set_id.
alter table public.set_parts enable row level security;

grant select, insert, update, delete on public.set_parts to authenticated;
revoke all on public.set_parts from anon;

drop policy if exists "own set parts" on public.set_parts;
create policy "own set parts"
  on public.set_parts for all
  using (exists (
    select 1 from public.user_sets u
    where u.id = set_parts.user_set_id and u.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.user_sets u
    where u.id = set_parts.user_set_id and u.user_id = auth.uid()
  ));

-- ---------- bulk_lists: one row per list per account ----------
alter table public.bulk_lists enable row level security;

grant select, insert, update, delete on public.bulk_lists to authenticated;
revoke all on public.bulk_lists from anon;

drop policy if exists "own bulk lists" on public.bulk_lists;
create policy "own bulk lists"
  on public.bulk_lists for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ---------- bulk_list_items: owned through the parent list ----------
alter table public.bulk_list_items enable row level security;

grant select, insert, update, delete on public.bulk_list_items to authenticated;
revoke all on public.bulk_list_items from anon;

drop policy if exists "own bulk list items" on public.bulk_list_items;
create policy "own bulk list items"
  on public.bulk_list_items for all
  using (exists (
    select 1 from public.bulk_lists b
    where b.id = bulk_list_items.list_id and b.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.bulk_lists b
    where b.id = bulk_list_items.list_id and b.user_id = auth.uid()
  ));

-- ---------- Realtime: bulk tables were never added ----------
-- Without these lines the channel subscribes fine but never delivers
-- an event for bulk_lists / bulk_list_items (silent no-op).
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'bulk_lists'
  ) then
    alter publication supabase_realtime add table public.bulk_lists;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'bulk_list_items'
  ) then
    alter publication supabase_realtime add table public.bulk_list_items;
  end if;
end $$;
