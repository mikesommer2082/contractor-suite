import { describe, it, expect } from "vitest";
import { priceItem, itemCost } from "@/lib/pricing";
import { productIdFromUrl, retailerFromUrl } from "@/lib/retailers";
import { parseDollars, parsePercent, formatCents, parseHours, formatHours } from "@/lib/money";

describe("pricing rules", () => {
  const prices = { homedepot: 389, lowes: 375, menards: 412 };
  it("uses the lowest store by default", () => {
    expect(itemCost("lowest", prices, null)).toEqual({ cents: 375, from: "lowes" });
  });
  it("uses a chosen store or manual cost", () => {
    expect(itemCost("menards", prices, null)).toEqual({ cents: 412, from: "menards" });
    expect(itemCost("manual", prices, 500)).toEqual({ cents: 500, from: "manual" });
    expect(itemCost("homedepot", { lowes: 1 }, null)).toEqual({ cents: null, from: null });
  });
  it("marks up cost by override else category, and adds labor unmarked", () => {
    const base = { costSource: "lowest" as const, prices, manualCostCents: null, laborCents: 150 };
    expect(priceItem({ ...base, markupBpOverride: null, categoryMarkupBp: 2500 })).toMatchObject({ costCents: 375, markupBp: 2500, sellCents: 469, totalCents: 619 });
    expect(priceItem({ ...base, markupBpOverride: 1000, categoryMarkupBp: 2500 })).toMatchObject({ markupBp: 1000, sellCents: 413, totalCents: 563 });
    expect(priceItem({ ...base, markupBpOverride: null, categoryMarkupBp: null })).toMatchObject({ markupBp: 0, sellCents: 375 });
  });
  it("leaves labor hours out of the total until an estimate gives a labor rate", () => {
    const base = { costSource: "lowest" as const, prices, manualCostCents: null, laborCents: 0, markupBpOverride: null, categoryMarkupBp: 2500, laborHoursX10000: 2500 };
    expect(priceItem(base)).toMatchObject({ sellCents: 469, laborCents: 0, laborHoursX10000: 2500, totalCents: 469 });
    expect(priceItem({ ...base, laborRateCents: 6500 })).toMatchObject({ laborCents: 1625, totalCents: 2094 });
  });
  it("parses labor hours", () => {
    expect(parseHours("0.25")).toBe(2500);
    expect(parseHours("1.5 hr")).toBe(15000);
    expect(parseHours("")).toBeNull();
    expect(() => parseHours("abc")).toThrow();
    expect(formatHours(15000)).toBe("1.5 hr");
    // Four decimal places.
    expect(parseHours("0.0625")).toBe(625);
    expect(parseHours("1.0001")).toBe(10001);
    expect(() => parseHours("0.00001")).toThrow();
    expect(formatHours(625)).toBe("0.0625 hr");
  });
});

describe("store links", () => {
  it("reads product numbers from each retailer's links", () => {
    expect(productIdFromUrl("homedepot", "https://www.homedepot.com/p/312528776")).toBe("312528776");
    expect(productIdFromUrl("homedepot", "https://www.homedepot.com/p/Some-Stud-2-in-x-4-in/312528776?x=1")).toBe("312528776");
    expect(productIdFromUrl("lowes", "https://www.lowes.com/pd/2-in-x-4-in-x-8-ft-Whitewood-Stud/1000525943")).toBe("1000525943");
    expect(productIdFromUrl("menards", "https://www.menards.com/main/building-materials/x/p-1444451086746-c-13125.htm")).toBe("1444451086746");
    expect(productIdFromUrl("lowes", "https://www.homedepot.com/p/312528776")).toBeNull();
    expect(retailerFromUrl("https://www.menards.com/main/x.htm")).toBe("menards");
    expect(retailerFromUrl("https://evilhomedepot.com/p/1")).toBeNull();
  });
});

describe("money input", () => {
  it("parses dollars and percents", () => {
    expect(parseDollars("$1,234.56")).toBe(123456);
    expect(parseDollars("")).toBeNull();
    expect(() => parseDollars("abc")).toThrow();
    expect(parsePercent("25%")).toBe(2500);
    expect(parsePercent("12.5")).toBe(1250);
    expect(formatCents(123456)).toBe("$1,234.56");
  });
});
