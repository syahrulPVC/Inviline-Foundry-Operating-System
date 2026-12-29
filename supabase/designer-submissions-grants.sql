-- Inviline Foundry OS — hak akses Data API untuk modul setoran font designer.
--
-- Tabel & policy RLS sudah ada di database, tetapi role `authenticated` belum punya GRANT, sehingga
-- setiap request aplikasi ditolak (42501 permission denied) sebelum RLS dievaluasi.
-- Jalankan di SQL Editor; aman dijalankan ulang. Baris tetap dibatasi RLS: policy lama ditambah policy hapus &
-- edit catatan di bawah.

begin;

revoke all on table public.user_roles, public.font_guidelines_rules, public.designer_submissions, public.submission_reviews from anon, authenticated;

grant select on table public.user_roles to authenticated;
-- Guidelines: hanya isi aturan; kategori & tier tetap. Baris dibatasi policy `guidelines_lead_write`.
grant select, update (min_glyphs, required_sets, recommended_sets, preview_spec, is_default_target, updated_at) on table public.font_guidelines_rules to authenticated;
grant select, insert, update, delete on table public.designer_submissions to authenticated;
-- Keputusan review adalah jejak audit: hanya catatannya yang boleh dikoreksi, oleh penulisnya sendiri.
grant select, insert, update (notes) on table public.submission_reviews to authenticated;

-- Designer: miliknya, selama belum diputuskan (atau diminta revisi). Lead/Admin: semua kecuali yang sudah jadi font.
drop policy if exists submissions_delete_owner_or_lead on public.designer_submissions;
create policy submissions_delete_owner_or_lead on public.designer_submissions for delete to authenticated
  using (
    (designer_id = (select auth.uid()) and status in ('draft', 'needs_revision', 'pending_approval'))
    or ((select public.is_foundry_lead_or_admin()) and status <> 'promoted')
  );

drop policy if exists reviews_update_own_notes on public.submission_reviews;
create policy reviews_update_own_notes on public.submission_reviews for update to authenticated
  using (reviewer_id = (select auth.uid()) and (select public.is_foundry_lead_or_admin()))
  with check (reviewer_id = (select auth.uid()) and (select public.is_foundry_lead_or_admin()));

-- `reopen` = kembalikan ke antrean.
alter table public.submission_reviews drop constraint if exists submission_reviews_decision_check;
alter table public.submission_reviews add constraint submission_reviews_decision_check
  check (decision in ('approve', 'request_revision', 'override_tier', 'hold', 'reopen'));

-- File setoran baru bisa dihapus setelah barisnya terhapus, jadi setoran yang masih ada tidak kehilangan file.
drop policy if exists storage_submissions_delete on storage.objects;
create policy storage_submissions_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'inviline-foundry'
    and (storage.foldername(name))[1] = 'submissions'
    and ((storage.foldername(name))[2] = (select auth.uid())::text or (select public.is_foundry_lead_or_admin()))
    and not exists (select 1 from public.designer_submissions s where s.id::text = (storage.foldername(objects.name))[3])
  );


-- Harga & syarat rilis (`release_policy` di pengaturan workspace): hanya Lead/Admin yang menulis.
-- Policy tambahan di samping foundry_workspace_settings_* (realtime-schema.sql).
drop policy if exists release_policy_lead_insert on public.foundry_workspace_settings;
create policy release_policy_lead_insert on public.foundry_workspace_settings for insert to authenticated
  with check (key = 'release_policy' and (select public.is_foundry_lead_or_admin()));
drop policy if exists release_policy_lead_update on public.foundry_workspace_settings;
create policy release_policy_lead_update on public.foundry_workspace_settings for update to authenticated
  using (key = 'release_policy' and (select public.is_foundry_lead_or_admin()))
  with check (key = 'release_policy' and (select public.is_foundry_lead_or_admin()));

commit;
