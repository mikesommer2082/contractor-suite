import Link from "next/link";

// Switch between the two views of the Pricing tab.
export function PricingViews({ current }: { current: "list" | "edit" }) {
  const tab = (key: "list" | "edit", href: string, label: string) => (
    <Link
      href={href}
      aria-current={current === key ? "page" : undefined}
      className={current === key ? "btn small" : "btn small secondary"}
      style={{ borderRadius: 0 }}
    >
      {label}
    </Link>
  );
  return (
    <div style={{ display: "inline-flex", borderRadius: 8, overflow: "hidden" }}>
      {tab("list", "/app/items", "Price list")}
      {tab("edit", "/app/items/manage", "Edit all items")}
    </div>
  );
}
