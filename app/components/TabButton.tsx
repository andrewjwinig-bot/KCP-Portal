"use client";

// The underlined tab the admin pages use (Maintenance, Reservations, the Rent
// Roll Review) — one definition, so a tab row looks the same everywhere.
export function TabButton({ active, onClick, children, drag }: {
  active: boolean; onClick: () => void; children: React.ReactNode;
  /** Draggable, like a browser tab (the unit page's layouts). */
  drag?: React.ButtonHTMLAttributes<HTMLButtonElement> & { dragging?: boolean };
}) {
  const { dragging, ...dragProps } = drag ?? {};
  return (
    <button
      type="button"
      onClick={onClick}
      {...dragProps}
      style={{
        opacity: dragging ? 0.4 : 1,
        cursor: drag?.draggable ? "grab" : "pointer",
        padding: "8px 14px",
        background: "transparent",
        border: "none",
        borderBottom: active ? "2px solid #0b4a7d" : "2px solid transparent",
        color: active ? "var(--text)" : "var(--muted)",
        fontWeight: active ? 700 : 500,
        fontSize: "var(--fs-14)",
        marginBottom: -1,
      }}
    >
      {children}
    </button>
  );
}
