import { sv } from '../i18n/sv';
import type { ThemePref } from '../lib/theme';

interface Props {
  theme: ThemePref;
  onTheme: (t: ThemePref) => void;
  persisted: boolean | null;
}

const THEMES: { value: ThemePref; label: string }[] = [
  { value: 'system', label: sv.settings.themeSystem },
  { value: 'light', label: sv.settings.themeLight },
  { value: 'dark', label: sv.settings.themeDark },
];

export function SettingsScreen({ theme, onTheme, persisted }: Props) {
  return (
    <>
      <h1 className="h1">{sv.tabs.settings}</h1>

      <section className="section">
        <h2 className="h2">{sv.settings.appearance}</h2>
        <div className="card stack">
          <div className="seg" role="group" aria-label={sv.settings.appearance}>
            {THEMES.map((t) => (
              <button key={t.value} type="button" aria-pressed={theme === t.value} onClick={() => onTheme(t.value)}>
                {t.label}
              </button>
            ))}
          </div>
          <span className="hint">{sv.settings.themeHint}</span>
        </div>
      </section>

      <section className="section">
        <h2 className="h2">{sv.settings.data}</h2>
        <div className="card stack">
          <span className="text">{sv.settings.dataLocal}</span>
          {persisted !== null && (
            <span className="hint">{persisted ? sv.settings.storagePersisted : sv.settings.storageNotPersisted}</span>
          )}
        </div>
      </section>

      <section className="section">
        <h2 className="h2">{sv.settings.sync}</h2>
        <div className="card stack">
          <span className="badge">{sv.settings.syncOff}</span>
        </div>
      </section>
    </>
  );
}
