import Link from "next/link";
import { redirect } from "next/navigation";
import { requireContext } from "@/server/session";
import { can } from "@/server/permissions";
import { CustomerImportForm } from "./import-form";

export default async function ImportCustomersPage() {
  const { ctx } = await requireContext();
  if (!can(ctx.role, "data.edit")) redirect("/app/customers");
  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>Import customers</h1>
        <Link className="btn secondary" href="/app/customers">Back to customers</Link>
      </div>
      <div className="card stack">
        <p style={{ marginTop: 0 }}>Upload a CSV or Excel (.xlsx) file of customers, such as an export from Wave, QuickBooks or a spreadsheet.</p>
        <p className="note"><strong>From Wave:</strong> go to Sales &amp; Payments → Customers → Import or Export → Export. Wave sends the list to Google Sheets; there, choose File → Download → Comma-separated values (.csv), then upload that file here.</p>
        <p className="note"><strong>From QuickBooks Online:</strong> go to Customers (Customer Hub → Customers &amp; leads), click the Export icon next to Print, choose Export to Excel, then upload that file here. The Customer Contact List report exported to Excel works too.</p>
        <p className="note"><strong>From QuickBooks Desktop:</strong> open the Customer Center, choose Excel → Export Customer List, save it as an Excel workbook (.xlsx) or CSV, then upload it here.</p>
        <p className="note">Columns it understands include customer or company name, first and last name, email, phone, mobile, address lines, city, state, ZIP and notes. A customer whose name is already here isn&apos;t duplicated; any blank details get filled in from the file.</p>
      </div>
      <CustomerImportForm />
    </>
  );
}
