// TON icon shown next to every balance and amount: Aviator has no separate coin, 1 = 1 TON.
export function AviatorChip({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 56 56" className={className} aria-hidden="true">
      <circle cx="28" cy="28" r="28" fill="#0098EA" />
      <path
        d="M37.56 15.63H18.44c-3.52 0-5.74 3.8-3.98 6.86l11.8 20.45a2 2 0 0 0 3.48 0l11.8-20.45c1.76-3.05-.47-6.86-3.98-6.86ZM26.26 36.8l-2.57-4.98-6.2-11.08a1.08 1.08 0 0 1 .95-1.62h7.82v17.68Zm12.25-16.07-6.2 11.09-2.57 4.98V19.12h7.82c.83 0 1.32.9.95 1.6Z"
        fill="#fff"
      />
    </svg>
  );
}
