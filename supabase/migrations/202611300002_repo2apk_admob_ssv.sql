-- AdMob rewarded generation sessions. Rewards are granted only from verified AdMob SSV callbacks.
create table if not exists public.repo2apk_ad_reward_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '10 minutes',
  transaction_id text unique,
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.repo2apk_ad_reward_sessions enable row level security;
revoke all on public.repo2apk_ad_reward_sessions from anon, authenticated;

create or replace function public.repo2apk_claim_admob_reward(p_session_id uuid, p_transaction_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_session public.repo2apk_ad_reward_sessions%rowtype; v_grant_id uuid;
begin
  select * into v_session from public.repo2apk_ad_reward_sessions where id=p_session_id for update;
  if not found or v_session.claimed_at is not null or v_session.expires_at < now() then
    return jsonb_build_object('granted',false);
  end if;

  insert into public.repo2apk_generation_grants(user_id,reference,source)
  values(v_session.user_id,'admob:'||p_transaction_id,'admob')
  on conflict(reference) do nothing
  returning id into v_grant_id;
  if v_grant_id is null then return jsonb_build_object('granted',false); end if;

  insert into public.repo2apk_generation_wallets(user_id,credits)
  values(v_session.user_id,1)
  on conflict(user_id) do update set credits=public.repo2apk_generation_wallets.credits+1,updated_at=now();

  update public.repo2apk_ad_reward_sessions
  set transaction_id=p_transaction_id,claimed_at=now()
  where id=p_session_id;
  return jsonb_build_object('granted',true);
end; $$;

revoke all on function public.repo2apk_claim_admob_reward(uuid,text) from public, anon, authenticated;
grant execute on function public.repo2apk_claim_admob_reward(uuid,text) to service_role;
