/** Side view of the three-servo arm reaching toward a target (decorative). */
export default function ArmSketch() {
  return (
    <svg viewBox="0 0 320 220" className="h-full w-full" aria-hidden>
      <defs>
        <linearGradient id="armg" x1="0" x2="1"><stop offset="0" stopColor="#2dd4bf" /><stop offset="1" stopColor="#38bdf8" /></linearGradient>
        <radialGradient id="tg"><stop offset="0" stopColor="#fbbf24" stopOpacity="0.9" /><stop offset="1" stopColor="#fbbf24" stopOpacity="0" /></radialGradient>
      </defs>
      <line x1="10" y1="196" x2="310" y2="196" stroke="#1e293b" strokeWidth="2" />
      {[60, 110, 160, 210, 260].map((x) => <line key={x} x1={x} y1="196" x2={x - 14} y2="206" stroke="#1e293b" />)}
      <rect x="70" y="170" width="80" height="26" rx="4" fill="#1e293b" />
      <rect x="96" y="140" width="28" height="30" rx="3" fill="#2563eb" opacity="0.85" />
      <rect x="104" y="92" width="12" height="50" rx="3" fill="#cbd5e1" />
      <g className="arm-swing" style={{ transformOrigin: "110px 92px" }}>
        <rect x="110" y="86" width="130" height="12" rx="6" fill="url(#armg)" />
        <rect x="236" y="84" width="26" height="16" rx="3" fill="#334155" />
        <circle cx="268" cy="92" r="5" fill="#2dd4bf" />
      </g>
      <circle cx="110" cy="92" r="9" fill="#0f172a" stroke="#38bdf8" strokeWidth="2" />
      <circle cx="270" cy="62" r="22" fill="url(#tg)" className="animate-pulse" />
      <circle cx="270" cy="62" r="6" fill="#fbbf24" />
      <text x="110" y="214" textAnchor="middle" fontSize="9" fill="#64748b">base · MG996R</text>
      <text x="170" y="78" textAnchor="middle" fontSize="9" fill="#64748b">lift · MG90S</text>
      <text x="270" y="38" textAnchor="middle" fontSize="9" fill="#a16207">target</text>
    </svg>
  );
}
