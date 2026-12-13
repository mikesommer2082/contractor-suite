import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { getEstimate } from "@/server/estimates";
import { getBranding, getCompany, getCompanyProfile } from "@/server/company";
import { NotFoundError } from "@/server/errors";
import { formatQty, lineTotals, unitLaborCents } from "@/lib/estimate";
import { formatCents, formatPercentBp } from "@/lib/money";
import { PrintButton } from "./print-button";

// The customer's copy. Never shows cost or markup.
export default async function PrintEstimatePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ prices?: string; split?: string }> }) {
  const { ctx } = await requireContext();
  const id = Number((await params).id);
  const sp = await searchParams;
  const showPrices = sp.prices !== "0";
  const split = sp.split === "1";
  const db = await getDb();
  let data;
  try {
    data = await getEstimate(db, ctx, id);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
  const [company, profile, look] = await Promise.all([getCompany(db, ctx), getCompanyProfile(db, ctx), getBranding(db, ctx)]);
  const { estimate, lines, customer, totals } = data;
  const rate = estimate.laborRateCents;
  const r = { textAlign: "right" as const };
  const cols = 2 + (showPrices ? (split ? 3 : 2) : 0);
  const date = new Date(`${estimate.estimateDate}T12:00:00`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  return (
    <div className="print-sheet">
      <form className="no-print card row" method="get" style={{ padding: 12 }}>
        <label className="row" style={{ margin: 0, fontWeight: 400 }}><input type="checkbox" name="prices" value="0" defaultChecked={!showPrices} style={{ width: "auto" }} /> Hide line prices (totals only)</label>
        <label className="row" style={{ margin: 0, fontWeight: 400 }}><input type="checkbox" name="split" value="1" defaultChecked={split} style={{ width: "auto" }} /> Show materials and labor separately</label>
        <button className="btn small secondary" type="submit">Apply</button>
        <PrintButton />
      </form>

      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <div className="row" style={{ alignItems: "flex-start", gap: 16 }}>
          {look.logoVersion ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/logo?v=${look.logoVersion}`} alt="" style={{ maxHeight: 72, maxWidth: 200, objectFit: "contain" }} />
          ) : null}
          <div>
          <h1 style={{ margin: 0 }}>{company?.name}</h1>
          {profile.address ? <div>{profile.address}</div> : null}
          <div>{[profile.phone, profile.email].filter(Boolean).join(" · ")}</div>
          </div>
        </div>
        <div style={r}>
          <h2 style={{ margin: 0, fontSize: "1.4rem" }}>Estimate</h2>
          <div>#{estimate.number}</div>
          <div>{date}</div>
        </div>
      </div>

      <div className="grid2" style={{ margin: "24px 0" }}>
        <div>
          <div className="note">Prepared for</div>
          <strong>{customer?.name ?? ""}</strong>
          {customer?.address ? <div>{customer.address}</div> : null}
          <div>{[customer?.cellPhone || customer?.phone, customer?.email].filter(Boolean).join(" · ")}</div>
        </div>
        {estimate.jobName || estimate.jobAddress ? (
          <div>
            <div className="note">Job</div>
            <strong>{estimate.jobName ?? ""}</strong>
            {estimate.jobAddress ? <div>{estimate.jobAddress}</div> : null}
          </div>
        ) : null}
      </div>

      <table>
        <thead>
          <tr>
            <th>Description</th>
            <th style={r}>Qty</th>
            {showPrices && split ? <><th style={r}>Materials</th><th style={r}>Labor</th></> : null}
            {showPrices && !split ? <th style={r}>Each</th> : null}
            {showPrices ? <th style={r}>Amount</th> : null}
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => {
            if (l.kind === "section") {
              return (
                <tr key={l.id} style={{ background: "#f3f5f9" }}>
                  <td colSpan={cols - 1}><strong>{l.description}</strong></td>
                  <td style={r}><strong>{formatCents(totals.sectionTotals.get(i) ?? 0)}</strong></td>
                </tr>
              );
            }
            const t = lineTotals(l, rate);
            return (
              <tr key={l.id}>
                <td>{l.description}</td>
                <td style={{ ...r, whiteSpace: "nowrap" }}>{formatQty(l.qtyX1000)} {l.unit ?? ""}</td>
                {showPrices && split ? <><td style={r}>{formatCents(t.materials)}</td><td style={r}>{formatCents(t.labor)}</td></> : null}
                {showPrices && !split ? <td style={r}>{formatCents(l.materialCents + unitLaborCents(l, rate))}</td> : null}
                {showPrices ? <td style={r}>{formatCents(t.total)}</td> : null}
              </tr>
            );
          })}
        </tbody>
      </table>

      <table style={{ width: 320, marginLeft: "auto", marginTop: 16 }}>
        <tbody>
          {split ? (
            <>
              <tr><td>Materials</td><td style={r}>{formatCents(totals.materials)}</td></tr>
              <tr><td>Labor</td><td style={r}>{formatCents(totals.labor)}</td></tr>
            </>
          ) : <tr><td>Subtotal</td><td style={r}>{formatCents(totals.materials + totals.labor)}</td></tr>}
          {totals.tax ? <tr><td>Sales tax ({formatPercentBp(estimate.taxBp)} on materials)</td><td style={r}>{formatCents(totals.tax)}</td></tr> : null}
          <tr><td><strong>Total</strong></td><td style={{ ...r, fontSize: "1.2rem" }}><strong>{formatCents(totals.total)}</strong></td></tr>
        </tbody>
      </table>

      {estimate.notes ? <div style={{ marginTop: 24, whiteSpace: "pre-wrap" }}>{estimate.notes}</div> : null}

      <div className="grid2" style={{ marginTop: 48 }}>
        <div style={{ borderTop: "1px solid var(--ink)", paddingTop: 4 }}>Accepted by</div>
        <div style={{ borderTop: "1px solid var(--ink)", paddingTop: 4 }}>Date</div>
      </div>
    </div>
  );
}
