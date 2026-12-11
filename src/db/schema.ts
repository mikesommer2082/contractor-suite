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
