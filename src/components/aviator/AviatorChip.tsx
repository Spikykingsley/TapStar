// The aviator's own coin: a gold-and-emerald aviator chip with an engraved clover.
import { useId } from "react";

const NOTCHES = Array.from({ length: 8 }, (_, i) => i * 45);

export function AviatorChip({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
      <defs>
        <radialGradient id={`g-${id}`} cx="35%" cy="30%" r="80%">
          <stop offset="0%" stopColor="#FFF4CF" />
          <stop offset="40%" stopColor="#E6C36A" />
          <stop offset="80%" stopColor="#B08327" />
          <stop offset="100%" stopColor="#6E4C10" />
        </radialGradient>
        <radialGradient id={`f-${id}`} cx="40%" cy="35%" r="75%">
          <stop offset="0%" stopColor="#1F8A63" />
          <stop offset="100%" stopColor="#063B29" />
        </radialGradient>
      </defs>
      <circle cx="50" cy="50" r="48" fill={`url(#g-${id})`} />
      {NOTCHES.map((a) => (
        <rect key={a} x="45" y="2" width="10" height="13" rx="2" fill="#0B4A33" transform={`rotate(${a} 50 50)`} />
      ))}
      <circle cx="50" cy="50" r="33" fill={`url(#f-${id})`} stroke="#E6C36A" strokeWidth="2.5" />
      <circle cx="50" cy="50" r="27" fill="none" stroke="#E6C36A" strokeOpacity=".45" strokeWidth="1" strokeDasharray="2 3" />
      <g fill="#F1D78A">
        <circle cx="50" cy="40" r="7" />
        <circle cx="40" cy="50" r="7" />
        <circle cx="60" cy="50" r="7" />
        <circle cx="50" cy="60" r="7" />
      </g>
      <circle cx="50" cy="50" r="3" fill="#0B4A33" />
      <ellipse cx="38" cy="26" rx="14" ry="5" fill="#fff" opacity=".22" transform="rotate(-25 38 26)" />
    </svg>
  );
}
