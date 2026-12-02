// Repo2APK standalone payment function; deployed separately from Harny DSH payments.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, verif-hash",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });
const plans = {
  monthly: { id: "monthly", name: "Monthly", amount: 5, currency: "USD", durationDays: 30 },
  lifetime: { id: "lifetime", name: "Lifetime", amount: 20, currency: "USD", durationDays: null },
};
const clientUrl = "https://lawalfataikola123.github.io/Repo2apk2";
const generationPrice = Number(Deno.env.get("REPO2APK_GENERATION_PRICE") || "1.00");
const generationCurrency = Deno.env.get("REPO2APK_GENERATION_CURRENCY") || "USD";
let admobKeysCache: { fetchedAt: number; keys: Array<{ keyId: number; base64: string }> } | null = null;

function base64UrlBytes(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
function derEcdsaToRaw(signature: Uint8Array<ArrayBufferLike>): Uint8Array<ArrayBuffer> {
  let offset = 2;
  if (signature[1] & 0x80) offset = 2 + (signature[1] & 0x7f);
  if (signature[offset++] !== 0x02) throw new Error("Invalid ECDSA signature");
  const rLen = signature[offset++];
  let r = Array.from(signature.slice(offset, offset + rLen)); offset += rLen;
  if (signature[offset++] !== 0x02) throw new Error("Invalid ECDSA signature");
  const sLen = signature[offset++];
  let s = Array.from(signature.slice(offset, offset + sLen));
  while (r.length > 32 && r[0] === 0) r = r.slice(1);
  while (s.length > 32 && s[0] === 0) s = s.slice(1);
  if (r.length > 32 || s.length > 32) throw new Error("Invalid ECDSA integer size");
  const raw = new Uint8Array(new ArrayBuffer(64));
  raw.set(r, 32 - r.length); raw.set(s, 64 - s.length);
  return raw;
}
async function getAdmobKey(keyId: number): Promise<CryptoKey> {
  if (!admobKeysCache || Date.now() - admobKeysCache.fetchedAt > 6 * 60 * 60 * 1000) {
    const response = await fetch("https://www.gstatic.com/admob/reward/verifier-keys.json");
    if (!response.ok) throw new Error("Could not retrieve AdMob verification keys");
    const data = await response.json();
    admobKeysCache = { fetchedAt: Date.now(), keys: data.keys || [] };
  }
  const item = admobKeysCache.keys.find((key) => Number(key.keyId) === keyId);
  if (!item?.base64) throw new Error("Unknown AdMob verification key");
  return await crypto.subtle.importKey("spki", base64UrlBytes(item.base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
}
async function verifyAdmobCallback(url: URL): Promise<boolean> {
  const query = url.search.slice(1);
  const signatureIndex = query.lastIndexOf("&signature=");
  if (signatureIndex < 0 || !query.endsWith("&key_id=") && !query.includes("&key_id=")) return false;
  const signedData = query.slice(0, signatureIndex);
  const params = url.searchParams;
  const signature = params.get("signature") || "";
  const keyId = Number(params.get("key_id"));
  if (!signature || !Number.isInteger(keyId) || !signedData) return false;
  const key = await getAdmobKey(keyId);
  return await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    derEcdsaToRaw(base64UrlBytes(signature)),
    new TextEncoder().encode(signedData),
  );
}

function safeEqual(a: string | null, b: string | null) {
  if (!a || !b || a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}
function redirectPayment(ok: boolean) {
  return Response.redirect(clientUrl + "/?payment=" + (ok ? "success" : "failed"), 303);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const flutterwaveKey = Deno.env.get("FLUTTERWAVE_SECRET_KEY");
  const webhookHash = Deno.env.get("FLUTTERWAVE_WEBHOOK_HASH");
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const url = new URL(req.url);
  const action = url.searchParams.get("action") || (req.method === "POST" ? "": "");

  if (req.method === "GET" && (action === "admob-ssv" || (url.searchParams.has("signature") && url.searchParams.has("key_id")))) {
    try {
      if (!await verifyAdmobCallback(url)) return new Response("Invalid AdMob signature", { status: 401 });
      const customData = url.searchParams.get("custom_data") || "";
      const transactionId = url.searchParams.get("transaction_id") || "";
      const rewardAmount = Number(url.searchParams.get("reward_amount"));
      const expectedAdUnit = Deno.env.get("ADMOB_REWARDED_AD_UNIT_ID") || "ca-app-pub-1436409572574003/6406622982";
      const expectedAdUnitId = expectedAdUnit.split("/").pop();
      const callbackAdUnit = url.searchParams.get("ad_unit") || "";
      // AdMob's "Verify URL" test callback may be signed but omit the
      // app-specific custom_data/session ID. Acknowledge it without granting
      // a reward; real rewarded callbacks must include both values.
      if (!customData || !transactionId) {
        return new Response("Callback URL verified", { status: 200 });
      }
      if (rewardAmount !== 1 ||
          (callbackAdUnit !== expectedAdUnit && callbackAdUnit !== expectedAdUnitId)) {
        return new Response("Invalid reward details", { status: 400 });
      }
      const { data, error } = await admin.rpc("repo2apk_claim_admob_reward", {
        p_session_id: customData, p_transaction_id: transactionId
      });
      if (error || !data?.granted) return new Response("Reward already claimed or session expired", { status: 409 });
      return new Response("OK", { status: 200 });
    } catch (e) {
      console.error("AdMob SSV verification failed:", e instanceof Error ? e.message : "unknown");
      return new Response("Verification failed", { status: 500 });
    }
  }

  if (action === "callback" && req.method === "GET") {
    const txRef = url.searchParams.get("tx_ref") || "";
    const transactionId = url.searchParams.get("transaction_id") || "";
    if (!txRef || !transactionId) return redirectPayment(false);
    try {
      await verifyAndApply(admin, flutterwaveKey, txRef, transactionId);
      return redirectPayment(true);
    } catch (e) {
      console.error("Repo2APK payment callback verification failed:", e instanceof Error ? e.message : "unknown");
      return redirectPayment(false);
    }
  }

  if (action === "webhook" && req.method === "POST") {
    if (!safeEqual(req.headers.get("verif-hash"), webhookHash || null)) return new Response("Unauthorized", { status: 401 });
    const event = await req.json().catch(() => ({}));
    const data = event?.data;
    if (event?.event === "charge.completed" && data?.id && data?.tx_ref) {
      try { await verifyAndApply(admin, flutterwaveKey, String(data.tx_ref), String(data.id)); }
      catch (e) { console.error("Repo2APK webhook verification failed:", e instanceof Error ? e.message : "unknown"); }
    }
    return new Response("OK", { status: 200 });
  }

  let body: Record<string, unknown> = {};
  if (req.method === "POST") {
    body = await req.json().catch(() => ({}));
  }
  const requestAction = String(body.action || action || "config");

  if (requestAction === "config") return json({
    plans: Object.values(plans),
    generation: { id: "generation", name: "One generation", amount: generationPrice, currency: generationCurrency }
  });

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return json({ error: "Please sign in to continue." }, 401);
  const token = authHeader.slice(7);
  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userError } = await authClient.auth.getUser(token);
  if (userError || !userData.user) return json({ error: "Session is invalid or expired." }, 401);
  const user = userData.user;

  // Grant lifetime access only to the owner's verified Supabase account.
  if ((user.email || "").toLowerCase() === "borabannergeorge@gmail.com" && user.email_confirmed_at) {
    const { error: ownerGrantError } = await admin.from("repo2apk_entitlements").upsert(
      { user_id: user.id, lifetime: true, active_until: null },
      { onConflict: "user_id" }
    );
    if (ownerGrantError) {
      console.error("Owner lifetime entitlement grant failed:", ownerGrantError.message);
      return json({ error: "Could not activate owner lifetime access." }, 500);
    }
  }

  if (requestAction === "entitlement") {
    const { data, error } = await admin.from("repo2apk_entitlements")
      .select("lifetime,active_until").eq("user_id", user.id).maybeSingle();
    if (error) return json({ error: "Could not load your plan." }, 500);
    const lifetime = data?.lifetime === true;
    const expiresAt = data?.active_until || null;
    const active = lifetime || (!!expiresAt && new Date(expiresAt).getTime() > Date.now());
    return json({ entitlement: { active, plan: lifetime ? "lifetime" : active ? "monthly" : null, lifetime, expiresAt } });
  }

  if (requestAction === "checkout") {
    if (!flutterwaveKey) return json({ error: "Flutterwave is not configured." }, 503);
    const planId = String(body.plan || "");
    const plan = planId === "generation"
      ? { id: "generation", name: "One generation", amount: generationPrice, currency: generationCurrency, durationDays: null }
      : plans[planId as keyof typeof plans];
    if (!plan || !Number.isFinite(plan.amount) || plan.amount <= 0) return json({ error: "Choose a valid plan." }, 400);
    const { data: current } = await admin.from("repo2apk_entitlements")
      .select("lifetime,active_until").eq("user_id", user.id).maybeSingle();
    if (current?.lifetime) return json({ entitlement: { active: true, plan: "lifetime", lifetime: true, expiresAt: null }, alreadyActive: true });

    const txRef = "repo2apk_" + crypto.randomUUID();
    const { error: orderError } = await admin.from("repo2apk_payment_orders").insert({
      tx_ref: txRef, user_id: user.id, plan: plan.id, amount: plan.amount,
      currency: plan.currency, status: "pending",
    });
    if (orderError) return json({ error: "Could not create payment record." }, 500);

    const response = await fetch("https://api.flutterwave.com/v3/payments", {
      method: "POST",
      headers: { Authorization: "Bearer " + flutterwaveKey, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        tx_ref: txRef, amount: String(plan.amount), currency: plan.currency,
        redirect_url: supabaseUrl + "/functions/v1/repo2apk-payments?action=callback",
        customer: { email: user.email },
        customizations: { title: "Repo2APK", description: plan.name },
        meta: { userId: user.id, product: plan.id === "generation" ? "generation-credit" : "repo2apk", plan: plan.id },
        configurations: { session_duration: 20, max_retry_attempt: 3 },
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.status !== "success" || !result.data?.link) {
      await admin.from("repo2apk_payment_orders").update({ status: "failed" }).eq("tx_ref", txRef);
      const providerMessage = typeof result.message === "string" ? result.message.slice(0, 240) : "Flutterwave returned an unexpected response.";
      console.error("Flutterwave checkout rejected:", {
        httpStatus: response.status,
        providerStatus: result.status || null,
        providerMessage,
        plan: plan.id,
        currency: plan.currency,
        amount: plan.amount
      });
      return json({
        error: "Flutterwave rejected checkout: " + providerMessage,
        providerHttpStatus: response.status
      }, 502);
    }
    return json({ txRef, checkoutUrl: result.data.link });
  }

  return json({ error: "Unknown action." }, 400);
});

async function verifyAndApply(admin: any, key: string | undefined, txRef: string, transactionId: string) {
  if (!key) throw new Error("Flutterwave is not configured");
  const { data: order, error: orderError } = await admin.from("repo2apk_payment_orders")
    .select("tx_ref,user_id,plan,amount,currency,status")
    .eq("tx_ref", txRef).maybeSingle();
  if (orderError || !order) throw new Error("Payment reference not found");
  if (order.status === "paid") return;

  const verifyUrl = `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(transactionId)}/verify`;
  const response = await fetch(verifyUrl, {
    headers: {
      Authorization: "Bearer " + key,
      Accept: "application/json"
    }
  });
  const result = await response.json().catch(() => ({}));
  const tx = result.data;
  if (!response.ok || result.status !== "success" || !tx ||
      String(tx.tx_ref) !== txRef || tx.status !== "successful" ||
      tx.currency !== order.currency || Number(tx.amount) < Number(order.amount)) {
    throw new Error("Flutterwave transaction did not match the expected payment");
  }
  const { error } = await admin.rpc("repo2apk_apply_payment", {
    p_tx_ref: txRef, p_transaction_id: String(tx.id), p_verified_amount: Number(tx.amount),
  });
  if (error) throw new Error("Could not activate the verified plan");
}
