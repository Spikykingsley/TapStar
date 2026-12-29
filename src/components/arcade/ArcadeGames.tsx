// The five Arcade skill games. Each one runs on a canvas, shows its own score,
// and calls onEnd(score) once when the game is over. The server checks and pays the score.
import { useEffect, useRef, useState } from "react";
import type { ArcadeGameId } from "@/lib/arcade";

export interface GameProps {
  onEnd: (score: number) => void;
  /** Score target for a Challenge (shown on screen), 0 for a free game. */
  target: number;
}

const W = 320;
const H = 440;

/** A canvas drawn at the phone's pixel density, sized by CSS to the card's width. */
function useCanvas() {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const get = () => {
    const c = ref.current;
    if (!c) return null;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (c.width !== W * dpr) {
      c.width = W * dpr;
      c.height = H * dpr;
    }
    const g = c.getContext("2d");
    if (!g) return null;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return g;
  };
  return { ref, get };
}

/** Turns a pointer event into canvas coordinates. */
function pos(c: HTMLCanvasElement, e: { clientX: number; clientY: number }) {
  const r = c.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
}

function vibrate(ms = 15) {
  try {
    (window as any).Telegram?.WebApp?.HapticFeedback?.impactOccurred?.("light") ?? navigator.vibrate?.(ms);
  } catch {}
}

function bg(g: CanvasRenderingContext2D, top = "#120a2e", bottom = "#05030f") {
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, top);
  gr.addColorStop(1, bottom);
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);
}

function hud(g: CanvasRenderingContext2D, score: number, target: number, extra = "") {
  g.textAlign = "center";
  g.fillStyle = "rgba(255,255,255,.95)";
  g.font = "800 40px Orbitron, Inter, sans-serif";
  g.fillText(String(score), W / 2, 56);
  g.font = "700 12px Inter, sans-serif";
  g.fillStyle = "rgba(200,220,255,.75)";
  const line = [target > 0 ? (score >= target ? "🎯 Target reached!" : `🎯 Target ${target}`) : "", extra].filter(Boolean).join("  ·  ");
  if (line) g.fillText(line, W / 2, 76);
}

/** Wraps a game canvas with a "tap to start" cover, so nothing moves before the player is ready. */
function Frame({
  canvas,
  started,
  onStart,
  hint,
  children,
}: {
  canvas: React.RefObject<HTMLCanvasElement | null>;
  started: boolean;
  onStart: () => void;
  hint: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="relative mx-auto w-full max-w-[360px] select-none overflow-hidden rounded-3xl border border-cyan-300/30 shadow-[0_0_30px_rgba(34,211,238,0.18)]" style={{ touchAction: "none" }}>
      <canvas ref={canvas} className="block h-auto w-full" style={{ aspectRatio: `${W} / ${H}`, touchAction: "none" }} />
      {!started && (
        <button onClick={onStart} className="absolute inset-0 flex flex-col items-center justify-center bg-black/45 text-center backdrop-blur-[1px]">
          <span className="font-display text-2xl text-white">Tap to start</span>
          <span className="mt-2 max-w-[80%] text-sm text-cyan-100/90">{hint}</span>
        </button>
      )}
      {children}
    </div>
  );
}

/* ---------- Stack Tower ---------- */

export function StackTower({ onEnd, target }: GameProps) {
  const { ref, get } = useCanvas();
  const [started, setStarted] = useState(false);
  const tapRef = useRef<() => void>(() => {});
  useEffect(() => {
    const BH = 22;
    const blocks: { x: number; w: number; hue: number }[] = [{ x: 60, w: 200, hue: 190 }];
    let cur = { x: 0, w: 200, dir: 1, hue: 200 };
    let speed = 2.2;
    let score = 0;
    let over = false;
    let cam = 0;
    let falling: { x: number; y: number; w: number; vy: number; hue: number }[] = [];
    let perfect = 0;
    let raf = 0;
    const baseY = H - 40;
    const yOf = (i: number) => baseY - (i + 1) * BH + cam;
    const draw = () => {
      const g = get();
      if (!g) return;
      bg(g, "#0b1840", "#05030f");
      blocks.forEach((b, i) => {
        g.fillStyle = `hsl(${b.hue} 85% 58%)`;
        g.fillRect(b.x, yOf(i - 1) , b.w, BH - 2);
      });
      if (!over) {
        g.fillStyle = `hsl(${cur.hue} 90% 62%)`;
        g.fillRect(cur.x, yOf(blocks.length - 1), cur.w, BH - 2);
      }
      falling.forEach((f) => {
        g.fillStyle = `hsla(${f.hue} 85% 58% / .7)`;
        g.fillRect(f.x, f.y, f.w, BH - 2);
      });
      hud(g, score, target, perfect > 1 ? `Perfect ×${perfect}` : "");
    };
    const loop = () => {
      if (started && !over) {
        cur.x += cur.dir * speed;
        if (cur.x + cur.w > W + 30) cur.dir = -1;
        if (cur.x < -30) cur.dir = 1;
      }
      const want = Math.max(0, (blocks.length - 12) * BH);
      cam += (want - cam) * 0.1;
      falling = falling.filter((f) => f.y < H + 40);
      falling.forEach((f) => {
        f.vy += 0.5;
        f.y += f.vy;
      });
      draw();
      raf = requestAnimationFrame(loop);
    };
    tapRef.current = () => {
      if (over) return;
      const top = blocks[blocks.length - 1]!;
      const left = Math.max(top.x, cur.x);
      const right = Math.min(top.x + top.w, cur.x + cur.w);
      let w = right - left;
      const y = yOf(blocks.length - 1);
      if (w <= 0) {
        over = true;
        falling.push({ x: cur.x, y, w: cur.w, vy: 0, hue: cur.hue });
        vibrate(60);
        setTimeout(() => onEnd(score), 700);
        return;
      }
      let x = left;
      if (Math.abs(cur.x - top.x) < 4) {
        // Perfect drop: keeps the full width.
        x = top.x;
        w = top.w;
        perfect++;
      } else {
        perfect = 0;
        if (cur.x < top.x) falling.push({ x: cur.x, y, w: top.x - cur.x, vy: 0, hue: cur.hue });
        else falling.push({ x: right, y, w: cur.x + cur.w - right, vy: 0, hue: cur.hue });
      }
      blocks.push({ x, w, hue: cur.hue });
      score++;
      vibrate();
      speed = Math.min(6, 2.2 + score * 0.12);
      cur = { x: cur.dir > 0 ? -w + 10 : W - 10, w, dir: cur.dir > 0 ? 1 : -1, hue: (cur.hue + 9) % 360 };
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started]);
  return (
    <div onPointerDown={() => started && tapRef.current()}>
      <Frame canvas={ref} started={started} onStart={() => setStarted(true)} hint="Tap anywhere to drop the moving block on the tower. Miss and it's over." />
    </div>
  );
}

/* ---------- Fruit Slice ---------- */

const FRUITS = ["🍉", "🍊", "🍎", "🍍", "🥝", "🍋", "🍑", "🍇"];

export function FruitSlice({ onEnd, target }: GameProps) {
  const { ref, get } = useCanvas();
  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (!started) {
      const g = get();
      if (g) {
        bg(g, "#1a0b2e", "#06030c");
        hud(g, 0, target, "❤️❤️❤️");
      }
      return;
    }
    type Item = { x: number; y: number; vx: number; vy: number; r: number; e: string; bomb: boolean; cut: boolean; t: number };
    let items: Item[] = [];
    let trail: { x: number; y: number; t: number }[] = [];
    let splats: { x: number; y: number; t: number; e: string }[] = [];
    let score = 0;
    let lives = 3;
    let over = false;
    let next = 0;
    let t0 = performance.now();
    let raf = 0;
    let down = false;
    const c = ref.current!;
    const spawn = (now: number) => {
      const level = Math.min(1, (now - t0) / 90_000);
      const n = 1 + Math.floor(Math.random() * (2 + level * 3));
      for (let i = 0; i < n; i++) {
        const bomb = Math.random() < 0.12 + level * 0.1;
        items.push({
          x: 40 + Math.random() * (W - 80),
          y: H + 30,
          vx: (Math.random() - 0.5) * 3,
          vy: -(10.5 + Math.random() * 3),
          r: 22,
          e: bomb ? "💣" : FRUITS[Math.floor(Math.random() * FRUITS.length)]!,
          bomb,
          cut: false,
          t: now,
        });
      }
      next = now + 1300 - level * 650;
    };
    const end = () => {
      if (over) return;
      over = true;
      vibrate(80);
      setTimeout(() => onEnd(score), 700);
    };
    const hit = (a: { x: number; y: number }, b: { x: number; y: number }, it: Item) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((it.x - a.x) * dx + (it.y - a.y) * dy) / l2));
      const px = a.x + t * dx - it.x;
      const py = a.y + t * dy - it.y;
      return px * px + py * py < it.r * it.r;
    };
    const move = (e: PointerEvent) => {
      if (!down || over) return;
      const p = { ...pos(c, e), t: performance.now() };
      const last = trail[trail.length - 1];
      trail.push(p);
      if (!last) return;
      let combo = 0;
      for (const it of items) {
        if (it.cut || !hit(last, p, it)) continue;
        it.cut = true;
        if (it.bomb) {
          splats.push({ x: it.x, y: it.y, t: p.t, e: "💥" });
          end();
          return;
        }
        combo++;
        splats.push({ x: it.x, y: it.y, t: p.t, e: "✨" });
      }
      if (combo) {
        score += combo + (combo >= 3 ? combo : 0);
        vibrate();
      }
    };
    const pd = (e: PointerEvent) => {
      down = true;
      trail = [{ ...pos(c, e), t: performance.now() }];
    };
    const pu = () => {
      down = false;
    };
    c.addEventListener("pointerdown", pd);
    c.addEventListener("pointermove", move);
    window.addEventListener("pointerup", pu);
    const loop = (now: number) => {
      if (!over && now > next) spawn(now);
      for (const it of items) {
        it.vy += 0.22;
        it.x += it.vx;
        it.y += it.vy;
      }
      items = items.filter((it) => {
        if (it.y > H + 40 && it.vy > 0) {
          if (!it.cut && !it.bomb && !over) {
            lives--;
            if (lives <= 0) end();
          }
          return false;
        }
        return !it.cut;
      });
      trail = trail.filter((p) => now - p.t < 140);
      splats = splats.filter((s) => now - s.t < 500);
      const g = get();
      if (g) {
        bg(g, "#1a0b2e", "#06030c");
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.font = "40px serif";
        for (const it of items) g.fillText(it.e, it.x, it.y);
        for (const s of splats) {
          g.globalAlpha = 1 - (now - s.t) / 500;
          g.fillText(s.e, s.x, s.y);
        }
        g.globalAlpha = 1;
        if (trail.length > 1) {
          g.strokeStyle = "rgba(180,240,255,.9)";
          g.lineWidth = 4;
          g.lineCap = "round";
          g.beginPath();
          g.moveTo(trail[0]!.x, trail[0]!.y);
          for (const p of trail) g.lineTo(p.x, p.y);
          g.stroke();
        }
        g.textBaseline = "alphabetic";
        hud(g, score, target, "❤️".repeat(Math.max(0, lives)) || "💔");
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      c.removeEventListener("pointerdown", pd);
      c.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", pu);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started]);
  return <Frame canvas={ref} started={started} onStart={() => setStarted(true)} hint="Swipe across the fruit to slice it. Don't hit a bomb, and don't let 3 fruit fall." />;
}

/* ---------- Flappy Ninja ---------- */

export function FlappyNinja({ onEnd, target }: GameProps) {
  const { ref, get } = useCanvas();
  const [started, setStarted] = useState(false);
  const flapRef = useRef<() => void>(() => {});
  useEffect(() => {
    let y = H / 2;
    let vy = 0;
    let score = 0;
    let over = false;
    const GAP = 140;
    const PW = 54;
    let pipes: { x: number; gap: number; passed: boolean }[] = [];
    let raf = 0;
    let dist = 0;
    const NX = 80;
    const R = 15;
    const addPipe = (x: number) => pipes.push({ x, gap: 110 + Math.random() * (H - 280), passed: false });
    addPipe(W + 60);
    addPipe(W + 60 + 190);
    const end = () => {
      if (over) return;
      over = true;
      vibrate(80);
      setTimeout(() => onEnd(score), 800);
    };
    flapRef.current = () => {
      if (!over) vy = -6.6;
    };
    const loop = () => {
      if (started) {
        vy += 0.38;
        y += vy;
        if (!over) {
          const sp = Math.min(3.6, 2.2 + score * 0.04);
          dist += sp;
          for (const p of pipes) {
            p.x -= sp;
            if (!p.passed && p.x + PW < NX - R) {
              p.passed = true;
              score++;
              vibrate();
            }
            const inX = NX + R > p.x && NX - R < p.x + PW;
            if (inX && (y - R < p.gap || y + R > p.gap + GAP)) end();
          }
          pipes = pipes.filter((p) => p.x > -PW);
          if (pipes[pipes.length - 1]!.x < W - 130) addPipe(W + 60);
          if (y + R > H - 30 || y - R < 0) end();
        }
        if (y > H - 30 - R) {
          y = H - 30 - R;
          vy = 0;
        }
      }
      const g = get();
      if (g) {
        bg(g, "#0d2147", "#1b0b33");
        g.fillStyle = "rgba(255,255,255,.06)";
        for (let i = 0; i < 6; i++) g.fillRect(((i * 70 - dist * 0.3) % (W + 70) + W + 70) % (W + 70) - 35, 300 + (i % 3) * 30, 50, 140);
        for (const p of pipes) {
          const gr = g.createLinearGradient(p.x, 0, p.x + PW, 0);
          gr.addColorStop(0, "#10b981");
          gr.addColorStop(1, "#065f46");
          g.fillStyle = gr;
          g.fillRect(p.x, 0, PW, p.gap);
          g.fillRect(p.x, p.gap + GAP, PW, H - p.gap - GAP);
          g.fillStyle = "#34d399";
          g.fillRect(p.x - 4, p.gap - 14, PW + 8, 14);
          g.fillRect(p.x - 4, p.gap + GAP, PW + 8, 14);
        }
        g.fillStyle = "#3b2a1a";
        g.fillRect(0, H - 30, W, 30);
        g.save();
        g.translate(NX, y);
        g.rotate(Math.max(-0.5, Math.min(1, vy / 10)));
        g.font = "32px serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText("🥷", 0, 0);
        g.restore();
        g.textBaseline = "alphabetic";
        hud(g, score, target);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started]);
  return (
    <div onPointerDown={() => started && flapRef.current()}>
      <Frame
        canvas={ref}
        started={started}
        onStart={() => {
          setStarted(true);
          setTimeout(() => flapRef.current(), 0);
        }}
        hint="Tap to jump. Fly through the gaps without touching the pillars."
      />
    </div>
  );
}

/* ---------- 2048 ---------- */

type Grid = number[][];
const empty = (): Grid => Array.from({ length: 4 }, () => [0, 0, 0, 0]);

function addTile(g: Grid): Grid {
  const free: [number, number][] = [];
  g.forEach((r, i) => r.forEach((v, j) => !v && free.push([i, j])));
  if (!free.length) return g;
  const [i, j] = free[Math.floor(Math.random() * free.length)]!;
  const n = g.map((r) => [...r]);
  n[i]![j] = Math.random() < 0.9 ? 2 : 4;
  return n;
}

/** Slides the grid left, right, up or down; returns the new grid and the points the merges made. */
function slide(g: Grid, dir: "l" | "r" | "u" | "d"): { grid: Grid; gained: number; moved: boolean } {
  let gained = 0;
  const line = (a: number[]) => {
    const v = a.filter(Boolean);
    const out: number[] = [];
    for (let i = 0; i < v.length; i++) {
      if (v[i] === v[i + 1]) {
        out.push(v[i]! * 2);
        gained += v[i]! * 2;
        i++;
      } else out.push(v[i]!);
    }
    while (out.length < 4) out.push(0);
    return out;
  };
  const n = empty();
  for (let k = 0; k < 4; k++) {
    if (dir === "l" || dir === "r") {
      const row = dir === "l" ? g[k]! : [...g[k]!].reverse();
      const res = line(row);
      n[k] = dir === "l" ? res : res.reverse();
    } else {
      const col = [0, 1, 2, 3].map((i) => g[i]![k]!);
      const res = line(dir === "u" ? col : col.reverse());
      const fin = dir === "u" ? res : res.reverse();
      fin.forEach((v, i) => (n[i]![k] = v));
    }
  }
  const moved = n.some((r, i) => r.some((v, j) => v !== g[i]![j]));
  return { grid: n, gained, moved };
}

const canMove = (g: Grid) => (["l", "r", "u", "d"] as const).some((d) => slide(g, d).moved);

const TILE: Record<number, string> = {
  2: "#1e3a8a", 4: "#1d4ed8", 8: "#7c3aed", 16: "#a21caf", 32: "#db2777", 64: "#e11d48",
  128: "#ea580c", 256: "#d97706", 512: "#ca8a04", 1024: "#16a34a", 2048: "#0891b2",
};

export function Merge2048({ onEnd, target }: GameProps) {
  const [grid, setGrid] = useState<Grid>(() => addTile(addTile(empty())));
  const [score, setScore] = useState(0);
  const [over, setOver] = useState(false);
  const scoreRef = useRef(0);
  const gridRef = useRef(grid);
  const doneRef = useRef(false);
  const finish = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    setOver(true);
    setTimeout(() => onEnd(scoreRef.current), 600);
  };
  const go = (d: "l" | "r" | "u" | "d") => {
    if (doneRef.current) return;
    const r = slide(gridRef.current, d);
    if (!r.moved) return;
    const next = addTile(r.grid);
    gridRef.current = next;
    scoreRef.current += r.gained;
    setGrid(next);
    setScore(scoreRef.current);
    if (r.gained) vibrate();
    if (!canMove(next)) finish();
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const m: Record<string, "l" | "r" | "u" | "d"> = { ArrowLeft: "l", ArrowRight: "r", ArrowUp: "u", ArrowDown: "d" };
      if (m[e.key]) {
        e.preventDefault();
        go(m[e.key]!);
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  const start = useRef<{ x: number; y: number } | null>(null);
  return (
    <div className="mx-auto w-full max-w-[360px] select-none">
      <div className="mb-2 flex items-end justify-between px-1">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-cyan-200/70">Score</p>
          <p className="font-display text-3xl leading-none text-white">{score}</p>
        </div>
        {target > 0 && <p className="text-xs font-bold text-cyan-100/80">{score >= target ? "🎯 Target reached!" : `🎯 Target ${target}`}</p>}
        <button disabled={over} onClick={finish} className="rounded-xl bg-white/10 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">
          End game
        </button>
      </div>
      <div
        className="grid grid-cols-4 gap-2 rounded-3xl border border-cyan-300/30 bg-[#0b0820] p-2 shadow-[0_0_30px_rgba(34,211,238,0.18)]"
        style={{ touchAction: "none" }}
        onPointerDown={(e) => (start.current = { x: e.clientX, y: e.clientY })}
        onPointerUp={(e) => {
          const s = start.current;
          start.current = null;
          if (!s) return;
          const dx = e.clientX - s.x;
          const dy = e.clientY - s.y;
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
          go(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "r" : "l") : dy > 0 ? "d" : "u");
        }}
      >
        {grid.flat().map((v, i) => (
          <div
            key={i}
            className="flex aspect-square items-center justify-center rounded-xl font-display font-extrabold text-white transition-colors"
            style={{ background: v ? TILE[v] ?? "#0f766e" : "rgba(255,255,255,.05)", fontSize: v >= 1024 ? 20 : v >= 128 ? 24 : 28 }}
          >
            {v || ""}
          </div>
        ))}
      </div>
      <p className="mt-2 text-center text-xs text-cyan-100/70">{over ? "No more moves!" : "Swipe on the board to move the tiles. Same numbers merge."}</p>
    </div>
  );
}

/* ---------- Snake ---------- */

export function Snake({ onEnd, target }: GameProps) {
  const { ref, get } = useCanvas();
  const [started, setStarted] = useState(false);
  const turnRef = useRef<(d: [number, number]) => void>(() => {});
  useEffect(() => {
    const N = 16;
    const CELL = W / N;
    const ROWS = Math.floor((H - 90) / CELL);
    const TOP = 90;
    let snake: [number, number][] = [[8, 9], [7, 9], [6, 9]];
    let dir: [number, number] = [1, 0];
    let queue: [number, number][] = [];
    let food: [number, number] = [12, 9];
    let score = 0;
    let over = false;
    let last = 0;
    let raf = 0;
    const place = () => {
      do food = [Math.floor(Math.random() * N), Math.floor(Math.random() * ROWS)];
      while (snake.some(([x, y]) => x === food[0] && y === food[1]));
    };
    turnRef.current = (d) => {
      const prev = queue[queue.length - 1] ?? dir;
      if (prev[0] === -d[0] && prev[1] === -d[1]) return;
      if (prev[0] === d[0] && prev[1] === d[1]) return;
      if (queue.length < 3) queue.push(d);
    };
    const step = () => {
      if (queue.length) dir = queue.shift()!;
      const head: [number, number] = [snake[0]![0] + dir[0], snake[0]![1] + dir[1]];
      if (head[0] < 0 || head[1] < 0 || head[0] >= N || head[1] >= ROWS || snake.some(([x, y]) => x === head[0] && y === head[1])) {
        over = true;
        vibrate(80);
        setTimeout(() => onEnd(score), 700);
        return;
      }
      snake.unshift(head);
      if (head[0] === food[0] && head[1] === food[1]) {
        score++;
        vibrate();
        place();
      } else snake.pop();
    };
    const loop = (now: number) => {
      const every = Math.max(70, 150 - score * 3);
      if (started && !over && now - last > every) {
        last = now;
        step();
      }
      const g = get();
      if (g) {
        bg(g, "#071a12", "#020806");
        g.fillStyle = "rgba(255,255,255,.03)";
        for (let x = 0; x < N; x++) for (let y = 0; y < ROWS; y++) if ((x + y) % 2) g.fillRect(x * CELL, TOP + y * CELL, CELL, CELL);
        g.strokeStyle = "rgba(52,211,153,.35)";
        g.strokeRect(0.5, TOP + 0.5, W - 1, ROWS * CELL - 1);
        g.font = `${CELL}px serif`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText("🍎", food[0] * CELL + CELL / 2, TOP + food[1] * CELL + CELL / 2 + 1);
        snake.forEach(([x, y], i) => {
          g.fillStyle = i === 0 ? "#6ee7b7" : `hsl(152 70% ${48 - Math.min(20, i)}%)`;
          g.beginPath();
          g.roundRect(x * CELL + 1, TOP + y * CELL + 1, CELL - 2, CELL - 2, 5);
          g.fill();
        });
        g.textBaseline = "alphabetic";
        hud(g, score, target);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const k = (e: KeyboardEvent) => {
      const m: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (m[e.key]) {
        e.preventDefault();
        turnRef.current(m[e.key]!);
      }
    };
    window.addEventListener("keydown", k);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", k);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started]);
  const start = useRef<{ x: number; y: number } | null>(null);
  const pad = (d: [number, number], label: string) => (
    <button
      onPointerDown={(e) => {
        e.stopPropagation();
        turnRef.current(d);
      }}
      className="h-12 rounded-xl bg-white/10 text-xl font-bold text-white active:bg-white/25"
      aria-label={label}
    >
      {label}
    </button>
  );
  return (
    <div>
      <div
        onPointerDown={(e) => (start.current = { x: e.clientX, y: e.clientY })}
        onPointerUp={(e) => {
          const s = start.current;
          start.current = null;
          if (!s) return;
          const dx = e.clientX - s.x;
          const dy = e.clientY - s.y;
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 20) return;
          turnRef.current(Math.abs(dx) > Math.abs(dy) ? [dx > 0 ? 1 : -1, 0] : [0, dy > 0 ? 1 : -1]);
        }}
      >
        <Frame canvas={ref} started={started} onStart={() => setStarted(true)} hint="Swipe or use the arrows to turn. Eat the apples and don't hit the wall or yourself." />
      </div>
      {started && (
        <div className="mx-auto mt-2 grid max-w-[220px] grid-cols-3 gap-2">
          <span />
          {pad([0, -1], "↑")}
          <span />
          {pad([-1, 0], "←")}
          {pad([0, 1], "↓")}
          {pad([1, 0], "→")}
        </div>
      )}
    </div>
  );
}

export function ArcadeGame({ game, ...props }: GameProps & { game: ArcadeGameId }) {
  switch (game) {
    case "stack":
      return <StackTower {...props} />;
    case "slice":
      return <FruitSlice {...props} />;
    case "flappy":
      return <FlappyNinja {...props} />;
    case "merge":
      return <Merge2048 {...props} />;
    case "snake":
      return <Snake {...props} />;
  }
}
