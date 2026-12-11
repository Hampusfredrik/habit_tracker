import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { sv } from '../i18n/sv';
import { ago } from '../lib/trackers';
import { useNow } from '../lib/useNow';
import { getRemote, signIn, signOut, syncNow, useSyncStatus } from '../sync/controller';
import type { Invite, Member } from '../sync/remote';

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
      </div>
      {st.householdId && <Sharing householdId={st.householdId} email={st.email ?? ''} />}
    </>
  );
}

function Sharing({ householdId, email }: { householdId: string; email: string }) {
  const ids = useId();
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = getRemote();
    if (!r) return;
    try {
      const [m, i] = await Promise.all([r.members(householdId), r.invites(householdId)]);
      setMembers(m);
      setInvites(i);
    } catch {
      // Offline: keep what we have.
    }
  }, [householdId]);
  useEffect(() => {
    void load();
  }, [load]);

  const invite = async (e: FormEvent) => {
    e.preventDefault();
    const a = address.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a)) {
      setNote(sv.settings.badEmail);
      return;
    }
    setBusy(true);
    try {
      await getRemote()?.invite(householdId, a);
      setAddress('');
      setNote(sv.settings.invited(a));
      await load();
    } catch {
      setNote(sv.settings.inviteFailed);
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async (id: string) => {
    try {
      await getRemote()?.withdrawInvite(id);
    } finally {
      await load();
    }
  };

  return (
    <div className="card stack">
      <span className="label">{sv.settings.sharing}</span>
      <span className="text">{sv.settings.sharingBody}</span>
      {members.length > 0 && (
        <ul className="member-list" aria-label={sv.settings.members}>
          {members.map((m) => (
            <li key={m.user_id}>
              <span className="member-email">{m.email ?? '–'}</span>
              <span className="hint">{[m.role === 'owner' ? sv.settings.owner : '', m.email === email ? sv.settings.you : ''].filter(Boolean).join(', ')}</span>
            </li>
          ))}
          {invites.map((i) => (
            <li key={i.id}>
              <span className="member-email">{i.email}</span>
              <span className="hint">{sv.settings.pending}</span>
              <button type="button" className="text-btn danger" aria-label={sv.settings.withdrawAria(i.email)} onClick={() => void withdraw(i.id)}>{sv.settings.withdraw}</button>
            </li>
          ))}
        </ul>
      )}
      <form className="field" onSubmit={invite}>
        <label htmlFor={`${ids}-invite`} className="label">{sv.settings.inviteEmail}</label>
        <div className="invite-row">
          <input id={`${ids}-invite`} className="input" type="email" inputMode="email" autoCapitalize="none" autoComplete="off"
            value={address} onChange={(e) => { setAddress(e.target.value); setNote(''); }} />
          <button type="submit" className="btn-primary small" disabled={busy || !address.trim()}>{sv.settings.invite}</button>
        </div>
      </form>
      {note && <span className="status-note" role="status">{note}</span>}
    </div>
  );
}
