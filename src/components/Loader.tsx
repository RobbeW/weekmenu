/** Loading state (brand_motion.md): status line with three dots plus shimmer shaped like two cards. */
export function SlotLoader({ label }: { label: string }) {
  return (
    <div className="slot-loader">
      <p className="slot-loader__status" role="status">
        <span>{label}</span>
        <span className="dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
      </p>
      <div className="slot-loader__cards" aria-hidden="true">
        {[0, 1].map((i) => (
          <div key={i} className="shimmer-card">
            <div className="shimmer shimmer--media" />
            <div className="shimmer shimmer--title" />
            <div className="shimmer shimmer--line" />
          </div>
        ))}
      </div>
    </div>
  );
}
