"use client";

/** Ô tăng giảm số lượng (suất khách): − số + trong một khung viền, nút 48px để bấm bằng ngón tay. */
export function Stepper({ value, onChange, lessLabel, moreLabel }: { value: number; onChange: (next: number) => void; lessLabel: string; moreLabel: string }) {
  return (
    <span className="flex flex-none items-center rounded-xl border-[1.5px] border-line bg-surface">
      <button type="button" onClick={() => onChange(value - 1)} disabled={!value} aria-label={lessLabel} className="size-12 text-2xl text-ink disabled:text-line">
        −
      </button>
      <span className="num w-8 text-center text-lg font-semibold" aria-live="polite">
        {value}
      </span>
      <button type="button" onClick={() => onChange(value + 1)} aria-label={moreLabel} className="size-12 text-2xl text-primary">
        +
      </button>
    </span>
  );
}
