import { useId, useState, type FormEvent } from 'react';
import { sv } from '../i18n/sv';
import { ContactsCard } from './ContactsCard';
import { WidgetCard } from './WidgetCard';
import { ago } from '../lib/trackers';
import { useNow } from '../lib/useNow';
import { signIn, signOut, syncNow, useSyncStatus } from '../sync/controller';

/** Settings → Synk och delning. */
export function AccountSection() {
  const st = useSyncStatus();
  if (!st.configured) {
    return (
      <div className="card stack">
        <span className="badge">{sv.settings.syncOff}</span>
      </div>
    );
  }
  if (!st.ready) return <div className="card stack"><span className="hint">{sv.settings.syncing}</span></div>;
  return st.email ? <SignedIn /> : <SignInForm />;
}

function SignInForm() {
  const ids = useId();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const res = await signIn(email, password);
    setBusy(false);
    if (res) setError(res === 'credentials' ? sv.settings.badCredentials : res === 'network' ? sv.settings.signInNetwork : sv.settings.signInFailed);
  };

  return (
    <form className="card stack" onSubmit={submit}>
      <span className="text">{sv.settings.signInBody}</span>
      <div className="field">
        <label htmlFor={`${ids}-email`} className="label">{sv.settings.email}</label>
        <input id={`${ids}-email`} className="input" type="email" autoComplete="username" inputMode="email" autoCapitalize="none"
          value={email} onChange={(e) => setEmail(e.target.value)} required />
      </div>
      <div className="field">
        <label htmlFor={`${ids}-pw`} className="label">{sv.settings.password}</label>
        <input id={`${ids}-pw`} className="input" type="password" autoComplete="current-password"
          value={password} onChange={(e) => setPassword(e.target.value)} required />
      </div>
      {error && <span className="status-note" role="alert">{error}</span>}
      <button type="submit" className="btn-primary small" disabled={busy || !email.trim() || !password}>
        {busy ? sv.settings.signingIn : sv.settings.signIn}
      </button>
    </form>
  );
}

function SignedIn() {
  const st = useSyncStatus();
  const now = useNow(30_000);
  const line = st.syncing
    ? sv.settings.syncing
    : st.error === 'offline'
      ? sv.settings.offline
      : st.error
        ? sv.settings.syncError(st.errorText ?? '')
        : st.lastSyncedAt
          ? sv.settings.syncedAgo(ago(new Date(st.lastSyncedAt).getTime(), now))
          : sv.settings.notSyncedYet;

  return (
    <>
      <div className="card stack">
        <span className="text ink">{sv.settings.signedInAs(st.email ?? '')}</span>
        <span className={st.error ? 'status-note' : 'hint-13 strong'} role="status">{line}</span>
        <div className="two-btns">
          <button type="button" className="btn-primary small" onClick={() => void syncNow()} disabled={st.syncing}>{sv.settings.syncNow}</button>
          <button type="button" className="btn-outline" onClick={() => void signOut()}>{sv.settings.signOut}</button>
        </div>
        <span className="hint">{sv.settings.signOutHint}</span>
        <span className="hint">{sv.settings.sharingHint}</span>
      </div>
      <ContactsCard />
      <WidgetCard />
    </>
  );
}
