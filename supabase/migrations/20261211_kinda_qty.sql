-- Bulk Finder — kinda placeholder counts (v3.65)
--
-- WHAT: adds kinda_qty to set_parts and bulk_list_items. A kinda
-- (placeholder) piece is a semi-correct part found while hunting —
-- wrong shade, old mold, close variant. It is tracked separately
-- from exact finds: on a set lot it never reduces qty_remaining;
-- on a bulk-list row it sits beside the exact scanned qty.
--
-- HOW TO RUN: Supabase dashboard > SQL Editor > paste > Run.
-- Safe to run twice (add column if not exists; grants/policies are
-- re-asserted idempotently, same as 20261210_store_isolation.sql).
--
-- UNTIL THIS RUNS: the app keeps kinda counts on the device only
-- (localStorage) and found-count sync is unaffected — a
-- missing-column error is detected client-side and kinda ops drain
-- as local-only. The first successful cloud read after this runs
-- merges max(local, cloud) per lot and uploads the difference, so
-- placeholders recorded before the migration are not lost.
--
-- Grants/RLS note: adding a column to an existing table does not
-- change table-level grants or policies, but they are re-asserted
-- here so this file is self-contained and consistent with the
-- Dec 10 store-isolation migration (authenticated own-rows only,
-- anon nothing; child tables owned through their parent).

-- ---------- set_parts.kinda_qty ----------
alter table public.set_parts
  add column if not exists kinda_qty integer not null default 0;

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

-- ---------- bulk_list_items.kinda_qty ----------
alter table public.bulk_list_items
  add column if not exists kinda_qty integer not null default 0;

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

-- Realtime already covers both tables (set_parts since the
-- 2026-11-15 migration, bulk_list_items since 20261210), so kinda
-- changes ride the same channel once the columns exist.
