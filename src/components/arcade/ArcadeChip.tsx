// The arcade's own coin: a neon token with a joystick on it.
import { useId } from "react";

export function ArcadeChip({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`r-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#67E8F9" />
          <stop offset="50%" stopColor="#A78BFA" />
          <stop offset="100%" stopColor="#F472B6" />
        </linearGradient>
        <radialGradient id={`f-${id}`} cx="40%" cy="35%" r="75%">
          <stop offset="0%" stopColor="#2A1B5E" />
          <stop offset="100%" stopColor="#0C0824" />
        </radialGradient>
      </defs>
      <circle cx="50" cy="50" r="48" fill={`url(#r-${id})`} />
      <circle cx="50" cy="50" r="40" fill={`url(#f-${id})`} />
      <circle cx="50" cy="50" r="34" fill="none" stroke={`url(#r-${id})`} strokeOpacity=".5" strokeWidth="1.5" strokeDasharray="3 4" />
      <rect x="28" y="60" width="44" height="12" rx="6" fill={`url(#r-${id})`} />
      <rect x="47" y="38" width="6" height="24" rx="3" fill="#E9E5FF" />
      <circle cx="50" cy="35" r="9" fill="#F472B6" />
      <circle cx="47" cy="32" r="3" fill="#FFFFFF" fillOpacity=".7" />
    </svg>
  );
}
