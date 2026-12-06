/** صفوف تحميل وهمية بتظهر لحد ما البيانات تيجي */
export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="skeleton-list" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton-row">
          <span className="skeleton skeleton-line skeleton-wide" />
          <span className="skeleton skeleton-line" />
          <span className="skeleton skeleton-pill" />
        </div>
      ))}
    </div>
  );
}
