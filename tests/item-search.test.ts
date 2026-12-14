import { describe, it, expect } from "vitest";
import { searchItems, matchesSearch, sortItems, itemIdentity } from "@/lib/item-search";

const items = [
  { name: "Drill kit", skus: "1001234 5555", manufacturer: "DEWALT", modelNumber: "DCD-794D1" },
  { name: "Impact driver", skus: "2000001", manufacturer: "Milwaukee", modelNumber: "2953-20" },
  { name: "Wood screws", skus: "", manufacturer: null, modelNumber: null },
  { name: "Saw blade", skus: "300", manufacturer: "Diablo", modelNumber: "D0740" },
];

describe("item search", () => {
  it("filters by the chosen field", () => {
    expect(searchItems(items, "dewalt").map((i) => i.name)).toEqual(["Drill kit"]);
    expect(searchItems(items, "dewalt", "name")).toEqual([]);
    expect(searchItems(items, "2953", "model").map((i) => i.name)).toEqual(["Impact driver"]);
    expect(searchItems(items, "2953", "sku")).toEqual([]);
    expect(searchItems(items, "5555", "sku").map((i) => i.name)).toEqual(["Drill kit"]);
    expect(searchItems(items, "mil", "manufacturer").map((i) => i.name)).toEqual(["Impact driver"]);
    // Dashes don't matter in model numbers.
    expect(matchesSearch(items[0], "dcd794", "model")).toBe(true);
    expect(matchesSearch(items[0], "", "model")).toBe(true);
  });

  it("sorts with blanks last and numbers in number order", () => {
    expect(sortItems(items, "sku").map((i) => i.skus)).toEqual(["300", "1001234 5555", "2000001", ""]);
    expect(sortItems(items, "manufacturer").map((i) => i.manufacturer)).toEqual(["DEWALT", "Diablo", "Milwaukee", null]);
    expect(sortItems(items, "model").map((i) => i.modelNumber)).toEqual(["2953-20", "D0740", "DCD-794D1", null]);
    expect(sortItems(items).map((i) => i.name)).toEqual(["Drill kit", "Impact driver", "Saw blade", "Wood screws"]);
    expect(itemIdentity(items[0])).toBe("DEWALT · Model DCD-794D1 · SKU 1001234 5555");
  });
});
