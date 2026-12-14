import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { getPublicInvoice } from "@/server/invoices";
import { InvoiceDocument } from "@/components/invoice-document";
import { PrintButton } from "../../app/estimates/[id]/print/print-button";
import { BRAND } from "@/lib/brand";

// The customer's view of an invoice, opened from the emailed or texted link.
// No sign-in: the long random link is the key. Not indexed by search engines.
export const metadata: Metadata = { title: "Invoice", robots: { index: false, follow: false } };

export default async function PublicInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const data = await getPublicInvoice(await getDb(), token);
  if (!data) notFound();
  return (
    <main className="page" style={{ maxWidth: 900, paddingTop: 16 }}>
      <div className="no-print row" style={{ justifyContent: "flex-end", marginBottom: 12 }}>
        <PrintButton />
      </div>
      <InvoiceDocument
        company={{ name: data.company.name, address: data.company.address, phone: data.company.phone, email: data.company.email, logoSrc: data.company.logoDataUrl }}
        invoice={data.invoice}
        customer={data.customer}
        lines={data.lines}
        changes={data.changes}
        totals={data.totals}
      />
      <p className="note no-print" style={{ textAlign: "center", marginTop: 16, fontSize: ".8rem" }}>Sent with {BRAND.name}</p>
    </main>
  );
}
