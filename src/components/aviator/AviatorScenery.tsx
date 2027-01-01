import type { ReactNode } from "react";

/**
 * A different world under each plane, scrolling past while it flies:
 * 1 Lucky Pilot – night city, 2 Jet Rush – mountains and sea,
 * 3 Rocket X – outer space, 4 Sky Hawk – desert at sunset.
 * Every layer is drawn twice side by side and slides left, so it loops without a seam.
 */

type Layer = { speed: number; opacity?: number; art: ReactNode };
type Scene = { sky: string; stars?: boolean; layers: Layer[] };

// Small seeded random so the art is the same on every render and device.
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

function Cloud({ x, y, s, fill = "#fff" }: { x: number; y: number; s: number; fill?: string }) {
  return (
    <g fill={fill}>
      <ellipse cx={x} cy={y} rx={6 * s} ry={2.2 * s} />
      <ellipse cx={x - 3 * s} cy={y - 1 * s} rx={3 * s} ry={2 * s} />
      <ellipse cx={x + 2.5 * s} cy={y - 1.6 * s} rx={3.4 * s} ry={2.6 * s} />
    </g>
  );
}

function clouds(seed: number, n: number, yMin: number, yMax: number, fill?: string) {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    const s = 0.6 + r() * 0.8;
    const x = 8 + (i * 84) / Math.max(1, n - 1) + (r() - 0.5) * 6;
    return <Cloud key={i} x={Math.min(92, Math.max(8, x))} y={yMin + r() * (yMax - yMin)} s={s} fill={fill} />;
  });
}

function buildings(seed: number, base: number, minH: number, maxH: number, w: number, fill: string, windows?: string) {
  const r = rng(seed);
  const out: ReactNode[] = [];
  let x = 0;
  let i = 0;
  while (x < 100) {
    const bw = Math.min(w * (0.7 + r() * 0.8), 100 - x);
    const h = minH + r() * (maxH - minH);
    out.push(<rect key={`b${i}`} x={x} y={base - h} width={bw + 0.2} height={h + 1} fill={fill} />);
    if (windows) {
      for (let wy = base - h + 1.5; wy < base - 1.5; wy += 2.2)
        for (let wx = x + 0.9; wx < x + bw - 0.9; wx += 1.6)
          if (r() > 0.55) out.push(<rect key={`w${i}-${wx.toFixed(1)}-${wy.toFixed(1)}`} x={wx} y={wy} width={0.7} height={0.9} fill={windows} />);
    }
    x += bw + (r() > 0.7 ? 1 : 0);
    i++;
  }
  return out;
}

const SCENES: Record<number, Scene> = {
  // Lucky Pilot: over a city at night
  1: {
    sky: "linear-gradient(180deg,#0b1240 0%,#1a1250 55%,#3a1440 100%)",
    stars: true,
    layers: [
      { speed: 60, art: <circle cx="78" cy="12" r="4.5" fill="#ffe9c2" opacity="0.85" /> },
      { speed: 38, opacity: 0.18, art: clouds(11, 4, 10, 26) },
      { speed: 26, art: buildings(3, 62, 8, 20, 6, "#1d1d5c") },
      { speed: 12, art: buildings(7, 62, 4, 13, 7, "#0c0b2e", "#ffcf6b") },
    ],
  },
  // Jet Rush: over snowy mountains and the sea
  2: {
    sky: "linear-gradient(180deg,#0a3a78 0%,#1466b0 55%,#5fb2e6 100%)",
    layers: [
      { speed: 70, art: <circle cx="20" cy="12" r="5" fill="#fff6d8" opacity="0.7" /> },
      { speed: 40, opacity: 0.55, art: clouds(21, 5, 8, 24) },
      {
        speed: 28,
        art: (
          <g>
            <path d="M0 50 L10 34 L18 44 L30 26 L42 46 L54 30 L66 44 L78 24 L90 42 L100 50 Z" fill="#1d4f86" />
            <path d="M30 26 L27 31 L33 31 Z M78 24 L75 29 L81 29 Z M54 30 L52 33 L56 33 Z" fill="#eaf4ff" />
          </g>
        ),
      },
      {
        speed: 11,
        art: (
          <g>
            <rect x="0" y="50" width="100" height="12" fill="#0c3566" />
            {Array.from({ length: 9 }, (_, i) => (
              <path key={i} d={`M${i * 11 + 2} ${53 + (i % 3) * 2.5} q2 -1 4 0 t4 0`} stroke="#8fd0ff" strokeWidth="0.35" fill="none" opacity="0.6" />
            ))}
          </g>
        ),
      },
      { speed: 16, opacity: 0.9, art: clouds(29, 3, 40, 48) },
    ],
  },
  // Rocket X: through outer space
  3: {
    sky: "radial-gradient(70% 60% at 70% 30%,#3b1173 0%,transparent 70%),linear-gradient(180deg,#0a0420 0%,#12062e 60%,#1d0a3e 100%)",
    stars: true,
    layers: [
      {
        speed: 90,
        art: (
          <g>
            <circle cx="72" cy="18" r="8" fill="#b46cff" />
            <circle cx="69" cy="15" r="8" fill="#d8a8ff" opacity="0.35" />
            <ellipse cx="72" cy="18" rx="14" ry="2.6" fill="none" stroke="#f0c4ff" strokeWidth="0.8" opacity="0.8" transform="rotate(-14 72 18)" />
            <circle cx="22" cy="40" r="3" fill="#6fd3ff" opacity="0.8" />
          </g>
        ),
      },
      {
        speed: 18,
        art: (() => {
          const r = rng(5);
          return Array.from({ length: 14 }, (_, i) => {
            const x = r() * 90;
            const y = r() * 60;
            return <line key={i} x1={x} y1={y} x2={x + 5} y2={y} stroke="#e9d5ff" strokeWidth="0.25" opacity="0.55" />;
          });
        })(),
      },
      {
        speed: 10,
        art: (() => {
          const r = rng(17);
          return Array.from({ length: 6 }, (_, i) => {
            const x = 8 + i * 16 + r() * 6;
            const y = 44 + r() * 14;
            const s = 1 + r() * 1.6;
            return (
              <g key={i} transform={`translate(${x} ${y}) rotate(${r() * 90})`}>
                <path d={`M${-2 * s} 0 L${-1 * s} ${-1.6 * s} L${1.4 * s} ${-1.4 * s} L${2 * s} ${0.3 * s} L${0.6 * s} ${1.6 * s} L${-1.4 * s} ${1.3 * s} Z`} fill="#4a3168" />
                <circle cx={-0.3 * s} cy={-0.3 * s} r={0.4 * s} fill="#2e1d45" />
              </g>
            );
          });
        })(),
      },
    ],
  },
  // Sky Hawk: over the desert at sunset
  4: {
    sky: "linear-gradient(180deg,#2a1248 0%,#a3365a 45%,#ff8a3c 80%,#ffc061 100%)",
    layers: [
      {
        speed: 80,
        art: (
          <g>
            <circle cx="50" cy="44" r="12" fill="#ffd36b" opacity="0.9" />
            <circle cx="50" cy="44" r="17" fill="#ffd36b" opacity="0.15" />
          </g>
        ),
      },
      { speed: 44, opacity: 0.35, art: clouds(41, 4, 8, 22, "#ffd0b0") },
      {
        speed: 26,
        art: (
          <g fill="#7a2c3a">
            <path d="M0 52 Q15 44 30 50 T60 48 T100 52 V62 H0 Z" />
            <path d="M62 48 L70 38 L78 48 Z M74 48 L79 42 L84 48 Z" fill="#8e3a3c" />
          </g>
        ),
      },
      {
        speed: 12,
        art: (
          <g fill="#3a1424">
            <path d="M0 56 Q20 50 40 55 T80 54 T100 56 V62 H0 Z" />
            {[14, 52, 86].map((x) => (
              <path key={x} d={`M${x} 55 v-6 m0 2 h-2 v-2 m2 3 h2 v-3`} stroke="#3a1424" strokeWidth="0.9" strokeLinecap="round" fill="none" />
            ))}
          </g>
        ),
      },
    ],
  },
};

export function AviatorScenery({ track, moving }: { track: number; moving: boolean }) {
  const scene = SCENES[track] ?? SCENES[1]!;
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" style={{ background: scene.sky }} aria-hidden>
      {scene.stars && <div className="lp-stars absolute inset-0 opacity-80" />}
      {scene.layers.map((l, i) => (
        <div
          key={`${track}-${i}`}
          className="lp-scroll absolute inset-y-0 left-0 flex w-[200%]"
          style={{ animationDuration: `${l.speed}s`, animationPlayState: moving ? "running" : "paused", opacity: l.opacity ?? 1 }}
        >
          {[0, 1].map((k) => (
            <svg key={k} viewBox="0 0 100 62" preserveAspectRatio="none" className="h-full w-1/2 shrink-0">
              {l.art}
            </svg>
          ))}
        </div>
      ))}
      {/* Keeps the multiplier and the curve easy to read over the scenery */}
      <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-black/10 to-black/35" />
    </div>
  );
}
