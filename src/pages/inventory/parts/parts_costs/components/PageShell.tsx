export function PageShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="h-screen flex bg-[var(--app-bg)] text-slate-900">{children}</div>
  );
}
