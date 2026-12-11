-- Inviline Foundry OS — contoh RLS policy untuk bucket Supabase Storage.
--
-- Bucket: inviline-foundry (sesuaikan dengan VITE_SUPABASE_BUCKET), buat sebagai bucket PRIVAT.
-- Struktur path:
--   workspace/state.json            snapshot workspace (Sync Now / Pull from Cloud)
--   fonts/<fontId>/<styleId>/<file>  file font hasil Upload & X-Ray
--   releases/<fontId>/<file>         paket rilis, spesimen, PDF lisensi, CSV
--   backups/<file>.json              backup JSON cloud
--
-- PENTING: login aplikasi (Admin / Tim) saat ini adalah gerbang sisi klien, bukan Supabase Auth.
-- Semua request memakai anon key, sehingga guard Admin vs Tim di src/lib/foundryStorage.js adalah
-- guard APLIKASI. Policy di bawah membatasi apa yang bisa dilakukan anon key (mis. tidak ada
-- penghapusan workspace/backups lewat anon), tetapi pemisahan peran yang kuat di server
-- membutuhkan Supabase Auth (role di JWT) — lihat catatan di README.
--
-- Jalankan di Supabase → SQL Editor.

insert into storage.buckets (id, name, public)
values ('inviline-foundry', 'inviline-foundry', false)
on conflict (id) do nothing;

-- Baca semua objek di bucket.
create policy "inviline read"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'inviline-foundry');

-- Upload objek baru di semua folder yang dikenal.
create policy "inviline insert"
  on storage.objects for insert to anon, authenticated
  with check (
    bucket_id = 'inviline-foundry'
    and (storage.foldername(name))[1] in ('workspace', 'fonts', 'releases', 'backups')
  );

-- Timpa (upsert): snapshot workspace & file font. Arsip rilis dan backup tidak bisa ditimpa.
create policy "inviline update"
  on storage.objects for update to anon, authenticated
  using (bucket_id = 'inviline-foundry' and (storage.foldername(name))[1] in ('workspace', 'fonts'))
  with check (bucket_id = 'inviline-foundry' and (storage.foldername(name))[1] in ('workspace', 'fonts'));

-- Hapus: file font & file rilis (tombol hapus hanya tampil untuk Admin di aplikasi).
-- Snapshot workspace dan backup TIDAK bisa dihapus lewat anon key — hapus dari dashboard Supabase.
-- Untuk mengizinkan Admin menghapus backup dari aplikasi, tambahkan 'backups' ke daftar ini
-- (idealnya setelah memakai Supabase Auth dengan klaim role admin).
create policy "inviline delete"
  on storage.objects for delete to anon, authenticated
  using (bucket_id = 'inviline-foundry' and (storage.foldername(name))[1] in ('fonts', 'releases'));
