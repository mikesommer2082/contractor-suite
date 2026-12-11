import mysql from "mysql2/promise";

// Tests run against a real MySQL/MariaDB database named in TEST_DB_* settings.
// It is wiped and rebuilt from the migrations at the start of each run.
export default async function setup() {
  const host = process.env.TEST_DB_HOST || "127.0.0.1";
  const user = process.env.TEST_DB_USER || "suite";
  const password = process.env.TEST_DB_PASSWORD || "suitepass";
  const database = process.env.TEST_DB_NAME || "suite_test";
  const conn = await mysql.createConnection({ host, user, password });
  await conn.query(`DROP DATABASE IF EXISTS \`${database}\``);
  await conn.query(`CREATE DATABASE \`${database}\``);
  await conn.end();
  Object.assign(process.env, { DB_HOST: host, DB_USER: user, DB_PASSWORD: password, DB_NAME: database });
  const { runMigrations } = await import("../src/server/migrate");
  await runMigrations();
  const { getPool } = await import("../src/db");
  await (await getPool()).end();
}
