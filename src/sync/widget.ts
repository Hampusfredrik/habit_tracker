// The private link for the iPhone widget. The server keeps only a hash of the
// secret code (habit_widget_tokens), so a new code can be shown once, when it
// is made; making another replaces it, removing it turns the link off.
import { pushContext } from './controller';
import { syncConfig } from './config';

/** The widget's address with a code in it. */
export function widgetUrl(token: string): string | null {
  const cfg = syncConfig();
  return cfg ? `${cfg.url.replace(/\/+$/, '')}/functions/v1/habit_widget?token=${token}` : null;
}

/** When the signed-in user's code was made, or null if there is none. Throws offline. */
export async function widgetCodeMadeAt(): Promise<string | null> {
  const ctx = pushContext();
  if (!ctx) return null;
  const { data, error } = await ctx.client.from('habit_widget_tokens').select('created_at').eq('user_id', ctx.userId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.created_at as string | undefined) ?? null;
}

/** Make a new code (replacing any old one) and return the widget's address. */
export async function newWidgetLink(): Promise<string> {
  const ctx = pushContext();
  if (!ctx) throw new Error('not signed in');
  const { data, error } = await ctx.client.rpc('habit_widget_new_token');
  if (error) throw new Error(error.message);
  const url = widgetUrl(String(data));
  if (!url) throw new Error('no sync config');
  return url;
}

/** Turn the widget link off. */
export async function removeWidgetLink(): Promise<void> {
  const ctx = pushContext();
  if (!ctx) throw new Error('not signed in');
  const { error } = await ctx.client.rpc('habit_widget_revoke');
  if (error) throw new Error(error.message);
}
