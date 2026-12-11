import {
  mysqlTable, int, varchar, timestamp, datetime, boolean, mysqlEnum, uniqueIndex, index, char,
} from "drizzle-orm/mysql-core";

export const ROLES = ["owner", "estimator", "viewer"] as const;
export type Role = (typeof ROLES)[number];

// A contractor's business. Every business row in the app belongs to one company.
export const companies = mysqlTable("companies", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 200 }).notNull(),
  subscriptionStatus: varchar("subscription_status", { length: 30 }).notNull().default("trial"),
  stripeCustomerId: varchar("stripe_customer_id", { length: 100 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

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
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("categories_company_name_uq").on(t.companyId, t.name)],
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
  monthlyLookupLimit: int("monthly_lookup_limit").notNull().default(2000),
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
    // Labor in hours per unit instead of dollars (hundredths: 25 = 0.25 hr). When set,
    // labor_cents is 0 and the estimate's labor rate turns the hours into dollars.
    laborHoursX100: int("labor_hours_x100"),
    costSource: mysqlEnum("cost_source", COST_SOURCES).notNull().default("lowest"),
    manualCostCents: int("manual_cost_cents"),
    notes: varchar("notes", { length: 1000 }),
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
    priceCents: int("price_cents"),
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
