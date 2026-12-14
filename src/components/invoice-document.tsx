// The customer's copy of an invoice: used by the print page (signed in) and by
// the customer's link (/i/<token>). Never shows costs or markup.

import { formatQty, lineTotals, unitLaborCents } from "@/lib/estimate";
import { CHANGE_LABEL, longDate, type invoiceTotals } from "@/lib/invoice";
import { formatCents, formatPercentBp } from "@/lib/money";
import type { ChangeKind } from "@/db/schema";

type Line = {
  id: number; kind: string; changePosition: number | null; description: string; unit: string | null; qtyX1000: number;
  materialCents: number; costCents: number | null; laborCents: number; laborHoursX10000: number | null;
};

export type InvoiceDocProps = {
  company: { name: string; address: string | null; phone: string | null; email: string | null; logoSrc: string | null };
  invoice: {
    number: number; invoiceDate: string; dueDate: string | null; status: string; projectName: string | null; projectAddress: string | null;
    projectDetails: string | null; taxBp: number; laborRateCents: number | null; terms: string | null; notes: string | null;
  };
  customer: { name: string; address: string | null; phone: string | null; cellPhone: string | null; email: string | null } | null;
  lines: Line[];
  changes: { kind: ChangeKind; title: string; description: string | null; changeDate: string | null; approvedBy: string | null }[];
  totals: ReturnType<typeof invoiceTotals>;
  showPrices?: boolean;
};

function LinesTable({ lines, rate, sectionTotals, showPrices }: { lines: Line[]; rate: number | null; sectionTotals: Map<number, number>; showPrices: boolean }) {
  const r = { textAlign: "right" as const };
  const cols = showPrices ? 4 : 2;
  if (!lines.length) return null;
  return (
    <table>
      <thead>
        <tr>
          <th>Description</th>
          <th style={r}>Qty</th>
          {showPrices ? <><th style={r}>Each</th><th style={r}>Amount</th></> : null}
        </tr>
      </thead>
      <tbody>
        {lines.map((l, i) => {
          if (l.kind === "section") {
            return (
              <tr key={l.id} style={{ background: "var(--soft)" }}>
                <td colSpan={cols - 1}><strong>{l.description}</strong></td>
                <td style={r}><strong>{formatCents(sectionTotals.get(i) ?? 0)}</strong></td>
              </tr>
            );
          }
          const t = lineTotals({ ...l, kind: l.kind as "item" }, rate);
          return (
            <tr key={l.id}>
              <td>{l.description}</td>
              <td style={{ ...r, whiteSpace: "nowrap" }}>{formatQty(l.qtyX1000)} {l.unit ?? ""}</td>
              {showPrices ? (
                <>
                  <td style={r}>{formatCents(l.materialCents + unitLaborCents(l, rate))}</td>
                  <td style={r}>{formatCents(t.total)}</td>
                </>
              ) : null}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function InvoiceDocument({ company, invoice, customer, lines, changes, totals, showPrices = true }: InvoiceDocProps) {
  const r = { textAlign: "right" as const };
  const rate = invoice.laborRateCents;
  const original = lines.filter((l) => l.changePosition === null);
  const numbers: Record<ChangeKind, number> = { change_order: 0, addition: 0 };
  const changeNumbers = changes.map((c) => ++numbers[c.kind]);
  return (
    <div className="print-sheet invoice-doc">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <div className="row" style={{ alignItems: "flex-start", gap: 16 }}>
          {company.logoSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={company.logoSrc} alt="" style={{ maxHeight: 72, maxWidth: 200, objectFit: "contain" }} />
          ) : null}
          <div>
            <h1 style={{ margin: 0 }}>{company.name}</h1>
            {company.address ? <div>{company.address}</div> : null}
            <div>{[company.phone, company.email].filter(Boolean).join(" · ")}</div>
          </div>
        </div>
        <div style={r}>
          <h2 style={{ margin: 0, fontSize: "1.4rem" }}>Invoice</h2>
          <div>#{invoice.number}</div>
          <div>{longDate(invoice.invoiceDate)}</div>
          {invoice.dueDate ? <div><strong>Due {longDate(invoice.dueDate)}</strong></div> : null}
          {invoice.status === "paid" ? <div className="pill" style={{ marginTop: 4 }}>Paid</div> : null}
        </div>
      </div>

      <div className="grid2" style={{ margin: "24px 0" }}>
        <div>
          <div className="note">Bill to</div>
          <strong>{customer?.name ?? ""}</strong>
          {customer?.address ? <div>{customer.address}</div> : null}
          <div>{[customer?.cellPhone || customer?.phone, customer?.email].filter(Boolean).join(" · ")}</div>
        </div>
        {invoice.projectName || invoice.projectAddress ? (
          <div>
            <div className="note">Project</div>
            <strong>{invoice.projectName ?? ""}</strong>
            {invoice.projectAddress ? <div>{invoice.projectAddress}</div> : null}
          </div>
        ) : null}
      </div>

      {invoice.projectDetails ? (
        <section className="doc-block">
          <h3>Project details</h3>
          <div style={{ whiteSpace: "pre-wrap" }}>{invoice.projectDetails}</div>
        </section>
      ) : null}

      {original.length ? (
        <section className="doc-block">
          {changes.length ? <h3>Original work</h3> : null}
          <LinesTable lines={original} rate={rate} sectionTotals={totals.original.sectionTotals} showPrices={showPrices} />
          {changes.length ? <div style={{ ...r, marginTop: 6 }}>Original work subtotal <strong>{formatCents(totals.original.subtotal)}</strong></div> : null}
        </section>
      ) : null}

      {changes.map((c, i) => (
        <section key={i} className="doc-block change-block">
          <h3 style={{ marginBottom: 2 }}>{CHANGE_LABEL[c.kind]} #{changeNumbers[i]}: {c.title}</h3>
          <div className="note">{[c.changeDate ? longDate(c.changeDate) : null, c.approvedBy].filter(Boolean).join(" · ")}</div>
          {c.description ? <div style={{ whiteSpace: "pre-wrap", margin: "8px 0" }}>{c.description}</div> : null}
          <LinesTable lines={lines.filter((l) => l.changePosition === i)} rate={rate} sectionTotals={totals.changes[i]?.sectionTotals ?? new Map()} showPrices={showPrices} />
          <div style={{ ...r, marginTop: 6 }}>{CHANGE_LABEL[c.kind]} #{changeNumbers[i]} total <strong>{formatCents(totals.changes[i]?.subtotal ?? 0)}</strong></div>
        </section>
      ))}

      <table style={{ width: 340, marginLeft: "auto", marginTop: 16 }}>
        <tbody>
          {changes.length ? (
            <>
              <tr><td>Original work</td><td style={r}>{formatCents(totals.original.subtotal)}</td></tr>
              <tr><td>Change orders and additions</td><td style={r}>{formatCents(totals.changesTotal)}</td></tr>
            </>
          ) : <tr><td>Subtotal</td><td style={r}>{formatCents(totals.materials + totals.labor)}</td></tr>}
          {totals.tax ? <tr><td>Sales tax ({formatPercentBp(invoice.taxBp)} on materials)</td><td style={r}>{formatCents(totals.tax)}</td></tr> : null}
          <tr><td><strong>Invoice total</strong></td><td style={r}><strong>{formatCents(totals.total)}</strong></td></tr>
          {totals.paid ? <tr><td>Payments received</td><td style={r}>−{formatCents(totals.paid)}</td></tr> : null}
          <tr><td><strong>Balance due</strong></td><td style={{ ...r, fontSize: "1.25rem" }}><strong>{formatCents(totals.balance)}</strong></td></tr>
        </tbody>
      </table>

      {invoice.terms ? (
        <section className="doc-block">
          <h3>Terms</h3>
          <div style={{ whiteSpace: "pre-wrap" }}>{invoice.terms}</div>
        </section>
      ) : null}
      {invoice.notes ? <div style={{ marginTop: 16, whiteSpace: "pre-wrap" }}>{invoice.notes}</div> : null}
    </div>
  );
}
