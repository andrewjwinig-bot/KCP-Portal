// A why sentence with its expense names marked **Name** (estimateWhy.ts),
// drawn with the names bold so the lines moving the bill read at a glance.
export default function WhyText({ text }: { text: string }) {
  const parts = text.split(/\*\*([^*]+)\*\*/g);
  return <>{parts.map((p, i) => (i % 2 ? <b key={i} style={{ fontWeight: 700, color: "var(--text)" }}>{p}</b> : p))}</>;
}
