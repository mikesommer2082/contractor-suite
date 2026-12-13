import { and, asc, desc, eq, like, or } from "drizzle-orm";
import type { Db } from "@/db";
import { customers, estimates } from "@/db/schema";
import type { TenantContext } from "./context";
import { assertCan } from "./permissions";
import { NotFoundError, UserError } from "./errors";

// The company's customers. Every query is filtered by ctx.companyId.

export type CustomerInput = { name: string; phone: string; cellPhone: string; email: string; address: string; notes: string };

function clean(input: CustomerInput) {
  const name = input.name.trim();
  if (!name) throw new UserError("Enter the customer's name.");
  const email = input.email.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UserError("That email address doesn't look right.");
  const opt = (v: string, n: number) => v.trim().slice(0, n) || null;
  return {
    name: name.slice(0, 200),
    phone: opt(input.phone, 40),
    cellPhone: opt(input.cellPhone, 40),
    email: opt(email, 254),
    address: opt(input.address, 300),
    notes: opt(input.notes, 1000),
  };
}

export async function createCustomer(db: Db, ctx: TenantContext, input: CustomerInput): Promise<number> {
  assertCan(ctx.role, "data.edit");
  const [r] = await db.insert(customers).values({ companyId: ctx.companyId, ...clean(input) }).$returningId();
  return r.id;
}

export async function updateCustomer(db: Db, ctx: TenantContext, id: number, input: CustomerInput) {
  assertCan(ctx.role, "data.edit");
  await getCustomer(db, ctx, id);
  await db.update(customers).set(clean(input)).where(and(eq(customers.id, id), eq(customers.companyId, ctx.companyId)));
}

export async function deleteCustomer(db: Db, ctx: TenantContext, id: number) {
  assertCan(ctx.role, "data.edit");
  await getCustomer(db, ctx, id);
  // Their estimates stay, without a customer attached.
  await db.delete(customers).where(and(eq(customers.id, id), eq(customers.companyId, ctx.companyId)));
}

export async function getCustomer(db: Db, ctx: TenantContext, id: number) {
  assertCan(ctx.role, "data.view");
  const [c] = await db.select().from(customers).where(and(eq(customers.id, id), eq(customers.companyId, ctx.companyId)));
  if (!c) throw new NotFoundError("Customer not found.");
  return c;
}

export async function listCustomers(db: Db, ctx: TenantContext, search = "") {
  assertCan(ctx.role, "data.view");
  const q = search.trim();
  const where = q
    ? and(eq(customers.companyId, ctx.companyId), or(like(customers.name, `%${q}%`), like(customers.phone, `%${q}%`), like(customers.cellPhone, `%${q}%`), like(customers.email, `%${q}%`), like(customers.address, `%${q}%`)))
    : eq(customers.companyId, ctx.companyId);
  return db.select().from(customers).where(where).orderBy(asc(customers.name)).limit(1000);
}

export async function customerEstimates(db: Db, ctx: TenantContext, customerId: number) {
  assertCan(ctx.role, "data.view");
  return db
    .select({ id: estimates.id, number: estimates.number, jobName: estimates.jobName, estimateDate: estimates.estimateDate, status: estimates.status })
    .from(estimates)
    .where(and(eq(estimates.companyId, ctx.companyId), eq(estimates.customerId, customerId)))
    .orderBy(desc(estimates.number));
}

// ---------- Spreadsheet import (Wave, QuickBooks, Google Sheets, etc.) ----------

const CUSTOMER_ALIASES: Record<string, string[]> = {
  name: ["customername", "customer", "name", "displayname", "fullname", "contactname", "client", "clientname"],
  company: ["companyname", "company", "business", "businessname", "organization"],
  first: ["firstname", "first", "contactfirstname", "givenname"],
  last: ["lastname", "last", "contactlastname", "surname", "familyname"],
  email: ["email", "emailaddress", "contactemail", "primaryemail"],
  phone: ["phone", "phonenumber", "telephone", "workphone", "homephone", "businessphone", "primaryphone"],
  cell: ["mobile", "mobilephone", "mobilenumber", "cell", "cellphone", "cellnumber"],
  address1: ["addressline1", "address1", "address", "street", "streetaddress", "billingaddress1", "billingaddress", "billingaddressline1", "billingstreet"],
  address2: ["addressline2", "address2", "billingaddress2", "billingaddressline2", "suite", "unit"],
  ship1: ["shippingaddress1", "shippingaddressline1", "shippingstreet"],
  ship2: ["shippingaddress2", "shippingaddressline2"],
  shipCity: ["shippingcity"],
  shipState: ["shippingprovince", "shippingstate"],
  shipZip: ["shippingpostalcode", "shippingzip"],
  shipContact: ["shiptocontact"],
  instructions: ["deliveryinstructions"],
  city: ["city", "town", "billingcity"],
  state: ["provincestate", "state", "province", "stateprovince", "region", "billingstate", "billingprovince"],
  zip: ["postalcodezip", "zip", "zipcode", "postalcode", "postcode", "zippostalcode", "billingzip", "billingpostalcode"],
  notes: ["notes", "note", "comments", "description", "internalnotes", "accountnumber"],
};

export type CustomerImportResult = { created: number; updated: number; skipped: number; errors: string[] };

export async function importCustomersCsv(db: Db, ctx: TenantContext, text: string): Promise<CustomerImportResult> {
  assertCan(ctx.role, "data.edit");
  const { parseCsv } = await import("@/lib/csv");
  if (text.length > 2_000_000) throw new UserError("That file is too big. Split it into files under 2 MB.");
  const rows = parseCsv(text);
  if (rows.length < 2) throw new UserError("The file needs a header row and at least one customer.");
  if (rows.length > 5001) throw new UserError("Import up to 5,000 customers at a time.");
  const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");
  const header = rows[0].map(norm);
  const col: Record<string, number> = {};
  for (const [key, names] of Object.entries(CUSTOMER_ALIASES)) {
    const idx = names.map((n) => header.indexOf(n)).find((i) => i >= 0 && !Object.values(col).includes(i));
    if (idx !== undefined) col[key] = idx;
  }
  if (col.name === undefined && col.company === undefined && col.first === undefined && col.last === undefined) {
    throw new UserError("Couldn't find a customer name column in the first row (looked for Customer name, Name, Company name, First name or Last name).");
  }
  const get = (r: string[], k: string) => (col[k] === undefined ? "" : (r[col[k]] ?? "").trim());

  const existing = await db.select().from(customers).where(eq(customers.companyId, ctx.companyId));
  const byName = new Map(existing.map((c) => [c.name.toLowerCase(), c]));
  const result: CustomerImportResult = { created: 0, updated: 0, skipped: 0, errors: [] };

  for (let n = 1; n < rows.length; n++) {
    const r = rows[n];
    try {
      const person = [get(r, "first"), get(r, "last")].filter(Boolean).join(" ");
      const name = get(r, "name") || get(r, "company") || person;
      if (!name) { result.skipped++; continue; }
      const addr = (a1: string, a2: string, city: string, state: string, zip: string) =>
        [get(r, a1), get(r, a2), [get(r, city), [get(r, state), get(r, zip)].filter(Boolean).join(" ")].filter(Boolean).join(", ")].filter(Boolean).join(", ");
      const address = addr("address1", "address2", "city", "state", "zip");
      const shipTo = addr("ship1", "ship2", "shipCity", "shipState", "shipZip");
      const shipContact = get(r, "shipContact");
      // Keep a contact person's name when the customer is listed under a company, plus any second address.
      const noteParts = [
        get(r, "notes"),
        person && person.toLowerCase() !== name.toLowerCase() ? `Contact: ${person}` : "",
        shipTo && shipTo !== address ? `Job/shipping address: ${shipTo}${shipContact ? ` (${shipContact})` : ""}` : "",
        get(r, "instructions"),
      ].filter(Boolean);
      const input: CustomerInput = { name, phone: get(r, "phone"), cellPhone: get(r, "cell"), email: get(r, "email"), address, notes: noteParts.join(" · ") };
      const old = byName.get(name.toLowerCase());
      if (old) {
        // Fill in blanks on an existing customer; never overwrite what's already there.
        const merged: CustomerInput = {
          name: old.name, phone: old.phone || input.phone, cellPhone: old.cellPhone || input.cellPhone, email: old.email || input.email,
          address: old.address || input.address, notes: old.notes || input.notes,
        };
        const changed = (["phone", "cellPhone", "email", "address", "notes"] as const).some((k) => (old[k] ?? "") !== merged[k]);
        if (changed) { await updateCustomer(db, ctx, old.id, merged); result.updated++; } else result.skipped++;
      } else {
        const id = await createCustomer(db, ctx, input);
        byName.set(name.toLowerCase(), { ...input, id, companyId: ctx.companyId, createdAt: new Date() } as unknown as typeof existing[number]);
        result.created++;
      }
    } catch (err) {
      if (result.errors.length < 50) result.errors.push(`Row ${n + 1}: ${err instanceof UserError ? err.message : "couldn't be read"}`);
    }
  }
  return result;
}
