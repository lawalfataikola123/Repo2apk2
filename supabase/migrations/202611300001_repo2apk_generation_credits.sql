-- Repo2APK generation allowance: 3 free builds, then prepaid generation credits.
create table if not exists public.repo2apk_generation_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  free_used integer not null default 0 check (free_used >= 0 and free_used <= 3),
  credits integer not null default 0 check (credits >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.repo2apk_generation_events (
  request_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('free', 'credit')),
  status text not null default 'consumed' check (status in ('consumed', 'refunded')),
  created_at timestamptz not null default now(),
  refunded_at timestamptz
);

create table if not exists public.repo2apk_generation_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  reference text not null unique,
  source text not null check (source in ('flutterwave', 'admob')),
  created_at timestamptz not null default now()
);

alter table public.repo2apk_generation_wallets enable row level security;
alter table public.repo2apk_generation_events enable row level security;
alter table public.repo2apk_generation_grants enable row level security;
revoke all on public.repo2apk_generation_wallets from anon, authenticated;
revoke all on public.repo2apk_generation_events from anon, authenticated;
revoke all on public.repo2apk_generation_grants from anon, authenticated;

alter table public.repo2apk_payment_orders drop constraint if exists repo2apk_payment_orders_plan_check;
alter table public.repo2apk_payment_orders add constraint repo2apk_payment_orders_plan_check
  check (plan in ('monthly', 'lifetime', 'generation'));

create or replace function public.repo2apk_consume_generation(p_user_id uuid, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_wallet public.repo2apk_generation_wallets%rowtype; v_kind text;
begin
  insert into public.repo2apk_generation_wallets(user_id) values (p_user_id)
  on conflict (user_id) do nothing;
  select * into v_wallet from public.repo2apk_generation_wallets where user_id = p_user_id for update;

  if exists (select 1 from public.repo2apk_generation_events where request_id = p_request_id and user_id = p_user_id) then
    return jsonb_build_object('allowed', true, 'freeRemaining', greatest(3-v_wallet.free_used,0), 'credits', v_wallet.credits, 'duplicate', true);
  end if;

  if v_wallet.free_used < 3 then
    v_kind := 'free';
    update public.repo2apk_generation_wallets set free_used = free_used + 1, updated_at = now() where user_id = p_user_id returning * into v_wallet;
  elsif v_wallet.credits > 0 then
    v_kind := 'credit';
    update public.repo2apk_generation_wallets set credits = credits - 1, updated_at = now() where user_id = p_user_id returning * into v_wallet;
  else
    return jsonb_build_object('allowed', false, 'freeRemaining', 0, 'credits', 0);
  end if;

  insert into public.repo2apk_generation_events(request_id,user_id,kind) values (p_request_id,p_user_id,v_kind);
  return jsonb_build_object('allowed', true, 'freeRemaining', greatest(3-v_wallet.free_used,0), 'credits', v_wallet.credits, 'kind', v_kind);
end; $$;

create or replace function public.repo2apk_refund_generation(p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_event public.repo2apk_generation_events%rowtype;
begin
  select * into v_event from public.repo2apk_generation_events where request_id = p_request_id for update;
  if not found or v_event.status = 'refunded' then return jsonb_build_object('refunded', false); end if;
  if v_event.kind = 'free' then
    update public.repo2apk_generation_wallets set free_used = greatest(free_used-1,0), updated_at=now() where user_id=v_event.user_id;
  else
    update public.repo2apk_generation_wallets set credits = credits+1, updated_at=now() where user_id=v_event.user_id;
  end if;
  update public.repo2apk_generation_events set status='refunded', refunded_at=now() where request_id=p_request_id;
  return jsonb_build_object('refunded', true);
end; $$;

create or replace function public.repo2apk_grant_generation_credit(p_user_id uuid, p_reference text, p_source text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_inserted integer;
begin
  insert into public.repo2apk_generation_grants(user_id,reference,source)
  values (p_user_id,p_reference,p_source) on conflict (reference) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted > 0 then
    insert into public.repo2apk_generation_wallets(user_id,credits) values (p_user_id,1)
    on conflict (user_id) do update set credits=public.repo2apk_generation_wallets.credits+1,updated_at=now();
  end if;
  return jsonb_build_object('granted', v_inserted > 0);
end; $$;

create or replace function public.repo2apk_get_generation_wallet(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_wallet public.repo2apk_generation_wallets%rowtype;
begin
  insert into public.repo2apk_generation_wallets(user_id) values (p_user_id) on conflict (user_id) do nothing;
  select * into v_wallet from public.repo2apk_generation_wallets where user_id=p_user_id;
  return jsonb_build_object('freeUsed',v_wallet.free_used,'freeRemaining',greatest(3-v_wallet.free_used,0),'credits',v_wallet.credits);
end; $$;

revoke all on function public.repo2apk_consume_generation(uuid,uuid) from public, anon, authenticated;
revoke all on function public.repo2apk_refund_generation(uuid) from public, anon, authenticated;
revoke all on function public.repo2apk_grant_generation_credit(uuid,text,text) from public, anon, authenticated;
revoke all on function public.repo2apk_get_generation_wallet(uuid) from public, anon, authenticated;
grant execute on function public.repo2apk_consume_generation(uuid,uuid) to service_role;
grant execute on function public.repo2apk_refund_generation(uuid) to service_role;
grant execute on function public.repo2apk_grant_generation_credit(uuid,text,text) to service_role;
grant execute on function public.repo2apk_get_generation_wallet(uuid) to service_role;

-- Extend atomic Flutterwave verification to credit generation purchases.
create or replace function public.repo2apk_apply_payment(
  p_tx_ref text, p_transaction_id text, p_verified_amount numeric
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_order public.repo2apk_payment_orders%rowtype; v_entitlement public.repo2apk_entitlements%rowtype; v_new_expiry timestamptz;
begin
  select * into v_order from public.repo2apk_payment_orders where tx_ref=p_tx_ref for update;
  if not found then raise exception 'Payment reference not found'; end if;
  if v_order.status='paid' then return jsonb_build_object('status','already_paid'); end if;
  update public.repo2apk_payment_orders set status='paid',transaction_id=p_transaction_id,verified_amount=p_verified_amount,paid_at=now() where tx_ref=p_tx_ref;

  if v_order.plan='generation' then
    perform public.repo2apk_grant_generation_credit(v_order.user_id,p_tx_ref,'flutterwave');
    return jsonb_build_object('status','paid','credits',1);
  end if;

  select * into v_entitlement from public.repo2apk_entitlements where user_id=v_order.user_id for update;
  if v_order.plan='lifetime' then
    insert into public.repo2apk_entitlements(user_id,lifetime,active_until,source,payment_reference,updated_at)
    values(v_order.user_id,true,null,'flutterwave',p_tx_ref,now())
    on conflict(user_id) do update set lifetime=true,active_until=null,source='flutterwave',payment_reference=excluded.payment_reference,updated_at=now();
  elsif v_order.plan='monthly' then
    if v_entitlement.lifetime then
      update public.repo2apk_entitlements set payment_reference=p_tx_ref,updated_at=now() where user_id=v_order.user_id;
    else
      v_new_expiry := greatest(coalesce(v_entitlement.active_until,now()),now()) + interval '30 days';
      insert into public.repo2apk_entitlements(user_id,lifetime,active_until,source,payment_reference,updated_at)
      values(v_order.user_id,false,v_new_expiry,'flutterwave',p_tx_ref,now())
      on conflict(user_id) do update set lifetime=false,active_until=v_new_expiry,source='flutterwave',payment_reference=excluded.payment_reference,updated_at=now();
    end if;
  else raise exception 'Unsupported payment plan'; end if;
  return jsonb_build_object('status','paid');
end; $$;

revoke all on function public.repo2apk_apply_payment(text,text,numeric) from public, anon, authenticated;
grant execute on function public.repo2apk_apply_payment(text,text,numeric) to service_role;
