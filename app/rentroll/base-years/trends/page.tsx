import { redirect } from "next/navigation";

// Expense Trends is part of Operating Expense History now (owner, 12/2026).
export default function ExpenseTrendsPage() {
  redirect("/rentroll/base-years?view=trends");
}
