export function Chevron({ open }: { open: boolean }) {
  return <svg className={`chevron ${open ? 'open' : ''}`} width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m6 4 4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

export function StatusIcon({ status }: { status: 'doing' | 'todo' | 'done' }) {
  return <svg className={`status-icon ${status}`} width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
    <circle cx="9" cy="9" r="6.5" stroke="currentColor" strokeWidth="1.4" />
    {status === 'doing' && <circle cx="9" cy="9" r="3.5" fill="currentColor" />}
    {status === 'done' && <path d="m5.7 9 2.1 2.1 4.5-4.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />}
  </svg>;
}

export function MoreIcon() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="8" r="1.2" /><circle cx="8" cy="8" r="1.2" /><circle cx="13" cy="8" r="1.2" /></svg>;
}
