/** 28px graphite tile with an ivory tray glyph (the brightest object on screen must be content, not the logo). */
export function BrandTile({ size = 28 }: { size?: number }) {
  return (
    <span className="brand-tile" style={{ width: size, height: size, borderRadius: size >= 36 ? 10 : 8 }} aria-hidden>
      <svg width={size * 0.56} height={size * 0.56} viewBox="0 0 32 32">
        <path d="M5 18h7l2 4h4l2-4h7v-3l-4-9H9l-4 9z" fill="none" stroke="var(--fg)" strokeWidth="2.4" strokeLinejoin="round" />
        <path d="M5 18v7h22v-7" fill="none" stroke="var(--fg)" strokeWidth="2.4" strokeLinejoin="round" opacity="0.5" />
      </svg>
    </span>
  );
}

export function BrandMark({ sub, hideText, size = 28 }: { sub?: boolean; hideText?: boolean; size?: number }) {
  return (
    <span className="flex items-center gap-[10px] min-w-0">
      <BrandTile size={size} />
      {!hideText && (
        <span className="min-w-0 leading-tight">
          <span className="block text-[14px] font-semibold tracking-[-0.01em] text-fg">Outbox</span>
          {sub && <span className="block text-[12px] text-muted">Email on Cloudflare</span>}
        </span>
      )}
    </span>
  );
}
