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
