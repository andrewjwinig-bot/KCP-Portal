"use client";

// Unlock a property's signed-off estimates — asked first, in place: they are
// what the Skyline import carried, and signing off again locks whatever the
// budget gives by then.

import { useState } from "react";

export function UnlockButton({ busy, onUnlock, link }: { busy: boolean; onUnlock: () => void; /** A quiet text link, in a table row. */ link?: boolean }) {
  const [ask, setAsk] = useState(false);
  if (!ask) return <button type="button" className={link ? "text-link" : "btn sm"} disabled={busy} onClick={() => setAsk(true)}>Unlock</button>;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: "var(--fs-14)" }}>
      Follow the budget again and drop the sign-off?
      <button type="button" className="btn sm" disabled={busy} onClick={() => { setAsk(false); onUnlock(); }}>Unlock</button>
      <button type="button" className="btn sm" onClick={() => setAsk(false)}>Keep Locked</button>
    </span>
  );
}
