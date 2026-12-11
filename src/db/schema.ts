import { mysqlTable, int, varchar, timestamp } from "drizzle-orm/mysql-core";

// Phase 0: one table to prove the database and migrations work.
// Phase 1 adds users, sessions and roles; every business table gets company_id.
export const companies = mysqlTable("companies", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 200 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
