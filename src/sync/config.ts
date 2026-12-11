// Sync is on only when all three build-time variables are set (BUILD_BRIEF §7.1).
// The URL and the publishable key are public by design; Row Level Security
// protects the data. Never put a secret or service-role key here.

export interface SyncConfig {
  url: string;
  key: string;
}

export function syncConfig(env: Record<string, string | undefined> = import.meta.env): SyncConfig | null {
  const url = env.VITE_SUPABASE_URL?.trim();
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  const on = env.VITE_SYNC_ENABLED?.trim() === 'true';
  return on && url && key ? { url, key } : null;
}
