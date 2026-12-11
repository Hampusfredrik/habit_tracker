import { useId, useState, type FormEvent } from 'react';
import { sv } from '../i18n/sv';
import { FEEDBACK_MAX, sendFeedback, useSyncStatus } from '../sync/controller';

/** Settings → Feedback: a text box that sends to the habit_feedback table. */
export function FeedbackSection() {
  const ids = useId();
  const st = useSyncStatus();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const canSend = st.configured && !!st.email;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    const res = await sendFeedback(text);
    setBusy(false);
    if (res === 'ok') setText('');
    setNote(res === 'ok' ? sv.settings.feedbackSent : res === 'offline' ? sv.settings.feedbackOffline : sv.settings.feedbackFailed);
  };

  return (
    <form className="card stack" onSubmit={submit}>
      <span className="text">{sv.settings.feedbackBody}</span>
      {canSend ? (
        <>
          <div className="field">
            <label htmlFor={`${ids}-fb`} className="label">{sv.settings.feedbackLabel}</label>
            <textarea id={`${ids}-fb`} className="input textarea" rows={4} maxLength={FEEDBACK_MAX} value={text}
              placeholder={sv.settings.feedbackPlaceholder} onChange={(e) => { setText(e.target.value); setNote(''); }} />
          </div>
          <button type="submit" className="btn-primary small" disabled={busy || !text.trim()}>
            {busy ? sv.settings.feedbackSending : sv.settings.feedbackSend}
          </button>
        </>
      ) : (
        <span className="hint">{st.configured ? sv.settings.feedbackSignIn : sv.settings.feedbackOff}</span>
      )}
      {note && <span className="status-note" role="status">{note}</span>}
    </form>
  );
}
