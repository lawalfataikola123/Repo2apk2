import { useCallback, useEffect, useState } from 'react';
import { CreditCard, LogIn, UserPlus, ShieldCheck, Loader2, Coins, Gift } from 'lucide-react';
import { authApi, paymentApi } from '../utils/api.js';

function money(amount, currency = 'USD') {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount);
}

export default function PaymentPanel() {
  const [plans, setPlans] = useState([]);
  const [generationPlan, setGenerationPlan] = useState(null);
  const [session, setSession] = useState(() => authApi.getSession());
  const [entitlement, setEntitlement] = useState(null);
  const [wallet, setWallet] = useState(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState('login');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const adBridge = window.Repo2APKAds;
    if (adBridge?.setAdFree) adBridge.setAdFree(session ? entitlement?.active !== false : false);
  }, [entitlement?.active, session]);

  const loadWallet = useCallback(async () => {
    if (!authApi.getSession()) { setWallet(null); return null; }
    try {
      const result = await paymentApi.getGenerationWallet();
      setWallet(result.wallet || null);
      return result.wallet || null;
    } catch (e) {
      setError(e.message);
      return null;
    }
  }, []);

  const loadEntitlement = useCallback(async () => {
    if (!authApi.getSession()) {
      setEntitlement(null);
      setWallet(null);
      return;
    }
    try {
      const result = await paymentApi.getEntitlement();
      setEntitlement(result.entitlement);
    } catch (e) {
      setEntitlement(null);
      setError(e.message);
    }
    await loadWallet();
  }, [loadWallet]);

  useEffect(() => {
    paymentApi.getConfig().then(result => {
      setPlans(result.plans || []);
      setGenerationPlan(result.generation || null);
    }).catch(e => setError(e.message));
    const params = new URLSearchParams(window.location.search);
    if (params.get('payment') === 'success') setMessage('Payment verified. Your generation credit or plan is active.');
    if (params.get('payment') === 'failed') setError('Payment was not confirmed. No credit was added.');
    loadEntitlement();
    const refresh = () => loadEntitlement();
    window.addEventListener('repo2apk:entitlement-refresh', refresh);
    window.addEventListener('repo2apk:wallet-refresh', loadWallet);
    return () => {
      window.removeEventListener('repo2apk:entitlement-refresh', refresh);
      window.removeEventListener('repo2apk:wallet-refresh', loadWallet);
    };
  }, [loadEntitlement, loadWallet]);

  const authenticate = async (e) => {
    e.preventDefault();
    setBusy('auth'); setError(''); setMessage('');
    try {
      const result = mode === 'register'
        ? await authApi.register(email.trim(), password)
        : await authApi.login(email.trim(), password);
      setSession(authApi.getSession());
      setMessage(mode === 'register' ? 'Account created and signed in.' : 'Signed in successfully.');
      await loadEntitlement();
    } catch (e) { setError(e.message); }
    finally { setBusy(''); }
  };

  const checkout = async (planId) => {
    setBusy(planId); setError('');
    try {
      const result = await paymentApi.checkout(planId);
      window.location.assign(result.checkoutUrl);
    } catch (e) { setError(e.message); setBusy(''); }
  };

  const watchRewardedAd = async (format = 'rewarded') => {
    const bridge = window.Repo2APKAds;
    const bridgeMethod = format === 'rewarded-interstitial' ? bridge?.postRewardedInterstitial : bridge?.postMessage;
    if (!bridgeMethod) {
      setError('Rewarded ads are available in the Repo2APK Android app. Open this site in the app to watch one.');
      return;
    }
    setBusy('ad'); setError(''); setMessage('');
    try {
      const adSession = await paymentApi.createAdSession();
      const startingCredits = Number(wallet?.credits || 0);
      let handled = false;
      window.repo2apkRewardedAdResult = async (earned) => {
        if (handled) return;
        handled = true;
        if (!earned) {
          setMessage('Ad closed without a reward.');
          setBusy('');
          delete window.repo2apkRewardedAdResult;
          return;
        }
        setMessage('Ad completed. Waiting for AdMob to verify the reward…');
        for (let attempt = 0; attempt < 12; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 2500));
          const latest = await loadWallet();
          if (Number(latest?.credits || 0) > startingCredits) {
            setMessage('Reward verified. 1 generation credit added.');
            setBusy('');
            delete window.repo2apkRewardedAdResult;
            return;
          }
        }
        setMessage('Ad completed. The reward is still processing; refresh your credits shortly.');
        setBusy('');
        delete window.repo2apkRewardedAdResult;
      };
      if (format === 'rewarded-interstitial') bridge.postRewardedInterstitial(adSession.sessionId);
      else bridge.postMessage(adSession.sessionId);
    } catch (e) {
      setError(e.message);
      setBusy('');
      delete window.repo2apkRewardedAdResult;
    }
  };

  const signOut = () => {
    authApi.signOut();
    setSession(null);
    setEntitlement(null);
    setWallet(null);
    setMessage('Signed out.');
  };

  return (
    <section className="glass-panel rounded-2xl p-5 space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-gray-200 flex items-center gap-2">
          <ShieldCheck size={15} className="text-neon-green" /> Repo2APK access
        </h2>
        <p className="text-xs text-gray-500 mt-1">3 free builds. After that, pay for one build or watch a rewarded ad for one credit.</p>
      </div>

      {session ? (
        <div className="rounded-lg bg-white/5 border border-white/5 p-3 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-gray-200">
              {entitlement?.active
                ? entitlement.lifetime ? 'Lifetime access active' : 'Monthly access active'
                : 'Generation access'}
            </p>
            <button type="button" onClick={signOut} className="text-xs text-gray-500 hover:text-gray-200">Sign out</button>
          </div>
          {wallet && (
            <div className="flex items-center gap-3 text-xs text-gray-400">
              <span>{wallet.freeRemaining} free build{wallet.freeRemaining === 1 ? '' : 's'} left</span>
              <span className="text-neon-green flex items-center gap-1"><Coins size={13}/>{wallet.credits} credit{wallet.credits === 1 ? '' : 's'}</span>
            </div>
          )}
          {entitlement?.expiresAt && <p className="text-xs text-gray-500">Plan expires {new Date(entitlement.expiresAt).toLocaleDateString()}</p>}
        </div>
      ) : (
        <form onSubmit={authenticate} className="space-y-3">
          <div className="flex gap-2">
            <button type="button" onClick={() => setMode('login')} className={`flex-1 rounded-lg py-2 text-xs ${mode === 'login' ? 'bg-neon-green/10 text-neon-green' : 'bg-white/5 text-gray-500'}`}><LogIn size={13} className="inline mr-1"/> Sign in</button>
            <button type="button" onClick={() => setMode('register')} className={`flex-1 rounded-lg py-2 text-xs ${mode === 'register' ? 'bg-neon-green/10 text-neon-green' : 'bg-white/5 text-gray-500'}`}><UserPlus size={13} className="inline mr-1"/> Create account</button>
          </div>
          <input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="Email address" autoComplete="email" className="w-full rounded-lg bg-surface-800 border border-white/10 px-3 py-3 text-sm text-white outline-none focus:border-neon-green/40"/>
          <input type="password" required minLength={8} value={password} onChange={e => setPassword(e.target.value)} placeholder="Password (8+ characters)" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} className="w-full rounded-lg bg-surface-800 border border-white/10 px-3 py-3 text-sm text-white outline-none focus:border-neon-green/40"/>
          <button disabled={!!busy} className="btn-secondary w-full text-sm" type="submit">{busy ? 'Please wait…' : mode === 'register' ? 'Create account' : 'Sign in'}</button>
        </form>
      )}

      {session && (
        <div className="space-y-2">
          <button type="button" onClick={() => checkout('generation')} disabled={!!busy || !generationPlan} className="btn-primary w-full flex items-center justify-between gap-3 text-sm">
            <span className="flex items-center gap-2"><CreditCard size={15}/>Pay for 1 generation</span>
            <span className="flex items-center gap-2">{generationPlan ? money(generationPlan.amount, generationPlan.currency) : 'Loading…'} {busy === 'generation' && <Loader2 size={14} className="animate-spin"/>}</span>
          </button>
          {!entitlement?.active && (
            <>
              <button type="button" onClick={() => watchRewardedAd('rewarded')} disabled={!!busy} className="btn-secondary w-full flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-2"><Gift size={15}/>Watch rewarded ad for 1 generation</span>
                {busy === 'ad' && <Loader2 size={14} className="animate-spin"/>}
              </button>
              <button type="button" onClick={() => watchRewardedAd('rewarded-interstitial')} disabled={!!busy} className="btn-secondary w-full flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-2"><Gift size={15}/>Watch rewarded interstitial for 1 generation</span>
              </button>
            </>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-2">
        {plans.map(plan => (
          <button key={plan.id} type="button" onClick={() => checkout(plan.id)} disabled={!!busy || !session || entitlement?.lifetime} className="btn-primary w-full flex items-center justify-between gap-3 text-sm">
            <span className="flex items-center gap-2"><CreditCard size={15}/>{plan.id === 'monthly' ? 'Monthly · 30 days' : 'Lifetime'}</span>
            <span className="flex items-center gap-2">{money(plan.amount, plan.currency)} {busy === plan.id && <Loader2 size={14} className="animate-spin"/>}</span>
          </button>
        ))}
      </div>
      {!session && <p className="text-[11px] text-gray-500">Sign in or create an account to use free builds, purchase credits, or watch a rewarded ad.</p>}
      {entitlement?.active && <p className="text-xs text-neon-green">Paid access active. Standard ads and rewarded-ad prompts are disabled.</p>}
      {message && <p className="text-xs text-neon-green">{message}</p>}
      {error && <p className="text-xs text-red-400">{error}</p>}
      <p className="text-[11px] text-gray-600">Flutterwave payments are verified server-side. AdMob credits are granted only after a verified rewarded-ad callback.</p>
    </section>
  );
}
