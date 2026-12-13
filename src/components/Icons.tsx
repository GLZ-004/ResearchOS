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

export function SidebarIcon() {
  return <svg width="17" height="17" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
    <rect x="1.5" y="2.5" width="15" height="13" rx="2" /><path d="M7 3v12"/>
  </svg>;
}

export function EditIcon() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" aria-hidden="true">
    <path d="m2 14 3.3-.7 8.3-8.4a1.3 1.3 0 0 0 0-1.8l-.7-.7a1.3 1.3 0 0 0-1.8 0l-8.4 8.3L2 14Z M9.6 4l2.5 2.5"/>
  </svg>;
}
