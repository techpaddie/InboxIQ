const NODES = [
  { kind: 'mail', x: 7, y: 16, delay: '0s', dur: '16s' },
  { kind: 'check', x: 86, y: 14, delay: '1.4s', dur: '18s' },
  { kind: 'at', x: 18, y: 72, delay: '0.6s', dur: '20s' },
  { kind: 'smtp', x: 74, y: 68, delay: '2.2s', dur: '17s' },
  { kind: 'mx', x: 48, y: 10, delay: '0.9s', dur: '19s' },
  { kind: 'shield', x: 91, y: 46, delay: '1.1s', dur: '21s' },
  { kind: 'domain', x: 11, y: 44, delay: '2.8s', dur: '15s' },
  { kind: 'inbox', x: 62, y: 84, delay: '0.3s', dur: '18s' },
  { kind: 'pulse', x: 33, y: 28, delay: '1.8s', dur: '14s' },
  { kind: 'server', x: 54, y: 52, delay: '2.5s', dur: '22s' },
] as const;

const LINKS: [number, number][] = [[0, 8], [8, 4], [4, 1], [2, 6], [6, 9], [9, 3], [3, 7], [5, 1], [9, 8]];

function Icon({ kind }: { kind: (typeof NODES)[number]['kind'] }) {
  if (kind === 'mail') return <path d="M4 7h16v10H4zM4 7l8 6 8-6" />;
  if (kind === 'check') return <path d="M5 12.5 9.5 17 19 7" />;
  if (kind === 'at') return <><circle cx="12" cy="12" r="7.5" /><path d="M15.5 12a3.5 3.5 0 1 1-1-2.4V14a2 2 0 0 0 3.2 1.4" /></>;
  if (kind === 'smtp') return <path d="M5 8h14M5 12h10M5 16h12" />;
  if (kind === 'mx') return <path d="M6 17V7l6 6 6-6v10" />;
  if (kind === 'shield') return <path d="M12 3.5 19 6.5v5.2c0 4-2.8 6.8-7 8.3-4.2-1.5-7-4.3-7-8.3V6.5z" />;
  if (kind === 'domain') return <><circle cx="12" cy="12" r="8" /><path d="M4 12h16M12 4c2.4 2.6 2.4 13.4 0 16M12 4c-2.4 2.6-2.4 13.4 0 16" /></>;
  if (kind === 'inbox') return <path d="M4 13h4l2 3h4l2-3h4v6H4zM4 13l2.2-7h11.6L20 13" />;
  if (kind === 'pulse') return <path d="M3 12h4l2-5 3 10 2-5h7" />;
  return <><rect x="5" y="5" width="14" height="5" rx="1" /><rect x="5" y="14" width="14" height="5" rx="1" /><path d="M8 7.5h.01M8 16.5h.01" /></>;
}

export default function Ambient() {
  return (
    <div className="ambient" aria-hidden>
      <div className="ambient-grid" />
      <div className="ambient-glow ambient-glow-a" />
      <div className="ambient-glow ambient-glow-b" />
      <svg className="ambient-links" viewBox="0 0 100 100" preserveAspectRatio="none">
        {LINKS.map(([a, b], i) => (
          <line key={i} x1={NODES[a].x} y1={NODES[a].y} x2={NODES[b].x} y2={NODES[b].y} />
        ))}
      </svg>
      {NODES.map((n) => (
        <span key={n.kind} className={`ambient-node ambient-${n.kind}`} style={{ left: `${n.x}%`, top: `${n.y}%`, animationDelay: n.delay, animationDuration: n.dur }}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <Icon kind={n.kind} />
          </svg>
        </span>
      ))}
    </div>
  );
}
