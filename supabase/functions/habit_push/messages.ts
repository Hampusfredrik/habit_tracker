// Notification texts for to-do reminders (kept apart from index.ts so they can be tested).

/** "Kl. 14:00", "Om 15 min, kl. 14:00", "Om 1 tim, kl. 14:00", "I morgon kl. 14:00". */
export function todoBody(due_time: string, before: number): string {
  if (before <= 0) return `Kl. ${due_time}.`;
  if (before === 1440) return `I morgon kl. ${due_time}.`;
  if (before % 1440 === 0) return `Om ${before / 1440} dagar, kl. ${due_time}.`;
  if (before % 60 === 0) return `Om ${before / 60} tim, kl. ${due_time}.`;
  return `Om ${before} min, kl. ${due_time}.`;
}
