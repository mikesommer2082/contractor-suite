import { describe, it, expect } from "vitest";
import { db, newCompany, newMember } from "./helpers";
import { createCustomer, importCustomersCsv, listCustomers } from "@/server/customers";

describe("customer import", () => {
  it("reads a Wave-style export, fills blanks on existing customers, and skips duplicates", async () => {
    const d = await db();
    const ctx = await newCompany("Wave Co");
    await createCustomer(d, ctx, { name: "Jane Smith", phone: "740-555-0100", cellPhone: "", email: "", address: "", notes: "" });
    const csv = [
      "Customer Name,Email,First Name,Last Name,Phone,Mobile,Address Line 1,Address Line 2,City,Province/State,Country,Postal Code/Zip,Account Number",
      "Jane Smith,jane@example.com,Jane,Smith,111,,1 Main St,,Lancaster,Ohio,United States,43130,",
      "Acme Builders,office@acme.test,Bob,Jones,740-555-0200,740-555-0300,9 Oak Ave,Suite 2,Columbus,OH,US,43215,A-17",
      ",,,,,,,,,,,,",
    ].join("\n");
    const r = await importCustomersCsv(d, ctx, csv);
    expect(r).toMatchObject({ created: 1, updated: 1 });
    const list = await listCustomers(d, ctx);
    expect(list.find((c) => c.name === "Jane Smith")).toMatchObject({ phone: "740-555-0100", email: "jane@example.com", address: "1 Main St, Lancaster, Ohio 43130" });
    expect(list.find((c) => c.name === "Acme Builders")).toMatchObject({ cellPhone: "740-555-0300", address: "9 Oak Ave, Suite 2, Columbus, OH 43215", notes: "A-17 · Contact: Bob Jones" });
    const again = await importCustomersCsv(d, ctx, csv);
    expect(again).toMatchObject({ created: 0, updated: 0 });
    await expect(importCustomersCsv(d, ctx, "foo,bar\n1,2\n")).rejects.toThrow(/name column/);
    await expect(importCustomersCsv(d, await newMember(ctx, "viewer"), csv)).rejects.toThrow(/permission/);
  });
});

describe("Wave customer export format", () => {
  it("reads Wave's real column names", async () => {
    const d = await db();
    const ctx = await newCompany("Wave Real");
    const csv = [
      "id,company,firstName,lastName,email,phone,fax,mobile,tollFree,website,billingAddress1,billingAddress2,billingCity,billingProvince,billingCountry,billingPostalCode,shippingAddress1,shippingAddress2,shippingCity,shippingProvince,shippingCountry,shippingPostalCode,shipToContact,shipToPhone,deliveryInstructions,currency,balance,overdue,createdAt",
      "abc,Acme LLC,Jo,Doe,jo@acme.test,740-555-0100,,740-555-0101,,,1 Main St,,Lancaster,Ohio,United States,43130,9 Job Rd,,Carroll,Ohio,United States,43112,Jo Doe,,,USD,0,0,2021-02-09T12:02:55.000Z",
      "def,Pat Lee,Pat,Lee,,614-555-0199,,,,,2 Oak Ave,,Groveport,Ohio,United States,43125,,,,,,,,,,USD,0,0,2021-02-09T12:02:55.000Z",
    ].join("\n");
    expect(await importCustomersCsv(d, ctx, csv)).toMatchObject({ created: 2 });
    const list = await listCustomers(d, ctx);
    expect(list.find((c) => c.name === "Acme LLC")).toMatchObject({
      email: "jo@acme.test", phone: "740-555-0100", cellPhone: "740-555-0101", address: "1 Main St, Lancaster, Ohio 43130",
      notes: "Contact: Jo Doe · Job/shipping address: 9 Job Rd, Carroll, Ohio 43112 (Jo Doe)",
    });
    expect(list.find((c) => c.name === "Pat Lee")).toMatchObject({ address: "2 Oak Ave, Groveport, Ohio 43125", notes: null });
  });
});

describe("QuickBooks customer exports", () => {
  it("reads a QuickBooks Online Excel export with title rows, multi-line addresses and a footer", async () => {
    const { readSheet } = await import("read-excel-file/node");
    const fs = await import("node:fs");
    const { importCustomerRows } = await import("@/server/customers");
    const data = await readSheet(fs.readFileSync("tests/fixtures/qbo-contact-list.xlsx"));
    const rows = data.map((r) => r.map((c) => (c === null || c === undefined ? "" : String(c))));
    const d = await db();
    const ctx = await newCompany("QBO");
    expect(await importCustomerRows(d, ctx, rows)).toMatchObject({ created: 2, errors: [] });
    const list = await listCustomers(d, ctx);
    expect(list.map((c) => c.name)).toEqual(["Acme Builders", "Jane Smith"]);
    expect(list.find((c) => c.name === "Jane Smith")).toMatchObject({ phone: "Phone: 740-555-0100", email: "jane@example.com", address: "12 Elm St, Lancaster, OH  43130", notes: null });
    expect(list.find((c) => c.name === "Acme Builders")).toMatchObject({ address: "9 Oak Ave, Columbus, OH 43215", notes: "Contact: Bob Jones · Job/shipping address: 4 Site Rd, Carroll, OH 43112" });
  });

  it("reads QuickBooks Online and Desktop CSV column names", async () => {
    const d = await db();
    const ctx = await newCompany("QB CSV");
    await importCustomersCsv(d, ctx, "Name,Company name,Street Address,City,State,Country,Zip,Phone,Email,Customer type,Attachments,Currency,Open Balance,Notes\nPat Lee,,2 Oak Ave,Groveport,OH,USA,43125,614-555-0199,pat@example.com,,,USD,0.00,Gate code 1234\n");
    await importCustomersCsv(d, ctx, "Active Status,Customer,Balance,Company,First Name,Last Name,Main Phone,Main Email,Mobile,Bill to 1,Bill to 2,Bill to 3,Primary Contact\nActive,Lake Homes LLC,0.00,Lake Homes LLC,Sam,Ray,740-555-0111,sam@lake.test,740-555-0112,Lake Homes LLC,5 Shore Dr,\"Lancaster, OH 43130\",Sam Ray\n");
    const list = await listCustomers(d, ctx);
    expect(list.find((c) => c.name === "Pat Lee")).toMatchObject({ address: "2 Oak Ave, Groveport, OH 43125", email: "pat@example.com", notes: "Gate code 1234" });
    expect(list.find((c) => c.name === "Lake Homes LLC")).toMatchObject({ phone: "740-555-0111", cellPhone: "740-555-0112", address: "5 Shore Dr, Lancaster, OH 43130", notes: "Contact: Sam Ray" });
  });
});
