export function InboxIQMark({ className = 'logo-mark' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" role="img" aria-label="InboxIQ">
      <rect width="64" height="64" rx="16" fill="currentColor" />
      <rect x="11" y="18" width="42" height="30" rx="5" fill="#fff" />
      <path d="M14.5 22.5 32 35.5 49.5 22.5" fill="none" stroke="#047857" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="46.5" cy="45.5" r="11.5" fill="#065f46" />
      <path d="M41.2 45.6 45 49.3 52.2 41.4" fill="none" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="logo">
      <InboxIQMark />
      <span className="logo-word">InboxIQ</span>
    </span>
  );
}
