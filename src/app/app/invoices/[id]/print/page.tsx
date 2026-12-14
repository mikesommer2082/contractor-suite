import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { getInvoice } from "@/server/invoices";
import { getBranding, getCompany, getCompanyProfile } from "@/server/company";
import { NotFoundError } from "@/server/errors";
import { InvoiceDocument } from "@/components/invoice-document";
import { PrintButton } from "../../../estimates/[id]/print/print-button";

export default async function PrintInvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ prices?: string }> }) {
  const { ctx } = await requireContext();
  const id = Number((await params).id);
  const showPrices = (await searchParams).prices !== "0";
  const db = await getDb();
  let data;
  try {
    data = await getInvoice(db, ctx, id);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
  const [company, profile, look] = await Promise.all([getCompany(db, ctx), getCompanyProfile(db, ctx), getBranding(db, ctx)]);
  return (
    <>
      <form className="no-print card row" method="get" style={{ padding: 12 }}>
        <label className="row" style={{ margin: 0, fontWeight: 400 }}><input type="checkbox" name="prices" value="0" defaultChecked={!showPrices} style={{ width: "auto" }} /> Hide line prices (totals only)</label>
        <button className="btn small secondary" type="submit">Apply</button>
        <PrintButton />
      </form>
      <InvoiceDocument
        company={{ name: company?.name ?? "", address: profile.address, phone: profile.phone, email: profile.email, logoSrc: look.logoVersion ? `/api/logo?v=${look.logoVersion}` : null }}
        invoice={data.invoice}
        customer={data.customer}
        lines={data.lines}
        changes={data.changes}
        totals={data.totals}
        showPrices={showPrices}
      />
    </>
  );
}
