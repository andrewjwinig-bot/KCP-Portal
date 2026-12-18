import { redirect } from "next/navigation";

// The old portal-run reconciliation page — Bank Recs now follows Marie's own
// process at /bank-rec (owner, 12/2026).
export default function BankRecReconcileRedirect({ searchParams }: { searchParams: { period?: string } }) {
  redirect(searchParams?.period ? `/bank-rec?period=${encodeURIComponent(searchParams.period)}` : "/bank-rec");
}
