-- Allow the billing-aware build API to record website and HTML builds.
alter table public.repo2apk_builds drop constraint if exists repo2apk_builds_build_type_check;
alter table public.repo2apk_builds add constraint repo2apk_builds_build_type_check
  check (build_type in ('auto', 'gradle', 'url', 'html'));
