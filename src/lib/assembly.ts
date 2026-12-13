// Assembly pricing, shared by the server and the assembly editor.
// Money in cents, quantity in thousandths, hours in ten-thousandths.

export type AssemblyComponentView = {
  itemId: number;
  name: string;
  unit: string;
  qtyX1000: number;
  sellCents: number | null;
  costCents: number | null;
  laborCents: number;
  laborHoursX10000: number | null;
};

// Per one assembly unit. Labor dollars and hours include the assembly's extra labor.
export type AssemblyPrice = {
  materialCents: number;
  costCents: number;
  laborCents: number;
  laborHoursX10000: number | null;
  // Items with no price yet (counted as $0).
  unpriced: number;
};

const times = (qtyX1000: number, cents: number) => Math.round((qtyX1000 * cents) / 1000);

export function priceAssembly(a: { laborCents: number; laborHoursX10000: number | null }, components: AssemblyComponentView[]): AssemblyPrice {
  let materialCents = 0, costCents = 0, laborCents = a.laborCents, hours = a.laborHoursX10000 ?? 0, unpriced = 0;
  let anyHours = a.laborHoursX10000 !== null;
  for (const c of components) {
    if (c.sellCents === null) unpriced++;
    materialCents += times(c.qtyX1000, c.sellCents ?? 0);
    costCents += times(c.qtyX1000, c.costCents ?? c.sellCents ?? 0);
    laborCents += times(c.qtyX1000, c.laborCents);
    if (c.laborHoursX10000 !== null) {
      anyHours = true;
      hours += times(c.qtyX1000, c.laborHoursX10000);
    }
  }
  return { materialCents, costCents, laborCents, laborHoursX10000: anyHours ? hours : null, unpriced };
}

