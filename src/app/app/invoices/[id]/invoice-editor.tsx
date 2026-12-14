"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { saveInvoiceAction, deleteInvoiceAction, emailInvoiceAction, markInvoiceSentAction, resetInvoiceLinkAction } from "../../invoice-actions";
import { invoiceTotals, CHANGE_LABEL, INVOICE_STATUS_LABEL } from "@/lib/invoice";
import { formatCents, formatHours, formatPercentBp, parseDollars, parsePercent } from "@/lib/money";
import { CHANGE_KINDS, INVOICE_STATUSES, type ChangeKind } from "@/db/schema";
import type { InvoiceInput } from "@/server/invoices";
import { ConfirmButton } from "@/components/confirm-button";
import {
  LinesEditor, mathLine, newKey, toEditLine, toLineInput, type AssemblyOpt, type EditLine, type ItemOpt, type SavedLine,
} from "@/components/lines-editor";

type CustomerOpt = { id: number; name: string; phone: string; cell: string; email: string; address: string };
type SavedChange = { kind: ChangeKind; title: string; description: string; changeDate: string; approvedBy: string };
type EditChange = SavedChange & { key: number; lines: EditLine[] };

type Props = {
  canEdit: boolean;
  invoice: {
    id: number; number: number; customerId: number | null; projectName: string; projectAddress: string; projectDetails: string;
    invoiceDate: string; dueDate: string; status: string; taxBp: number; laborRateCents: number | null; amountPaidCents: number;
    terms: string; notes: string; estimateId: number | null; estimateNumber: number | null; sentAt: string | null;
    link: string; companyName: string;
    lines: (SavedLine & { changePosition: number | null })[];
    changes: SavedChange[];
  };
  customers: CustomerOpt[];
  items: ItemOpt[];
  assemblies: AssemblyOpt[];
  categories: { id: number; name: string; markupBp: number }[];
};

const dollars = (c: number | null) => (c === null ? "" : (c / 100).toFixed(2));
const area = { width: "100%", padding: "10px 12px", font: "inherit", border: "1px solid var(--line)", borderRadius: 8 } as const;

export function InvoiceEditor({ canEdit, invoice, customers: initialCustomers, items: initialItems, assemblies, categories }: Props) {
  const [items, setItems] = useState(initialItems);
  const [customers, setCustomers] = useState(initialCustomers);
  const [customerId, setCustomerId] = useState(invoice.customerId ? String(invoice.customerId) : "");
  const [newCust, setNewCust] = useState({ name: "", phone: "", cellPhone: "", email: "", address: "", notes: "" });
  const [projectName, setProjectName] = useState(invoice.projectName);
  const [projectAddress, setProjectAddress] = useState(invoice.projectAddress);
  const [projectDetails, setProjectDetails] = useState(invoice.projectDetails);
  const [invoiceDate, setInvoiceDate] = useState(invoice.invoiceDate);
  const [dueDate, setDueDate] = useState(invoice.dueDate);
  const [status, setStatus] = useState(invoice.status);
  const [tax, setTax] = useState(invoice.taxBp ? String(invoice.taxBp / 100) : "");
  const [laborRate, setLaborRate] = useState(dollars(invoice.laborRateCents));
  const [paid, setPaid] = useState(invoice.amountPaidCents ? dollars(invoice.amountPaidCents) : "");
  const [terms, setTerms] = useState(invoice.terms);
  const [notes, setNotes] = useState(invoice.notes);
  const [lines, setLines] = useState<EditLine[]>(() => invoice.lines.filter((l) => l.changePosition === null).map(toEditLine));
  const [changes, setChanges] = useState<EditChange[]>(() =>
    invoice.changes.map((c, i) => ({ ...c, key: newKey(), lines: invoice.lines.filter((l) => l.changePosition === i).map(toEditLine) })),
  );
  const [saveState, setSaveState] = useState<{ kind: "idle" | "saving" | "saved" | "error"; msg?: string }>({ kind: "idle" });
  const first = useRef(true);
  const saving = useRef(false);
  const pending = useRef(false);

  const selectedCustomer = customers.find((c) => String(c.id) === customerId);
  const [sendTo, setSendTo] = useState(selectedCustomer?.email ?? "");
  const [sendMsg, setSendMsg] = useState("");
  const [sendState, setSendState] = useState<{ busy?: boolean; ok?: string; error?: string }>({});
  const [copied, setCopied] = useState(false);

  const safe = (f: () => number | null) => { try { return f() ?? 0; } catch { return 0; } };
  const rateCents = safe(() => parseDollars(laborRate)) || null;
  const taxBp = safe(() => parsePercent(tax));
  const paidCents = safe(() => parseDollars(paid));
  const allMath = [
    ...lines.map((l) => ({ ...mathLine(l), changePosition: null })),
    ...changes.flatMap((c, i) => c.lines.map((l) => ({ ...mathLine(l), changePosition: i }))),
  ];
  const totals = invoiceTotals(allMath, changes.length, taxBp, rateCents, paidCents);

  function buildInput(): InvoiceInput {
    let t: number | null, r: number | null, p: number | null;
    try { t = parsePercent(tax); } catch { throw new Error("Sales tax should be a percentage like 7.25."); }
    try { r = parseDollars(laborRate); } catch { throw new Error("Labor rate should be a dollar amount."); }
    try { p = parseDollars(paid); } catch { throw new Error("Payments received should be a dollar amount."); }
    return {
      customerId: customerId && customerId !== "new" ? Number(customerId) : null,
      newCustomer: customerId === "new" ? newCust : null,
      projectName, projectAddress, projectDetails, invoiceDate, dueDate, status, taxBp: t ?? 0, laborRateCents: r, amountPaidCents: p ?? 0,
      terms, notes,
      changes: changes.map(({ kind, title, description, changeDate, approvedBy }) => ({ kind, title, description, changeDate, approvedBy })),
      lines: [
        ...lines.map((l, i) => ({ ...toLineInput(l, `Original work line ${i + 1}`), changePosition: null })),
        ...changes.flatMap((c, ci) => c.lines.map((l, i) => ({ ...toLineInput(l, `${CHANGE_LABEL[c.kind]} ${ci + 1}, line ${i + 1}`), changePosition: ci }))),
      ],
    };
  }

  async function save() {
    if (saving.current) { pending.current = true; return; }
    let input: InvoiceInput;
    try { input = buildInput(); } catch (e) { setSaveState({ kind: "error", msg: (e as Error).message }); return; }
    if (changes.some((c) => !c.title.trim())) { setSaveState({ kind: "error", msg: "Give each change order a title." }); return; }
    if (customerId === "new" && !newCust.name.trim()) input.newCustomer = null;
    saving.current = true;
    setSaveState({ kind: "saving" });
    try {
      const r = await saveInvoiceAction(invoice.id, input);
      if (r.error) setSaveState({ kind: "error", msg: r.error });
      else {
        setSaveState({ kind: "saved" });
        if (input.newCustomer && r.customerId) {
          const id = r.customerId;
          setCustomers((cs) => [...cs, { id, name: newCust.name.trim(), phone: newCust.phone, cell: newCust.cellPhone, email: newCust.email, address: newCust.address }].sort((a, b) => a.name.localeCompare(b.name)));
          setCustomerId(String(id));
          if (!sendTo) setSendTo(newCust.email);
          setNewCust({ name: "", phone: "", cellPhone: "", email: "", address: "", notes: "" });
        }
      }
    } catch {
      setSaveState({ kind: "error", msg: "Couldn't reach the site. Your changes will save when the connection is back." });
    } finally {
      saving.current = false;
      if (pending.current) { pending.current = false; void save(); }
    }
  }

  // Autosave a moment after each change.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (!canEdit) return;
    if (customerId === "new" && !newCust.name.trim()) return;
    const t = setTimeout(() => void save(), 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId, newCust, projectName, projectAddress, projectDetails, invoiceDate, dueDate, status, tax, laborRate, paid, terms, notes, lines, changes]);

  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (saveState.kind === "saving" || saveState.kind === "error") e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [saveState.kind]);

  const updateChange = (key: number, patch: Partial<EditChange>) => setChanges((cs) => cs.map((c) => (c.key === key ? { ...c, ...patch } : c)));
  const setChangeLines = (key: number) => (fn: (ls: EditLine[]) => EditLine[]) => setChanges((cs) => cs.map((c) => (c.key === key ? { ...c, lines: fn(c.lines) } : c)));
  const addChange = (kind: ChangeKind) =>
    setChanges((cs) => [...cs, { key: newKey(), kind, title: "", description: "", changeDate: invoiceDate, approvedBy: "", lines: [] }]);
  const moveChange = (key: number, dir: -1 | 1) => setChanges((cs) => {
    const i = cs.findIndex((c) => c.key === key);
    const j = i + dir;
    if (j < 0 || j >= cs.length) return cs;
    const copy = [...cs];
    [copy[i], copy[j]] = [copy[j], copy[i]];
    return copy;
  });

  const numbers: Record<ChangeKind, number> = { change_order: 0, addition: 0 };
  const changeNumbers = changes.map((c) => ++numbers[c.kind]);

  const smsBody = `${invoice.companyName} invoice #${invoice.number}${projectName ? ` for ${projectName}` : ""}: ${formatCents(totals.balance)}${dueDate ? `, due ${new Date(`${dueDate}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}. View it here: ${invoice.link}`;
  const smsTo = (selectedCustomer?.cell || selectedCustomer?.phone || "").replace(/[^\d+]/g, "");

  async function sendEmail() {
    setSendState({ busy: true });
    // Save first, so the customer sees the latest version.
    await save();
    const r = await emailInvoiceAction(invoice.id, sendTo, sendMsg);
    setSendState(r);
    if (r.ok && status === "draft") setStatus("sent");
  }

  async function openText() {
    await save();
    if (status === "draft") {
      await markInvoiceSentAction(invoice.id);
      setStatus("sent");
    }
  }

  const ro = !canEdit;
  const num = { textAlign: "right" as const };

  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>Invoice #{invoice.number}</h1>
        <div className="row">
          <span className="note" role="status" style={{ minWidth: 90 }}>
            {saveState.kind === "saving" ? "Saving…" : saveState.kind === "saved" ? "All changes saved" : ""}
          </span>
          <a className="btn secondary" href={`/app/invoices/${invoice.id}/print`} target="_blank" rel="noreferrer">Print / PDF</a>
          <Link className="btn secondary" href="/app/invoices">All invoices</Link>
        </div>
      </div>
      {saveState.kind === "error" ? <p className="error" role="alert">Not saved: {saveState.msg}</p> : null}
      {invoice.estimateId ? <p className="note" style={{ marginTop: -6 }}>Started from <Link href={`/app/estimates/${invoice.estimateId}`}>estimate #{invoice.estimateNumber}</Link>.</p> : null}

      <div className="card stack">
        <div className="grid2">
          <div>
            <label htmlFor="customer">Customer</label>
            <select id="customer" value={customerId} onChange={(e) => { setCustomerId(e.target.value); const c = customers.find((x) => String(x.id) === e.target.value); if (c?.email) setSendTo(c.email); }} disabled={ro}>
              <option value="">Choose a customer…</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.cell || c.phone ? ` · ${c.cell || c.phone}` : ""}</option>)}
              <option value="new">+ New customer…</option>
            </select>
            {selectedCustomer ? <p className="note" style={{ margin: "4px 0 0" }}><Link href={`/app/customers/${selectedCustomer.id}`}>Customer page</Link>{selectedCustomer.address ? ` · ${selectedCustomer.address}` : ""}</p> : null}
          </div>
          <div className="grid2">
            <div>
              <label htmlFor="status">Status</label>
              <select id="status" value={status} onChange={(e) => setStatus(e.target.value)} disabled={ro}>
                {INVOICE_STATUSES.map((s) => <option key={s} value={s}>{INVOICE_STATUS_LABEL[s]}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="paid">Payments received ($)</label>
              <input id="paid" inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} placeholder="0.00" disabled={ro} />
            </div>
          </div>
        </div>
        {customerId === "new" ? (
          <div className="card stack" style={{ background: "var(--soft)", marginBottom: 0 }}>
            <strong>New customer</strong>
            <div className="grid2">
              <div><label htmlFor="nc-name">Name</label><input id="nc-name" value={newCust.name} onChange={(e) => setNewCust({ ...newCust, name: e.target.value })} autoFocus /></div>
              <div><label htmlFor="nc-email">Email</label><input id="nc-email" type="email" value={newCust.email} onChange={(e) => setNewCust({ ...newCust, email: e.target.value })} /></div>
              <div><label htmlFor="nc-phone">Phone</label><input id="nc-phone" type="tel" value={newCust.phone} onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })} /></div>
              <div><label htmlFor="nc-cell">Cell phone</label><input id="nc-cell" type="tel" value={newCust.cellPhone} onChange={(e) => setNewCust({ ...newCust, cellPhone: e.target.value })} /></div>
            </div>
            <div><label htmlFor="nc-address">Address</label><input id="nc-address" value={newCust.address} onChange={(e) => setNewCust({ ...newCust, address: e.target.value })} /></div>
          </div>
        ) : null}
        <div className="grid2">
          <div className="grid2">
            <div><label htmlFor="invoiceDate">Invoice date</label><input id="invoiceDate" type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} disabled={ro} /></div>
            <div><label htmlFor="dueDate">Due date</label><input id="dueDate" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} disabled={ro} /></div>
          </div>
          <div className="grid2">
            <div><label htmlFor="tax">Sales tax on materials (%)</label><input id="tax" inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value)} placeholder="0" disabled={ro} /></div>
            <div><label htmlFor="laborRate">Labor rate ($/hr)</label><input id="laborRate" inputMode="decimal" value={laborRate} onChange={(e) => setLaborRate(e.target.value)} disabled={ro} /></div>
          </div>
        </div>
      </div>

      <div className="card stack">
        <h2 style={{ margin: 0 }}>Project details</h2>
        <div className="grid2">
          <div><label htmlFor="projectName">Project name</label><input id="projectName" value={projectName} onChange={(e) => setProjectName(e.target.value)} placeholder="e.g. Back deck" disabled={ro} /></div>
          <div><label htmlFor="projectAddress">Project address</label><input id="projectAddress" value={projectAddress} onChange={(e) => setProjectAddress(e.target.value)} placeholder="If different from the customer's" disabled={ro} /></div>
        </div>
        <div>
          <label htmlFor="projectDetails">Description of the work (printed)</label>
          <textarea id="projectDetails" rows={4} value={projectDetails} onChange={(e) => setProjectDetails(e.target.value)} disabled={ro} style={area}
            placeholder="Scope of work, start and finish dates, permit numbers, materials used…" />
        </div>
      </div>

      <h2 style={{ marginBottom: 8 }}>{changes.length ? "Original work" : "Work"}</h2>
      <LinesEditor id="orig" lines={lines} setLines={setLines} items={items} setItems={setItems} assemblies={assemblies} categories={categories} rateCents={rateCents} canEdit={canEdit} />

      {changes.map((c, i) => (
        <div key={c.key} className="card stack" style={{ borderLeft: "4px solid var(--accent)" }}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h2 style={{ margin: 0 }}>{CHANGE_LABEL[c.kind]} #{changeNumbers[i]}</h2>
            {canEdit ? (
              <div className="row">
                <button type="button" className="btn small secondary" aria-label="Move up" onClick={() => moveChange(c.key, -1)}>↑</button>
                <button type="button" className="btn small secondary" aria-label="Move down" onClick={() => moveChange(c.key, 1)}>↓</button>
                <button type="button" className="btn small danger" onClick={() => { if (window.confirm(`Remove ${CHANGE_LABEL[c.kind].toLowerCase()} #${changeNumbers[i]} and its lines?`)) setChanges((cs) => cs.filter((x) => x.key !== c.key)); }}>Remove</button>
              </div>
            ) : null}
          </div>
          <div className="grid2">
            <div>
              <label htmlFor={`ch-title-${c.key}`}>Title</label>
              <input id={`ch-title-${c.key}`} value={c.title} onChange={(e) => updateChange(c.key, { title: e.target.value })} placeholder="e.g. Upgrade to composite decking" disabled={ro} />
            </div>
            <div className="grid2">
              <div>
                <label htmlFor={`ch-kind-${c.key}`}>Type</label>
                <select id={`ch-kind-${c.key}`} value={c.kind} onChange={(e) => updateChange(c.key, { kind: e.target.value as ChangeKind })} disabled={ro}>
                  {CHANGE_KINDS.map((k) => <option key={k} value={k}>{CHANGE_LABEL[k]}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor={`ch-date-${c.key}`}>Date</label>
                <input id={`ch-date-${c.key}`} type="date" value={c.changeDate} onChange={(e) => updateChange(c.key, { changeDate: e.target.value })} disabled={ro} />
              </div>
            </div>
          </div>
          <div>
            <label htmlFor={`ch-desc-${c.key}`}>Details (printed)</label>
            <textarea id={`ch-desc-${c.key}`} rows={4} value={c.description} onChange={(e) => updateChange(c.key, { description: e.target.value })} disabled={ro} style={area}
              placeholder="What changed, why, who asked for it, and how it affects the schedule." />
          </div>
          <div>
            <label htmlFor={`ch-appr-${c.key}`}>Approved by (optional)</label>
            <input id={`ch-appr-${c.key}`} value={c.approvedBy} onChange={(e) => updateChange(c.key, { approvedBy: e.target.value })} placeholder="e.g. Approved by Jane Smith by text, 12/5" disabled={ro} />
          </div>
          <LinesEditor id={`ch${c.key}`} lines={c.lines} setLines={setChangeLines(c.key)} items={items} setItems={setItems} assemblies={assemblies} categories={categories} rateCents={rateCents} canEdit={canEdit}
            emptyText="No lines yet. Add the items, labor or a custom line for this change." />
        </div>
      ))}
      {canEdit ? (
        <div className="row" style={{ marginBottom: 16 }}>
          <button type="button" className="btn secondary" onClick={() => addChange("change_order")}>+ Change order</button>
          <button type="button" className="btn secondary" onClick={() => addChange("addition")}>+ Addition</button>
        </div>
      ) : null}

      <div className="grid2" style={{ alignItems: "start" }}>
        <div className="card stack">
          <div>
            <label htmlFor="terms">Terms (printed)</label>
            <textarea id="terms" rows={5} value={terms} onChange={(e) => setTerms(e.target.value)} disabled={ro} style={area} placeholder="Payment terms, warranty, late fees…" />
          </div>
          <div>
            <label htmlFor="notes">Note to the customer (printed)</label>
            <textarea id="notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} disabled={ro} style={area} placeholder="e.g. Thank you for your business!" />
          </div>
        </div>
        <div className="card">
          <table>
            <tbody>
              {changes.length ? (
                <>
                  <tr><td>Original work</td><td style={num}>{formatCents(totals.original.subtotal)}</td></tr>
                  <tr><td>Change orders and additions</td><td style={num}>{formatCents(totals.changesTotal)}</td></tr>
                </>
              ) : null}
              <tr><td>Materials</td><td style={num}>{formatCents(totals.materials)}</td></tr>
              <tr><td>Labor{totals.hoursX10000 ? <span className="note"> ({formatHours(totals.hoursX10000)}{rateCents ? ` at ${formatCents(rateCents)}/hr` : ""})</span> : null}</td><td style={num}>{formatCents(totals.labor)}</td></tr>
              <tr><td>Sales tax {taxBp ? `(${formatPercentBp(taxBp)} on materials)` : ""}</td><td style={num}>{formatCents(totals.tax)}</td></tr>
              <tr><td><strong>Invoice total</strong></td><td style={num}><strong>{formatCents(totals.total)}</strong></td></tr>
              <tr><td>Payments received</td><td style={num}>−{formatCents(totals.paid)}</td></tr>
              <tr><td><strong>Balance due</strong></td><td style={{ ...num, fontSize: "1.2rem" }}><strong>{formatCents(totals.balance)}</strong></td></tr>
            </tbody>
          </table>
          {totals.hasHoursWithoutRate ? <p className="error" style={{ marginTop: 12 }}>Some lines have labor hours. Enter a labor rate above so they&apos;re priced.</p> : null}
          <p className="note" style={{ margin: "8px 0 0", fontSize: ".85rem" }}>Your material cost {formatCents(totals.cost)} · markup earned {formatCents(totals.materials - totals.cost)} (never printed)</p>
        </div>
      </div>

      <div className="card stack">
        <h2 style={{ margin: 0 }}>Send to the customer</h2>
        <p className="note" style={{ margin: 0 }}>
          The customer gets a link to view, print or save the invoice. No account needed.
          {invoice.sentAt ? ` Last sent ${new Date(invoice.sentAt).toLocaleString()}.` : ""}
        </p>
        {canEdit ? (
          <>
            <div className="grid2">
              <div>
                <label htmlFor="sendTo">Email to</label>
                <input id="sendTo" type="email" value={sendTo} onChange={(e) => setSendTo(e.target.value)} placeholder="customer@example.com" />
              </div>
              <div>
                <label htmlFor="sendMsg">Message (optional)</label>
                <input id="sendMsg" value={sendMsg} onChange={(e) => setSendMsg(e.target.value)} placeholder="e.g. Thanks again, it was a pleasure working with you." />
              </div>
            </div>
            {sendState.error ? <p className="error" role="alert">{sendState.error}</p> : sendState.ok ? <p className="ok" role="status">{sendState.ok}</p> : null}
            <div className="row">
              <button type="button" className="btn" disabled={sendState.busy || !sendTo.trim()} onClick={() => void sendEmail()}>{sendState.busy ? "Sending…" : "Email invoice"}</button>
              <a className="btn secondary" href={`sms:${smsTo}?&body=${encodeURIComponent(smsBody)}`} onClick={() => void openText()}>Text invoice</a>
              <button type="button" className="btn secondary" onClick={() => { void navigator.clipboard.writeText(invoice.link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }); }}>{copied ? "Link copied" : "Copy link"}</button>
              <a className="btn secondary" href={invoice.link} target="_blank" rel="noreferrer">View as customer</a>
            </div>
            <p className="note" style={{ margin: 0, fontSize: ".85rem" }}>
              Text invoice opens your phone&apos;s messages app with the link filled in{smsTo ? "" : " (add a cell number to the customer to fill in the number)"}. On a computer it works where a messages app is set up.
            </p>
            <form action={resetInvoiceLinkAction} className="row">
              <input type="hidden" name="id" value={invoice.id} />
              <ConfirmButton className="btn small secondary" message="Make a new link? The old link will stop working for anyone who has it.">Make a new link</ConfirmButton>
              <span className="note" style={{ fontSize: ".85rem" }}>if the link went to the wrong person.</span>
            </form>
          </>
        ) : null}
      </div>

      {canEdit ? (
        <form action={deleteInvoiceAction}>
          <input type="hidden" name="id" value={invoice.id} />
          <ConfirmButton className="btn small danger" message={`Delete invoice #${invoice.number}? This can't be undone.`}>Delete invoice</ConfirmButton>
        </form>
      ) : null}
    </>
  );
}
