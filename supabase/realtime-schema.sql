-- =============================================================================
-- Inviline Foundry OS — Real-Time Database (Supabase PostgreSQL + Realtime)
-- =============================================================================
-- Jalankan SEKALI di Supabase → SQL Editor (aman dijalankan ulang / idempoten),
-- SEBELUM supabase/storage-policies.sql (policy storage memakai public.foundry_role()).
--
-- Isi:
--   1. foundry_config            konfigurasi server (peran untuk anon key) — tidak bisa diakses klien
--   2. foundry_role()/whoami()   peran efektif request: JWT app_metadata.role → anon_role → none
--   3. Tabel terstruktur          katalog font, style family, kanal marketplace, listing/marketing kit,
--                                 rilis & QC (X-Ray), lisensi & royalti, metrik, catatan, job, pengaturan
--   4. RLS                        Admin vs Tim (cermin src/services/accessPolicy.js & src/lib/realtimeDefs.js)
--   5. Publikasi supabase_realtime untuk SEMUA tabel data (Postgres Changes)
--
-- Model peran (sama dengan aplikasi):
--   admin : baca/tulis/hapus semua tabel, termasuk Ledger Lisensi & Royalti dan pengaturan workspace.
--   team  : baca/tulis/hapus data kerja produksi, QC, distribusi & listing (sesuai modul yang terbuka
--           untuk Tim). DIBLOKIR: tabel lisensi & royalti (baca maupun tulis), menghapus font yang
--           masih punya catatan lisensi/royalti, pengaturan workspace selain trend_radar &
--           cannibal_reviews, dan penanda migrasi.
--
-- Dari mana peran berasal (public.foundry_role()):
--   1. Supabase Auth (DIREKOMENDASIKAN): buat user Auth dengan email+password yang SAMA dengan
--      VITE_ADMIN_* / VITE_TEAM_*, lalu set app_metadata.role (hanya bisa diubah server/service role):
--        update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}') || '{"role":"admin"}'
--          where email = 'admin@studio.com';
--        update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}') || '{"role":"team"}'
--          where email = 'team@studio.com';
--      Aplikasi otomatis login ke Supabase Auth saat login Admin/Tim berhasil, sehingga RLS
--      menegakkan peran di server. Setelah itu kunci anon: update public.foundry_config set anon_role = 'none';
--   2. Anon key tanpa Supabase Auth: memakai foundry_config.anon_role (default 'team').
--      'admin' hanya untuk uji coba — siapa pun yang memegang anon key (ikut ter-bundle di JS) mendapat
--      hak admin di database. 'none' = anon key tidak bisa membaca/menulis apa pun.
--
-- JANGAN pernah memakai service_role / sb_secret_… key di frontend.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Konfigurasi server
-- -----------------------------------------------------------------------------
create table if not exists public.foundry_config (
  id smallint primary key default 1 check (id = 1),
  anon_role text not null default 'team' check (anon_role in ('none', 'team', 'admin')),
  schema_version integer not null default 1,
  updated_at timestamptz not null default now()
);
insert into public.foundry_config (id) values (1) on conflict (id) do nothing;
alter table public.foundry_config enable row level security;
-- Tanpa policy + tanpa grant: anon/authenticated tidak bisa membaca maupun mengubah konfigurasi.
revoke all on table public.foundry_config from anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Helper peran
-- -----------------------------------------------------------------------------
create or replace function public.foundry_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') in ('admin', 'team')
      then auth.jwt() -> 'app_metadata' ->> 'role'
    when coalesce(auth.role(), '') = 'anon'
      then (select nullif(c.anon_role, 'none') from public.foundry_config c where c.id = 1)
    else null
  end;
$$;

create or replace function public.foundry_whoami()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'role', public.foundry_role(),
    'source', case
      when coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') in ('admin', 'team') then 'JWT'
      when coalesce(auth.role(), '') = 'anon' then 'ANON'
      else 'NONE'
    end,
    'schema_version', (select c.schema_version from public.foundry_config c where c.id = 1)
  );
$$;

revoke all on function public.foundry_role() from public;
revoke all on function public.foundry_whoami() from public;
grant execute on function public.foundry_role() to anon, authenticated;
grant execute on function public.foundry_whoami() to anon, authenticated;

-- Stempel server: waktu ubah server + email JWT (bila login Supabase Auth).
create or replace function public.foundry_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.server_updated_at := now();
  new.updated_by := coalesce(nullif(auth.jwt() ->> 'email', ''), new.updated_by);
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Tabel
--    Kolom meta di setiap tabel: extra (field tambahan/nilai non-standar, jsonb),
--    client_id (asal perubahan — untuk meredam echo realtime), updated_by, server_updated_at.
--    created_at / updated_at = waktu record di aplikasi (dikirim klien).
-- -----------------------------------------------------------------------------

-- Katalog font (satu baris = satu family)
create table if not exists public.foundry_fonts (
  id text primary key check (char_length(id) between 1 and 200),
  tracking_code text,
  name text,
  family_name text,
  category text,
  mood_tags text[],
  stage_status text,
  designer text,
  current_version text,
  latest_release_id text,
  has_binary boolean,
  description text,
  glyph_coverage jsonb,
  release_checklist jsonb,
  target_launch_date date,
  qc_pass_date date,
  update_date date,
  created_at timestamptz,
  updated_at timestamptz,
  extra jsonb,
  client_id text,
  updated_by text,
  server_updated_at timestamptz not null default now()
);
-- Tidak UNIQUE: kode tracking divalidasi aplikasi; dua perangkat yang membuat INV-xxx bersamaan
-- tidak boleh membuat salah satu perubahan hilang.
create index if not exists foundry_fonts_tracking_code_idx on public.foundry_fonts (tracking_code);
create index if not exists foundry_fonts_stage_idx on public.foundry_fonts (stage_status);

-- Style family (anggota family)
create table if not exists public.foundry_font_styles (
  font_id text not null references public.foundry_fonts (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 200),
  position integer not null default 0,
  name text,
  weight numeric,
  italic boolean,
  width text,
  tags text[],
  is_variable boolean,
  source text,
  detected jsonb,
  binary_key text,
  file_name text,
  format text,
  postscript_name text,
  latest_release_id text,
  xray_status text,
  extra jsonb,
  client_id text,
  updated_by text,
  server_updated_at timestamptz not null default now(),
  primary key (font_id, id)
);

-- Kanal marketplace & showcase (metadata distribusi per font)
create table if not exists public.foundry_font_channels (
  font_id text not null references public.foundry_fonts (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 200),
  position integer not null default 0,
  preset_key text,
  name text,
  channel_group text,
  status text,
  scheduled_date date,
  live_date date,
  url text,
  sku text,
  notes text,
  extra jsonb,
  client_id text,
  updated_by text,
  server_updated_at timestamptz not null default now(),
  primary key (font_id, id)
);
create index if not exists foundry_font_channels_status_idx on public.foundry_font_channels (status);

-- Lisensi khusus (Ledger — khusus admin)
create table if not exists public.foundry_licenses (
  font_id text not null references public.foundry_fonts (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 200),
  position integer not null default 0,
  client text,
  license_type text,
  scopes text[],
  fee numeric,
  currency text,
  start_date date,
  end_date date,
  invoice_status text,
  handover_status text,
  contract_ref text,
  note text,
  created_at timestamptz,
  updated_at timestamptz,
  extra jsonb,
  client_id text,
  updated_by text,
  server_updated_at timestamptz not null default now(),
  primary key (font_id, id)
);

-- Royalti per periode/kanal (Ledger — khusus admin)
create table if not exists public.foundry_royalties (
  font_id text not null references public.foundry_fonts (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 200),
  position integer not null default 0,
  period text,
  channel text,
  units numeric,
  amount numeric,
  currency text,
  status text,
  note text,
  created_at timestamptz,
  updated_at timestamptz,
  extra jsonb,
  client_id text,
  updated_by text,
  server_updated_at timestamptz not null default now(),
  primary key (font_id, id)
);
create index if not exists foundry_royalties_period_idx on public.foundry_royalties (period);

-- Rilis & QC (log X-Ray)
create table if not exists public.foundry_releases (
  id text primary key check (char_length(id) between 1 and 200),
  font_id text,
  tracking_code text,
  style_id text,
  style_name text,
  version text,
  file_name text,
  file_size numeric,
  format text,
  xray_status text,
  xray_report jsonb,
  released_at timestamptz,
  source text,
  notes text,
  created_at timestamptz,
  updated_at timestamptz,
  extra jsonb,
  client_id text,
  updated_by text,
  server_updated_at timestamptz not null default now()
);
create index if not exists foundry_releases_font_idx on public.foundry_releases (font_id);

-- Marketing kit + metadata listing marketplace (Listing Vault)
create table if not exists public.foundry_marketing_kits (
  id text primary key check (char_length(id) between 1 and 200),
  font_id text,
  release_id text,
  tech_facts jsonb,
  copy_drafts jsonb,
  status text,
  listing jsonb,
  created_at timestamptz,
  updated_at timestamptz,
  extra jsonb,
  client_id text,
  updated_by text,
  server_updated_at timestamptz not null default now()
);
create index if not exists foundry_marketing_kits_font_idx on public.foundry_marketing_kits (font_id);

-- Metrik pasar bulanan
create table if not exists public.foundry_market_metrics (
  id text primary key check (char_length(id) between 1 and 200),
  month text,
  font_id text,
  tracking_code text,
  marketplace text,
  views numeric,
  sales numeric,
  revenue numeric,
  source_file text,
  created_at timestamptz,
  updated_at timestamptz,
  extra jsonb,
  client_id text,
  updated_by text,
  server_updated_at timestamptz not null default now()
);
create index if not exists foundry_market_metrics_font_idx on public.foundry_market_metrics (font_id, month);

-- Catatan & handover
create table if not exists public.foundry_handover_notes (
  id text primary key check (char_length(id) between 1 and 200),
  font_id text,
  note_type text,
  author text,
  body text,
  resolved boolean,
  related_job_id text,
  system jsonb,
  created_at timestamptz,
  updated_at timestamptz,
  extra jsonb,
  client_id text,
  updated_by text,
  server_updated_at timestamptz not null default now()
);
create index if not exists foundry_handover_notes_font_idx on public.foundry_handover_notes (font_id);

-- Antrean job worker (X-Ray, import CSV, …)
create table if not exists public.foundry_jobs (
  id text primary key check (char_length(id) between 1 and 200),
  job_type text,
  status text,
  font_id text,
  input jsonb,
  result_ref text,
  error text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  extra jsonb,
  client_id text,
  updated_by text,
  server_updated_at timestamptz not null default now()
);
create index if not exists foundry_jobs_font_idx on public.foundry_jobs (font_id);

-- Pengaturan workspace bersama (Trend Radar, tinjauan kanibalisasi, penanda migrasi)
create table if not exists public.foundry_workspace_settings (
  key text primary key check (char_length(key) between 1 and 100),
  value jsonb,
  updated_at timestamptz,
  client_id text,
  updated_by text,
  server_updated_at timestamptz not null default now()
);

-- Trigger stempel server
do $$
declare
  t text;
begin
  foreach t in array array[
    'foundry_fonts', 'foundry_font_styles', 'foundry_font_channels', 'foundry_licenses', 'foundry_royalties',
    'foundry_releases', 'foundry_marketing_kits', 'foundry_market_metrics', 'foundry_handover_notes',
    'foundry_jobs', 'foundry_workspace_settings'
  ] loop
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.foundry_touch()', t || '_touch', t);
  end loop;
end $$;

-- Apakah font masih punya catatan lisensi/royalti? (security definer: tim tidak bisa melihat ledger,
-- tetapi policy hapus font tetap perlu tahu agar catatan keuangan tidak ikut terhapus lewat cascade.)
create or replace function public.foundry_font_has_ledger(p_font_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.foundry_licenses l where l.font_id = p_font_id)
      or exists (select 1 from public.foundry_royalties r where r.font_id = p_font_id);
$$;
revoke all on function public.foundry_font_has_ledger(text) from public;
grant execute on function public.foundry_font_has_ledger(text) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Row Level Security
-- -----------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;

do $$
declare
  t text;
  p record;
begin
  -- Aktifkan RLS + bersihkan policy lama tabel foundry_* (agar file ini bisa dijalankan ulang).
  foreach t in array array[
    'foundry_fonts', 'foundry_font_styles', 'foundry_font_channels', 'foundry_licenses', 'foundry_royalties',
    'foundry_releases', 'foundry_marketing_kits', 'foundry_market_metrics', 'foundry_handover_notes',
    'foundry_jobs', 'foundry_workspace_settings'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to anon, authenticated', t);
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
  end loop;

  -- Data kerja produksi/QC/distribusi: Admin & Tim (cermin modul yang terbuka untuk Tim).
  foreach t in array array[
    'foundry_font_styles', 'foundry_font_channels', 'foundry_releases', 'foundry_marketing_kits',
    'foundry_market_metrics', 'foundry_handover_notes', 'foundry_jobs'
  ] loop
    execute format($f$create policy %I on public.%I for select to anon, authenticated
      using ((select public.foundry_role()) in ('admin', 'team'))$f$, t || '_select', t);
    execute format($f$create policy %I on public.%I for insert to anon, authenticated
      with check ((select public.foundry_role()) in ('admin', 'team'))$f$, t || '_insert', t);
    execute format($f$create policy %I on public.%I for update to anon, authenticated
      using ((select public.foundry_role()) in ('admin', 'team'))
      with check ((select public.foundry_role()) in ('admin', 'team'))$f$, t || '_update', t);
    execute format($f$create policy %I on public.%I for delete to anon, authenticated
      using ((select public.foundry_role()) in ('admin', 'team'))$f$, t || '_delete', t);
  end loop;

  -- Ledger lisensi & royalti: khusus Admin (baca & tulis).
  foreach t in array array['foundry_licenses', 'foundry_royalties'] loop
    execute format($f$create policy %I on public.%I for select to anon, authenticated
      using ((select public.foundry_role()) = 'admin')$f$, t || '_select', t);
    execute format($f$create policy %I on public.%I for insert to anon, authenticated
      with check ((select public.foundry_role()) = 'admin')$f$, t || '_insert', t);
    execute format($f$create policy %I on public.%I for update to anon, authenticated
      using ((select public.foundry_role()) = 'admin')
      with check ((select public.foundry_role()) = 'admin')$f$, t || '_update', t);
    execute format($f$create policy %I on public.%I for delete to anon, authenticated
      using ((select public.foundry_role()) = 'admin')$f$, t || '_delete', t);
  end loop;
end $$;

-- Katalog font: Admin & Tim; Tim tidak boleh menghapus font yang masih punya catatan ledger.
create policy foundry_fonts_select on public.foundry_fonts for select to anon, authenticated
  using ((select public.foundry_role()) in ('admin', 'team'));
create policy foundry_fonts_insert on public.foundry_fonts for insert to anon, authenticated
  with check ((select public.foundry_role()) in ('admin', 'team'));
create policy foundry_fonts_update on public.foundry_fonts for update to anon, authenticated
  using ((select public.foundry_role()) in ('admin', 'team'))
  with check ((select public.foundry_role()) in ('admin', 'team'));
create policy foundry_fonts_delete on public.foundry_fonts for delete to anon, authenticated
  using (
    (select public.foundry_role()) = 'admin'
    or ((select public.foundry_role()) = 'team' and not public.foundry_font_has_ledger(id))
  );

-- Pengaturan workspace: semua peran membaca; Tim hanya menulis trend_radar & cannibal_reviews;
-- penanda migrasi (__migration) & kunci lain khusus Admin; hapus khusus Admin.
create policy foundry_workspace_settings_select on public.foundry_workspace_settings for select to anon, authenticated
  using ((select public.foundry_role()) in ('admin', 'team'));
create policy foundry_workspace_settings_insert on public.foundry_workspace_settings for insert to anon, authenticated
  with check (
    (select public.foundry_role()) = 'admin'
    or ((select public.foundry_role()) = 'team' and key in ('trend_radar', 'cannibal_reviews'))
  );
create policy foundry_workspace_settings_update on public.foundry_workspace_settings for update to anon, authenticated
  using (
    (select public.foundry_role()) = 'admin'
    or ((select public.foundry_role()) = 'team' and key in ('trend_radar', 'cannibal_reviews'))
  )
  with check (
    (select public.foundry_role()) = 'admin'
    or ((select public.foundry_role()) = 'team' and key in ('trend_radar', 'cannibal_reviews'))
  );
create policy foundry_workspace_settings_delete on public.foundry_workspace_settings for delete to anon, authenticated
  using ((select public.foundry_role()) = 'admin');

-- -----------------------------------------------------------------------------
-- 5. Publikasi Realtime (Postgres Changes) untuk seluruh tabel data
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array[
    'foundry_fonts', 'foundry_font_styles', 'foundry_font_channels', 'foundry_licenses', 'foundry_royalties',
    'foundry_releases', 'foundry_marketing_kits', 'foundry_market_metrics', 'foundry_handover_notes',
    'foundry_jobs', 'foundry_workspace_settings'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

commit;

-- -----------------------------------------------------------------------------
-- Cek cepat setelah dijalankan:
--   select public.foundry_whoami();                       -- di SQL Editor: role null (postgres), normal
--   select tablename from pg_publication_tables where pubname = 'supabase_realtime' and tablename like 'foundry_%';
--   select tablename, rowsecurity from pg_tables where schemaname = 'public' and tablename like 'foundry_%';
-- -----------------------------------------------------------------------------
