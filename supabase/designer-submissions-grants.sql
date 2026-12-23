-- Inviline Foundry OS — hak akses Data API untuk modul setoran font designer.
--
-- Tabel & policy RLS sudah ada di database, tetapi role `authenticated` belum punya GRANT, sehingga
-- setiap request aplikasi ditolak (42501 permission denied) sebelum RLS dievaluasi.
-- Jalankan sekali di SQL Editor. Aman dijalankan ulang; baris tetap dibatasi policy RLS yang ada.

begin;

revoke all on table public.user_roles, public.font_guidelines_rules, public.designer_submissions, public.submission_reviews from anon, authenticated;

grant select on table public.user_roles to authenticated;
grant select on table public.font_guidelines_rules to authenticated;
grant select, insert, update on table public.designer_submissions to authenticated;
grant select, insert on table public.submission_reviews to authenticated;

commit;
