import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Content-Type": "application/json",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const githubToken = Deno.env.get("GITHUB_TOKEN");
  const githubRepo = Deno.env.get("GITHUB_REPOSITORY") || "lawalfataikola123/Repo2apk2";

  if (!supabaseUrl || !anonKey || !serviceKey) {
    return json({ error: "Supabase function secrets are not configured." }, 500);
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return json({ error: "Sign in is required." }, 401);
  }

  const token = authHeader.slice(7);
  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userError } = await authClient.auth.getUser(token);
  if (userError || !userData.user) return json({ error: "Session is invalid or expired." }, 401);

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });

  let body: Record<string, unknown> = {};
  try {
    if (req.method === "POST") body = await req.json();
  } catch {
    return json({ error: "Request body must be valid JSON." }, 400);
  }

  const action = String(body.action || new URL(req.url).searchParams.get("action") || "history");
  const userId = userData.user.id;

  if (action === "history") {
    const { data, error } = await admin
      .from("repo2apk_builds")
      .select("id,repo_url,build_type,status,github_run_id,artifact_name,download_url,logs,created_at,updated_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) return json({ error: "Could not load build history." }, 500);
    return json({ builds: (data || []).map((item: any) => ({ ...item, repo_url: item.repo_url.startsWith("repo2apk:") ? item.repo_url.slice(item.repo_url.indexOf("|") + 1) : item.repo_url, build_type: item.repo_url.startsWith("repo2apk:url|") ? "url" : item.repo_url.startsWith("repo2apk:html|") ? "html" : item.build_type })) });
  }

  if (action === "wallet") {
    const { data, error } = await admin.rpc("repo2apk_get_generation_wallet", { p_user_id: userId });
    if (error) return json({ error: "Could not load generation credits." }, 500);
    return json({ wallet: data });
  }

  if (action === "ad-session") {
    const { data, error } = await admin.from("repo2apk_ad_reward_sessions")
      .insert({ user_id: userId })
      .select("id,expires_at")
      .single();
    if (error || !data) return json({ error: "Could not create a rewarded-ad session." }, 500);
    return json({ sessionId: data.id, expiresAt: data.expires_at });
  }

  if (action === "start") {
    if (!githubToken) return json({ error: "Build service is not configured yet." }, 503);
    const kind = String(body.kind || "repo");
    const buildType = String(body.buildType || "auto");
    let sourceUrl = "";
    let workflowFile = "build-apk.yml";
    let inputs: Record<string, string> = {};

    if (kind === "repo") {
      sourceUrl = String(body.repoUrl || "").trim();
      if (sourceUrl.endsWith(".git")) sourceUrl = sourceUrl.slice(0, -4);
      if (sourceUrl.endsWith("/")) sourceUrl = sourceUrl.slice(0, -1);
      if (!/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(sourceUrl)) {
        return json({ error: "Enter a valid public GitHub repository URL." }, 400);
      }
      if (!["auto", "gradle"].includes(buildType)) {
        return json({ error: "Choose Auto Detect or Native Android/Gradle." }, 400);
      }
      inputs = { repo_url: sourceUrl, build_type: buildType };
    } else if (kind === "url") {
      sourceUrl = String(body.websiteUrl || "").trim();
      const appName = String(body.appName || "My App").trim();
      const packageName = String(body.packageName || "com.repo2apk.app").trim().toLowerCase();
      const appColor = String(body.appColor || "2196F3").trim().replace(/^#/, "");
      if (!/^https:\/\/[^\s]+$/i.test(sourceUrl)) return json({ error: "Enter a valid HTTPS website URL." }, 400);
      if (!/^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,39}$/.test(appName)) return json({ error: "App name must be 1–40 simple characters." }, 400);
      if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,}$/.test(packageName)) return json({ error: "Enter a valid Android package name." }, 400);
      if (!/^[0-9a-f]{6}$/i.test(appColor)) return json({ error: "Theme color must be six hex digits." }, 400);
      workflowFile = "url-to-apk.yml";
      inputs = { website_url: sourceUrl, app_name: appName, package_name: packageName, app_color: appColor.toUpperCase() };
    } else if (kind === "html") {
      sourceUrl = String(body.htmlUrl || "").trim();
      const appName = String(body.appName || "My HTML App").trim();
      const packageName = String(body.packageName || "com.repo2apk.htmlapp").trim().toLowerCase();
      if (!/^https:\/\/[^\s]+$/i.test(sourceUrl)) return json({ error: "Enter a valid HTTPS HTML or ZIP URL." }, 400);
      if (!/^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,39}$/.test(appName)) return json({ error: "App name must be 1–40 simple characters." }, 400);
      if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,}$/.test(packageName)) return json({ error: "Enter a valid Android package name." }, 400);
      workflowFile = "html-to-apk.yml";
      inputs = { html_url: sourceUrl, app_name: appName, package_name: packageName };
    } else {
      return json({ error: "Choose a supported build type." }, 400);
    }

    const requestId = String(body.requestId || crypto.randomUUID());
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
      return json({ error: "Invalid build request ID." }, 400);
    }

    // Ensure the verified owner gets the lifetime entitlement before consuming a build.
    if ((userData.user.email || "").toLowerCase() === "borabannergeorge@gmail.com" && userData.user.email_confirmed_at) {
      const { error: ownerGrantError } = await admin.from("repo2apk_entitlements").upsert(
        { user_id: userId, lifetime: true, active_until: null },
        { onConflict: "user_id" }
      );
      if (ownerGrantError) return json({ error: "Could not activate owner lifetime access." }, 500);
    }

    const { data: entitlement, error: entitlementError } = await admin
      .from("repo2apk_entitlements")
      .select("lifetime,active_until")
      .eq("user_id", userId)
      .maybeSingle();
    const active = !entitlementError && entitlement &&
      (entitlement.lifetime === true ||
       (entitlement.active_until && new Date(entitlement.active_until).getTime() > Date.now()));

    let allowance = null;
    if (!active) {
      const { data, error } = await admin.rpc("repo2apk_consume_generation", {
        p_user_id: userId, p_request_id: requestId
      });
      if (error) return json({ error: "Could not check your free builds or credits." }, 500);
      allowance = data;
      if (!data?.allowed) {
        const { data: wallet } = await admin.rpc("repo2apk_get_generation_wallet", { p_user_id: userId });
        return json({
          error: "You used your 3 free builds. Buy one generation credit or watch a rewarded ad.",
          code: "GENERATION_LIMIT",
          wallet: wallet
        }, 402);
      }
    }

    const storedBuildType = kind === "repo" ? buildType : "auto";
    const storedSource = kind === "repo" ? sourceUrl : `repo2apk:${kind}|${sourceUrl}`;
    const { data: build, error: insertError } = await admin
      .from("repo2apk_builds")
      .insert({ id: requestId, user_id: userId, repo_url: storedSource, build_type: storedBuildType, status: "queued" })
      .select("id")
      .single();
    if (insertError || !build) {
      if (!active) await admin.rpc("repo2apk_refund_generation", { p_request_id: requestId });
      return json({ error: "Could not create build record." }, 500);
    }

    const dispatch = await fetch(
      `https://api.github.com/repos/${githubRepo}/actions/workflows/${workflowFile}/dispatches`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${githubToken}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ref: "main",
          inputs: { ...inputs, build_id: build.id },
        }),
      },
    );

    if (!dispatch.ok) {
      await admin.from("repo2apk_builds").update({ status: "failed", logs: [{ message: "GitHub workflow dispatch failed." }] }).eq("id", build.id);
      if (!active) await admin.rpc("repo2apk_refund_generation", { p_request_id: requestId });
      return json({ error: "Could not start the GitHub build workflow. Your generation was refunded." }, 502);
    }

    return json({ buildId: build.id, status: "queued", wallet: allowance }, 202);
  }

  if (action === "status" || action === "download") {
    const buildId = String(body.buildId || new URL(req.url).searchParams.get("buildId") || "");
    const { data: build, error } = await admin
      .from("repo2apk_builds")
      .select("id,repo_url,build_type,status,github_run_id,artifact_name,download_url,logs,created_at,updated_at")
      .eq("id", buildId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error || !build) return json({ error: "Build not found." }, 404);
    if (!githubToken) return json({ error: "Build service is not configured yet." }, 503);

    if (action === "download") {
      if (!build.github_run_id || build.status !== "success") {
        return json({ error: "APK is not ready for download." }, 409);
      }
      const releaseRes = await fetch(
        `https://api.github.com/repos/${githubRepo}/releases/tags/repo2apk-${build.github_run_id}`,
        { headers: { Authorization: `Bearer ${githubToken}`, Accept: "application/vnd.github+json" } },
      );
      if (!releaseRes.ok) return json({ error: "APK release is not available yet." }, 404);
      const release = await releaseRes.json();
      const asset = (release.assets || []).find((item: { name: string; browser_download_url: string }) =>
        item.name.toLowerCase().endsWith(".apk") && item.browser_download_url);
      if (!asset) return json({ error: "The completed build has no APK release asset." }, 404);
      return json({ downloadUrl: asset.browser_download_url, filename: asset.name });
    }

    if (!build.github_run_id) {
      const workflowFile = build.repo_url.startsWith("repo2apk:url|") ? "url-to-apk.yml"
        : build.repo_url.startsWith("repo2apk:html|") ? "html-to-apk.yml" : "build-apk.yml";
      const runsRes = await fetch(
        `https://api.github.com/repos/${githubRepo}/actions/workflows/${workflowFile}/runs?branch=main&event=workflow_dispatch&per_page=30`,
        { headers: { Authorization: `Bearer ${githubToken}`, Accept: "application/vnd.github+json" } },
      );
      if (runsRes.ok) {
        const runs = await runsRes.json();
        const run = (runs.workflow_runs || []).find((item: { display_title?: string; name?: string }) =>
          item.display_title === `Repo2APK-${build.id}` || item.name === `Repo2APK-${build.id}`);
        if (run) build.github_run_id = run.id;
      }
    }

    if (build.github_run_id) {
      const runRes = await fetch(
        `https://api.github.com/repos/${githubRepo}/actions/runs/${build.github_run_id}`,
        { headers: { Authorization: `Bearer ${githubToken}`, Accept: "application/vnd.github+json" } },
      );
      if (runRes.ok) {
        const run = await runRes.json();
        let status = build.status;
        if (run.status === "completed") status = run.conclusion === "success" ? "success" : "failed";
        else if (run.status === "in_progress") status = "building";
        else status = "queued";
        const downloadUrl = status === "success"
          ? `/functions/v1/repo2apk-api?action=download&buildId=${build.id}`
          : null;
        const updates = {
          github_run_id: run.id,
          status,
          artifact_name: status === "success" ? "apk" : null,
          download_url: downloadUrl,
          updated_at: new Date().toISOString(),
          logs: status === "failed" ? [{ message: "GitHub Actions build failed. Open the run in GitHub Actions for the detailed log." }] : build.logs,
        };
        await admin.from("repo2apk_builds").update(updates).eq("id", build.id).eq("user_id", userId);
        Object.assign(build, updates);
        if (status === "failed") await admin.rpc("repo2apk_refund_generation", { p_request_id: build.id });
      }
    }
    return json({ build, runUrl: build.github_run_id ? `https://github.com/${githubRepo}/actions/runs/${build.github_run_id}` : null });
  }

  return json({ error: "Unknown action." }, 400);
});
