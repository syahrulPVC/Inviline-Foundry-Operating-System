-- Inviline Foundry OS — RLS policy untuk bucket Supabase Storage (file biner).
--
-- Jalankan SETELAH supabase/realtime-schema.sql (policy di bawah memakai public.foundry_role():
-- peran dari JWT Supabase Auth app_metadata.role, atau foundry_config.anon_role untuk anon key).
-- Aman dijalankan ulang.
--
-- Bucket: inviline-foundry (sesuaikan dengan VITE_SUPABASE_BUCKET), dibuat PRIVAT.
-- Struktur path:
--   fonts/<fontId>/<styleId>/<file>  file font hasil Upload & X-Ray
--   releases/<fontId>/<file>         paket rilis, spesimen, PDF lisensi, CSV
--   backups/<file>.json              backup JSON cloud (khusus admin)
--   workspace/state.json             snapshot LAMA (sebelum Real-Time Database) — hanya dibaca untuk
--                                    migrasi satu kali; data workspace kini ada di tabel foundry_*.
--
-- Hak akses (cermin canStorage di src/lib/foundryStorage.js):
--   admin : baca, upload, timpa, dan hapus di semua folder.
--   team  : baca semua; upload fonts/ & releases/; timpa hanya fonts/; tidak bisa menghapus apa pun,
--           tidak bisa menulis backups/ maupun workspace/.

insert into storage.buckets (id, name, public)
values ('inviline-foundry', 'inviline-foundry', false)
on conflict (id) do nothing;

drop policy if exists "inviline read" on storage.objects;
drop policy if exists "inviline insert" on storage.objects;
drop policy if exists "inviline update" on storage.objects;
drop policy if exists "inviline delete" on storage.objects;

-- Baca semua objek di bucket (admin & tim).
create policy "inviline read"
  on storage.objects for select to anon, authenticated
  using (
    bucket_id = 'inviline-foundry'
    and (select public.foundry_role()) in ('admin', 'team')
  );

-- Upload objek baru.
create policy "inviline insert"
  on storage.objects for insert to anon, authenticated
  with check (
    bucket_id = 'inviline-foundry'
    and (
      ((select public.foundry_role()) = 'admin'
        and (storage.foldername(name))[1] in ('workspace', 'fonts', 'releases', 'backups'))
      or ((select public.foundry_role()) = 'team'
        and (storage.foldername(name))[1] in ('fonts', 'releases'))
    )
  );

-- Timpa (upsert): admin semua folder; tim hanya file font produksi/QC.
create policy "inviline update"
  on storage.objects for update to anon, authenticated
  using (
    bucket_id = 'inviline-foundry'
    and (
      (select public.foundry_role()) = 'admin'
      or ((select public.foundry_role()) = 'team' and (storage.foldername(name))[1] = 'fonts')
    )
  )
  with check (
    bucket_id = 'inviline-foundry'
    and (
      ((select public.foundry_role()) = 'admin'
        and (storage.foldername(name))[1] in ('workspace', 'fonts', 'releases', 'backups'))
      or ((select public.foundry_role()) = 'team' and (storage.foldername(name))[1] = 'fonts')
    )
  );

-- Hapus: khusus admin (file font, arsip rilis, backup, snapshot lama).
create policy "inviline delete"
  on storage.objects for delete to anon, authenticated
  using (
    bucket_id = 'inviline-foundry'
    and (select public.foundry_role()) = 'admin'
  );
