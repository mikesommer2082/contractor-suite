import {
  mysqlTable, int, varchar, timestamp, datetime, boolean, mysqlEnum, uniqueIndex, index, char, date, mediumtext, text,
} from "drizzle-orm/mysql-core";

export const ROLES = ["owner", "estimator", "viewer"] as const;
export type Role = (typeof ROLES)[number];

// A contractor's business. Every business row in the app belongs to one company.
export const companies = mysqlTable("companies", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 200 }).notNull(),
  // trial | active | past_due | canceled | unpaid | incomplete | free (see src/server/billing.ts).
  subscriptionStatus: varchar("subscription_status", { length: 30 }).notNull().default("trial"),
  stripeCustomerId: varchar("stripe_customer_id", { length: 100 }),
  stripeSubscriptionId: varchar("stripe_subscription_id", { length: 100 }),
  billingInterval: varchar("billing_interval", { length: 10 }),
  currentPeriodEnd: datetime("current_period_end"),
  // Null = 14 days after created_at.
  trialEndsAt: datetime("trial_ends_at"),
  pastDueSince: datetime("past_due_since"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Lookup charges billed for a month, one row per company and month, so nothing is billed twice.
export const billingOverages = mysqlTable(
  "billing_overages",
  {
    id: int("id").autoincrement().primaryKey(),
    companyId: int("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    month: char("month", { length: 7 }).notNull(), // YYYY-MM
    lookups: int("lookups").notNull(),
    amountCents: int("amount_cents").notNull(),
    stripeRef: varchar("stripe_ref", { length: 100 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("billing_overages_company_month").on(t.companyId, t.month)],
);

export const users = mysqlTable(
  "users",
  {
    id: int("id").autoincrement().primaryKey(),
    email: varchar("email", { length: 254 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    // Null until an invited user sets a password.
    passwordHash: varchar("password_hash", { length: 255 }),
    emailVerifiedAt: datetime("email_verified_at"),
    isPlatformAdmin: boolean("is_platform_admin").notNull().default(false),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("users_email_uq").on(t.email)],
);

// Which company a user belongs to, and their role there. One company per user for now.
export const memberships = mysqlTable(
  "memberships",
  {
    id: int("id").autoincrement().primaryKey(),
    companyId: int("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    userId: int("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: mysqlEnum("role", ROLES).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("memberships_user_uq").on(t.userId), index("memberships_company_idx").on(t.companyId)],
);

// Login sessions. Only a SHA-256 hash of the cookie token is stored.
export const sessions = mysqlTable(
  "sessions",
  {
    id: int("id").autoincrement().primaryKey(),
    tokenHash: char("token_hash", { length: 64 }).notNull(),
    userId: int("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    expiresAt: datetime("expires_at").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("sessions_token_uq").on(t.tokenHash), index("sessions_user_idx").on(t.userId)],
);

// One-time links sent by email: verify address, reset password, accept invite.
export const emailTokens = mysqlTable(
  "email_tokens",
  {
    id: int("id").autoincrement().primaryKey(),
    tokenHash: char("token_hash", { length: 64 }).notNull(),
    userId: int("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    purpose: mysqlEnum("purpose", ["verify", "reset", "invite"]).notNull(),
    expiresAt: datetime("expires_at").notNull(),
    usedAt: datetime("used_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("email_tokens_token_uq").on(t.tokenHash)],
);

// Pricing categories (first company-owned table; Phase 2 builds the screens).
// Markup is stored in basis points: 2500 = 25.00%.
export const categories = mysqlTable(
  "categories",
  {
    id: int("id").autoincrement().primaryKey(),
    companyId: int("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    markupBp: int("markup_bp").notNull().default(0),
    // Sub-categories sit one level under a top-level category.
    parentId: int("parent_id"),
    // A sub-category can use its parent's markup instead of its own.
    inheritMarkup: boolean("inherit_markup").notNull().default(false),
    // Display order among siblings (lower first), then by name.
    position: int("position").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("categories_company_parent_name_uq").on(t.companyId, t.parentId, t.name)],
);

// ---------------- Phase 2: pricing database ----------------

export const RETAILERS = ["homedepot", "lowes", "menards"] as const;
export type Retailer = (typeof RETAILERS)[number];
export const COST_SOURCES = ["lowest", "homedepot", "lowes", "menards", "manual"] as const;
export type CostSource = (typeof COST_SOURCES)[number];

// Per-company settings for price lookups.
export const companySettings = mysqlTable("company_settings", {
  companyId: int("company_id").primaryKey().references(() => companies.id, { onDelete: "cascade" }),
  zip: varchar("zip", { length: 10 }),
  // Most lookups the company may run per calendar month (spending cap).
  monthlyLookupLimit: int("monthly_lookup_limit").notNull().default(1300),
  // Company details printed on estimates, and estimate defaults (Phase 3).
  address: varchar("address", { length: 300 }),
  phone: varchar("phone", { length: 40 }),
  email: varchar("email", { length: 254 }),
  defaultTaxBp: int("default_tax_bp").notNull().default(0),
  defaultLaborRateCents: int("default_labor_rate_cents"),
  estimateTerms: varchar("estimate_terms", { length: 2000 }),
  // Invoice defaults: terms printed on invoices and days until payment is due.
  invoiceTerms: varchar("invoice_terms", { length: 2000 }),
  invoiceDueDays: int("invoice_due_days").notNull().default(30),
  // Look and feel: a theme id from src/lib/themes.ts and an optional logo image (data URL, under 300 KB).
  theme: varchar("theme", { length: 20 }),
  logoDataUrl: mediumtext("logo_data_url"),
});

// Which store of each retailer a company prices from.
export const companyStores = mysqlTable(
  "company_stores",
  {
    id: int("id").autoincrement().primaryKey(),
    companyId: int("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    retailer: mysqlEnum("retailer", RETAILERS).notNull(),
    storeNumber: varchar("store_number", { length: 20 }),
    storeName: varchar("store_name", { length: 200 }),
    enabled: boolean("enabled").notNull().default(true),
  },
  (t) => [uniqueIndex("company_stores_uq").on(t.companyId, t.retailer)],
);

export const items = mysqlTable(
  "items",
  {
    id: int("id").autoincrement().primaryKey(),
    companyId: int("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 200 }).notNull(),
    unit: varchar("unit", { length: 30 }).notNull().default("ea"),
    categoryId: int("category_id").references(() => categories.id, { onDelete: "set null" }),
    // Overrides the category markup when set. Basis points: 2500 = 25%.
    markupBpOverride: int("markup_bp_override"),
    laborCents: int("labor_cents").notNull().default(0),
    // Labor in hours per unit instead of dollars (ten-thousandths: 2500 = 0.25 hr). When set,
    // labor_cents is 0 and the estimate's labor rate turns the hours into dollars.
    laborHoursX10000: int("labor_hours_x10000"),
    costSource: mysqlEnum("cost_source", COST_SOURCES).notNull().default("lowest"),
    manualCostCents: int("manual_cost_cents"),
    notes: varchar("notes", { length: 1000 }),
    // Brand and manufacturer's model number; filled by a price refresh when blank.
    manufacturer: varchar("manufacturer", { length: 100 }),
    modelNumber: varchar("model_number", { length: 60 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  (t) => [index("items_company_idx").on(t.companyId, t.name)],
);

// Product page for an item at each retailer, plus the latest price found there.
export const itemStoreLinks = mysqlTable(
  "item_store_links",
  {
    id: int("id").autoincrement().primaryKey(),
    companyId: int("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    itemId: int("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
    retailer: mysqlEnum("retailer", RETAILERS).notNull(),
    url: varchar("url", { length: 1000 }).notNull(),
    productId: varchar("product_id", { length: 40 }),
    // Store price as listed (for the whole package).
    priceCents: int("price_cents"),
    // How many of the item's units come in the store's package (thousandths: 100000 = 100).
    // Blank means 1. The item's cost per unit is the store price divided by this.
    packQtyX1000: int("pack_qty_x1000"),
    // The store's own item number (Home Depot store SKU, Lowe's item #, Menards SKU).
    // Typed in, or filled in by a price update when the store sends it.
    sku: varchar("sku", { length: 40 }),
    regularPriceCents: int("regular_price_cents"),
    inStock: boolean("in_stock"),
    storeNumber: varchar("store_number", { length: 20 }),
    pricedAt: datetime("priced_at"),
    lastError: varchar("last_error", { length: 300 }),
  },
  (t) => [uniqueIndex("item_store_links_uq").on(t.itemId, t.retailer), index("item_store_links_company_idx").on(t.companyId)],
);

// One click of Refresh.
export const refreshJobs = mysqlTable(
  "refresh_jobs",
  {
    id: int("id").autoincrement().primaryKey(),
    companyId: int("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    userId: int("user_id").references(() => users.id, { onDelete: "set null" }),
    status: mysqlEnum("status", ["running", "done", "failed"]).notNull().default("running"),
    lookupCount: int("lookup_count").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    finishedAt: datetime("finished_at"),
  },
  (t) => [index("refresh_jobs_company_idx").on(t.companyId, t.createdAt)],
);

// One Apify run (one retailer) inside a refresh job.
export const refreshRuns = mysqlTable(
  "refresh_runs",
  {
    id: int("id").autoincrement().primaryKey(),
    companyId: int("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    jobId: int("job_id").notNull().references(() => refreshJobs.id, { onDelete: "cascade" }),
    retailer: mysqlEnum("retailer", RETAILERS).notNull(),
    apifyRunId: varchar("apify_run_id", { length: 40 }),
    datasetId: varchar("dataset_id", { length: 40 }),
    status: mysqlEnum("status", ["starting", "running", "collected", "failed"]).notNull().default("starting"),
    costMicros: int("cost_micros"),
    error: varchar("error", { length: 500 }),
    startedAt: timestamp("started_at").defaultNow().notNull(),
    lastCheckedAt: datetime("last_checked_at"),
    finishedAt: datetime("finished_at"),
  },
  (t) => [uniqueIndex("refresh_runs_apify_uq").on(t.apifyRunId), index("refresh_runs_status_idx").on(t.status)],
);

// One item checked at one store. The unit customers are billed for.
export const lookups = mysqlTable(
  "lookups",
  {
    id: int("id").autoincrement().primaryKey(),
    companyId: int("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    userId: int("user_id").references(() => users.id, { onDelete: "set null" }),
    jobId: int("job_id").notNull().references(() => refreshJobs.id, { onDelete: "cascade" }),
    runId: int("run_id").references(() => refreshRuns.id, { onDelete: "set null" }),
    itemId: int("item_id").references(() => items.id, { onDelete: "set null" }),
    retailer: mysqlEnum("retailer", RETAILERS).notNull(),
    productId: varchar("product_id", { length: 40 }).notNull(),
    storeNumber: varchar("store_number", { length: 20 }),
    status: mysqlEnum("status", ["queued", "ok", "failed"]).notNull().default("queued"),
    priceCents: int("price_cents"),
    error: varchar("error", { length: 300 }),
    // Billing (Phase 4) marks when this lookup was reported to Stripe.
    billedAt: datetime("billed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    completedAt: datetime("completed_at"),
  },
  (t) => [index("lookups_company_month_idx").on(t.companyId, t.createdAt), index("lookups_run_idx").on(t.runId)],
);

// ---------------- Phase 3: customers and estimates ----------------

export const customers = mysqlTable(
  "customers",
  {
    id: int("id").autoincrement().primaryKey(),
    companyId: int("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 200 }).notNull(),
    phone: varchar("phone", { length: 40 }),
    cellPhone: varchar("cell_phone", { length: 40 }),
    email: varchar("email", { length: 254 }),
    address: varchar("address", { length: 300 }),
    notes: varchar("notes", { length: 1000 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("customers_company_name_idx").on(t.companyId, t.name)],
);

export const ESTIMATE_STATUSES = ["draft", "sent", "accepted", "declined"] as const;
export type EstimateStatus = (typeof ESTIMATE_STATUSES)[number];

export const estimates = mysqlTable(
  "estimates",
  {
    id: int("id").autoincrement().primaryKey(),
    companyId: int("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    // Shown to the customer; counts up per company from 1001.
    number: int("number").notNull(),
    customerId: int("customer_id").references(() => customers.id, { onDelete: "set null" }),
    jobName: varchar("job_name", { length: 200 }),
    jobAddress: varchar("job_address", { length: 300 }),
    estimateDate: date("estimate_date", { mode: "string" }).notNull(),
    status: mysqlEnum("status", ESTIMATE_STATUSES).notNull().default("draft"),
    // Sales tax on materials only. Basis points: 725 = 7.25%.
    taxBp: int("tax_bp").notNull().default(0),
    // Dollars per hour for items whose labor is in hours.
    laborRateCents: int("labor_rate_cents"),
    notes: varchar("notes", { length: 2000 }),
    createdBy: int("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  (t) => [uniqueIndex("estimates_company_number_uq").on(t.companyId, t.number), index("estimates_customer_idx").on(t.customerId)],
);

// A saved group of items with quantities (e.g. "Interior wall, per ft"), added to an
// estimate in one step. Priced live from the items, plus optional extra labor.
export const assemblies = mysqlTable(
  "assemblies",
  {
    id: int("id").autoincrement().primaryKey(),
    companyId: int("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 200 }).notNull(),
    unit: varchar("unit", { length: 30 }).notNull().default("ea"),
    // Extra labor per assembly unit, on top of the items' own labor: dollars or hours.
    laborCents: int("labor_cents").notNull().default(0),
    laborHoursX10000: int("labor_hours_x10000"),
    notes: varchar("notes", { length: 1000 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  (t) => [index("assemblies_company_idx").on(t.companyId, t.name)],
);

export const assemblyItems = mysqlTable(
  "assembly_items",
  {
    id: int("id").autoincrement().primaryKey(),
    companyId: int("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    assemblyId: int("assembly_id").notNull().references(() => assemblies.id, { onDelete: "cascade" }),
    itemId: int("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
    position: int("position").notNull(),
    // Quantity of the item per one assembly unit, in thousandths.
    qtyX1000: int("qty_x1000").notNull(),
  },
  (t) => [index("assembly_items_assembly_idx").on(t.assemblyId, t.position)],
);

export const LINE_KINDS = ["item", "custom", "section", "assembly"] as const;
export type LineKind = (typeof LINE_KINDS)[number];

// Estimate lines copy the item's prices when added, so a sent estimate doesn't
// change when store prices move.
export const estimateLines = mysqlTable(
  "estimate_lines",
  {
    id: int("id").autoincrement().primaryKey(),
    companyId: int("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    estimateId: int("estimate_id").notNull().references(() => estimates.id, { onDelete: "cascade" }),
    position: int("position").notNull(),
    kind: mysqlEnum("kind", LINE_KINDS).notNull(),
    itemId: int("item_id").references(() => items.id, { onDelete: "set null" }),
    assemblyId: int("assembly_id").references(() => assemblies.id, { onDelete: "set null" }),
    description: varchar("description", { length: 300 }).notNull(),
    unit: varchar("unit", { length: 30 }),
    // Quantity in thousandths: 1500 = 1.5.
    qtyX1000: int("qty_x1000").notNull().default(0),
    // Per unit: material sell price, our cost (never printed), labor dollars, labor hours.
    materialCents: int("material_cents").notNull().default(0),
    costCents: int("cost_cents"),
    laborCents: int("labor_cents").notNull().default(0),
    laborHoursX10000: int("labor_hours_x10000"),
  },
  (t) => [index("estimate_lines_estimate_idx").on(t.estimateId, t.position)],
);


// ---------------- Invoices ----------------

export const INVOICE_STATUSES = ["draft", "sent", "paid", "void"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const invoices = mysqlTable(
  "invoices",
  {
    id: int("id").autoincrement().primaryKey(),
    companyId: int("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    // Shown to the customer; counts up per company from 1001.
    number: int("number").notNull(),
    customerId: int("customer_id").references(() => customers.id, { onDelete: "set null" }),
    estimateId: int("estimate_id").references(() => estimates.id, { onDelete: "set null" }),
    projectName: varchar("project_name", { length: 200 }),
    projectAddress: varchar("project_address", { length: 300 }),
    // Free text: scope of work, dates, permit numbers, anything the customer should see.
    projectDetails: text("project_details"),
    invoiceDate: date("invoice_date", { mode: "string" }).notNull(),
    dueDate: date("due_date", { mode: "string" }),
    status: mysqlEnum("status", INVOICE_STATUSES).notNull().default("draft"),
    taxBp: int("tax_bp").notNull().default(0),
    laborRateCents: int("labor_rate_cents"),
    // Deposits and payments already received; the invoice shows the balance due.
    amountPaidCents: int("amount_paid_cents").notNull().default(0),
    terms: text("terms"),
    notes: varchar("notes", { length: 2000 }),
    // Secret for the customer's view link (/i/<token>). A new one cancels old links.
    publicToken: varchar("public_token", { length: 64 }).notNull(),
    sentAt: datetime("sent_at"),
    paidAt: datetime("paid_at"),
    createdBy: int("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  (t) => [
    uniqueIndex("invoices_company_number_uq").on(t.companyId, t.number),
    uniqueIndex("invoices_token_uq").on(t.publicToken),
    index("invoices_customer_idx").on(t.customerId),
  ],
);

export const CHANGE_KINDS = ["change_order", "addition"] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

// A change order or addition on an invoice: spelled out in detail, with its own lines.
export const invoiceChanges = mysqlTable(
  "invoice_changes",
  {
    id: int("id").autoincrement().primaryKey(),
    companyId: int("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    invoiceId: int("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
    position: int("position").notNull(),
    kind: mysqlEnum("kind", CHANGE_KINDS).notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    description: text("description"),
    changeDate: date("change_date", { mode: "string" }),
    // Who approved it and how ("Signed by Jane Smith", "Approved by text").
    approvedBy: varchar("approved_by", { length: 200 }),
  },
  (t) => [index("invoice_changes_invoice_idx").on(t.invoiceId, t.position)],
);

// Same shape as estimate lines. change_position says which change order a line
// belongs to (its position on the invoice), or null for the original work.
export const invoiceLines = mysqlTable(
  "invoice_lines",
  {
    id: int("id").autoincrement().primaryKey(),
    companyId: int("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    invoiceId: int("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
    changePosition: int("change_position"),
    position: int("position").notNull(),
    kind: mysqlEnum("kind", LINE_KINDS).notNull(),
    itemId: int("item_id").references(() => items.id, { onDelete: "set null" }),
    assemblyId: int("assembly_id").references(() => assemblies.id, { onDelete: "set null" }),
    description: varchar("description", { length: 300 }).notNull(),
    unit: varchar("unit", { length: 30 }),
    qtyX1000: int("qty_x1000").notNull().default(0),
    materialCents: int("material_cents").notNull().default(0),
    costCents: int("cost_cents"),
    laborCents: int("labor_cents").notNull().default(0),
    laborHoursX10000: int("labor_hours_x10000"),
  },
  (t) => [index("invoice_lines_invoice_idx").on(t.invoiceId, t.changePosition, t.position)],
);
