export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="card empty">
      <span className="empty-title">{title}</span>
      <span className="empty-body">{body}</span>
    </div>
  );
}
