// The import's file reader: Liberty's Credit Interest report (PDF or an
// Excel / CSV export) and Liberty's own monthly statements.

import "server-only";
import { pdfText } from "@/lib/pdf/pdfText";
import { last4FromStatement, parseBankStatement } from "@/lib/bank-rec/monthFiles";
import { itemizeLiberty } from "@/lib/bank-rec/statementItems";
import { parseCreditInterest, type InterestCredit } from "./compute";

async function textOf(name: string, buf: Buffer): Promise<string> {
  if (buf.subarray(0, 5).toString() === "%PDF-") return pdfText(buf);
  if (/\.(xlsx?|xlsm)$/i.test(name) || buf.subarray(0, 2).toString("hex") === "504b" || buf.subarray(0, 4).toString("hex") === "d0cf11e0") {
    const XLSX = await import("xlsx");
    const wb = XLSX.read(buf, { type: "buffer", cellDates: true });
    return wb.SheetNames.map((s) => (XLSX.utils.sheet_to_json(wb.Sheets[s], { header: 1, raw: false, defval: "" }) as unknown[][])
      .map((r) => r.join("  ")).join("\n")).join("\n");
  }
  return buf.toString("utf8");
}

export async function creditsFromFile(name: string, buf: Buffer, year: number): Promise<{ credits: InterestCredit[]; note: string }> {
  const text = await textOf(name, buf);
  // A Liberty monthly statement: one account, its Credit Interest line.
  const st = parseBankStatement(text);
  if (st.bank === "Liberty") {
    const last4 = last4FromStatement(text, "Liberty");
    if (last4) {
      const items = itemizeLiberty(text, parseBankStatement(text, last4)).items.filter((i) => i.kind === "interest" && i.dateISO);
      if (items.length) return { credits: items.map((i) => ({ last4, dateISO: i.dateISO, amount: i.amount, source: name })), note: "statement" };
    }
  }
  const credits = parseCreditInterest(text, year).map((c) => ({ ...c, source: name }));
  return { credits, note: credits.length ? "report" : "nothing read" };
}
