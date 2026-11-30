# Repo2APK generation access and rewarded ads

## Access rules

- Signed-in users receive 3 free build attempts.
- An active monthly/lifetime plan continues to allow builds.
- After free builds are used, one Flutterwave generation checkout adds 1 credit.
- A completed AdMob rewarded ad adds 1 credit only after the AdMob server-side verification callback is signature-verified.
- A build that fails after dispatch is refunded when its status is checked. A failed GitHub dispatch is refunded immediately.

The default single-generation price is **1.00 USD**. Set the Supabase function secrets below to change it:
- `REPO2APK_GENERATION_PRICE` (numeric amount, e.g. `0.50`)
- `REPO2APK_GENERATION_CURRENCY` (ISO currency, e.g. `USD` or `NGN`)

## GitHub Actions secrets

Add these repository secrets:

- `SUPABASE_DB_PASSWORD`: the project's database password, used by the migration deployment workflow.
- `ADMOB_APP_ID`: the AdMob app ID for the Repo2APK Android app (format `ca-app-pub-…~…`).
- `ADMOB_REWARDED_AD_UNIT_ID`: the rewarded ad unit ID for Repo2APK (format `ca-app-pub-…/…`).
- Optional: `REPO2APK_GENERATION_PRICE` and `REPO2APK_GENERATION_CURRENCY`.

The URL-to-APK workflow falls back to Google's test AdMob app/ad-unit IDs if the two AdMob secrets are missing. Test ads are for development, not monetization.

## AdMob SSV configuration

In AdMob, open the Repo2APK rewarded ad unit and configure its server-side verification callback URL to:

`https://zrxfvgujugfhsltlhzem.supabase.co/functions/v1/repo2apk-payments?action=admob-ssv`

Enable server-side verification for the rewarded ad unit. The app passes a short-lived server-created session ID as `custom_data`. The Supabase payment function verifies the callback's ECDSA signature against Google's verifier keys, checks the configured ad unit and reward amount, then grants the credit idempotently.

Use an ad unit configured to reward **1** item per completed ad. Set the exact ad unit ID as the `ADMOB_REWARDED_AD_UNIT_ID` Supabase function secret.

## Deployment

The Supabase deployment workflow applies new migrations and deploys both Edge Functions on main. It requires the existing `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF`, and `REPO2APK_GITHUB_TOKEN` secrets plus `SUPABASE_DB_PASSWORD`. Flutterwave's existing `FLUTTERWAVE_SECRET_KEY` and `FLUTTERWAVE_WEBHOOK_HASH` secrets remain in Supabase and are not copied into GitHub.
