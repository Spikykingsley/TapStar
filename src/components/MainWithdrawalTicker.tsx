import { useEffect, useMemo, useState } from "react";
import { useSettings } from "@/hooks/useProfile";
import type { PayoutProof } from "@/lib/settings-types";

/** Compact gold rotating withdrawal notice for the TapStar home screen. */
export function MainWithdrawalTicker() {
  const settings = useSettings();
  const enabled = settings.show_proofs === true;
  const custom = settings.custom_payout_proofs ?? [];
  const [historical, setHistorical] = useState<PayoutProof[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (!enabled || historical.length) return;
    import("@/lib/ninja-proofs.json")
      .then((m) => setHistorical(m.default as PayoutProof[]))
      .catch(() => {});
  }, [enabled, historical.length]);

  const proofs = useMemo(
    () => [...[...custom].sort((a, b) => (b.d || "").localeCompare(a.d || "")), ...historical],
    [custom, historical],
  );

  useEffect(() => {
    if (!enabled || proofs.length < 2) return;
    const timer = setInterval(() => setActiveIndex((i) => (i + 1) % proofs.length), 4500);
    return () => clearInterval(timer);
  }, [enabled, proofs.length]);

  useEffect(() => {
    if (activeIndex >= proofs.length) setActiveIndex(0);
  }, [activeIndex, proofs.length]);

  if (!enabled) return null;
  if (!proofs.length) return null;
  const proof = proofs[activeIndex % proofs.length];

  return (
    <div className="mb-3 overflow-hidden rounded-xl border border-amber-300/35 bg-gradient-to-r from-[#211500] via-[#3a2605] to-[#211500] px-3 py-2 shadow-[0_0_16px_rgba(251,191,36,.10)]" aria-label="Recent withdrawals" aria-live="polite">
      <div className="flex items-center gap-2">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-amber-300/35 bg-amber-300/10 text-sm text-amber-200">↗</span>
        <div key={proof.p + "-" + proof.d} className="min-w-0 flex-1 animate-[tapstar-proof-fade_.55s_ease-out_both]">
          <p className="text-[9px] font-bold uppercase tracking-[.18em] text-amber-200/75">Recent withdrawal</p>
          <p className="truncate text-xs font-semibold text-amber-50">
            {proof.r || "🥷 Anonymous"} <span className="text-amber-200/70">received</span>{" "}
            <span className="font-black text-amber-300">+{Number(proof.t).toLocaleString(undefined, { maximumFractionDigits: 4 })} TON</span>
          </p>
        </div>
        <span className="shrink-0 text-[10px] text-amber-200/70">✓ Paid</span>
      </div>
      <style>{`@keyframes tapstar-proof-fade { from { opacity: 0; transform: translateY(7px) } to { opacity: 1; transform: translateY(0) } } @media (prefers-reduced-motion: reduce) { .animate-\\[tapstar-proof-fade_\\.55s_ease-out_both\\] { animation: none; } }`}</style>
    </div>
  );
}
