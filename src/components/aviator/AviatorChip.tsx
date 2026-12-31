// Lucky Pilot's coin: a gold coin with a small red plane engraved on it.
import { useId } from "react";

export function AviatorChip({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
      <defs>
        <radialGradient id={`g-${id}`} cx="35%" cy="30%" r="80%">
          <stop offset="0%" stopColor="#FFF3C4" />
          <stop offset="45%" stopColor="#F7C548" />
          <stop offset="85%" stopColor="#C98A12" />
          <stop offset="100%" stopColor="#8A5A06" />
        </radialGradient>
      </defs>
      <circle cx="50" cy="50" r="48" fill={`url(#g-${id})`} />
      <circle cx="50" cy="50" r="38" fill="none" stroke="#8A5A06" strokeOpacity=".55" strokeWidth="2.5" />
      <circle cx="50" cy="50" r="33" fill="none" stroke="#FFF3C4" strokeOpacity=".5" strokeWidth="1" strokeDasharray="2 3" />
      <g transform="translate(50 52) rotate(-18)">
        <path d="M-22 2 L14 -3 Q22 -3 24 1 Q22 5 14 5 L-22 4 Z" fill="#E5233B" />
        <path d="M-4 0 L6 -16 L11 -16 L7 1 Z" fill="#C3132F" />
        <path d="M-2 3 L8 17 L12 17 L8 3 Z" fill="#C3132F" />
        <path d="M-22 2 L-26 -9 L-20 -9 L-14 1 Z" fill="#C3132F" />
        <circle cx="25" cy="1" r="2.2" fill="#FFF3C4" />
      </g>
    </svg>
  );
}
