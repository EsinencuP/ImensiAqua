import "server-only";
import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const MIGRATIONS = path.join(process.cwd(), "drizzle");

async function connect(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const [{ default: postgres }, { drizzle }] = await Promise.all([
      import("postgres"),
      import("drizzle-orm/postgres-js"),
    ]);
    return drizzle(postgres(url, { max: 5, prepare: false }), { schema }) as unknown as Db;
  }
  if (process.env.NODE_ENV !== "development") throw new Error("DATABASE_URL is not set");

  const [{ PGlite }, { drizzle }, { migrate }, { seedDemo }, fs] = await Promise.all([
    import("@electric-sql/pglite"),
    import("drizzle-orm/pglite"),
    import("drizzle-orm/pglite/migrator"),
    import("./demo"),
    import("node:fs/promises"),
  ]);
  const dir = path.join(process.cwd(), ".data", "pglite");
  await fs.mkdir(path.dirname(dir), { recursive: true });
  const db = drizzle(new PGlite(dir), { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  await seedDemo(db as unknown as Db);
  return db as unknown as Db;
}

// Kept on globalThis so hot reload reuses one connection.
const store = globalThis as typeof globalThis & { __imensiaquaDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  store.__imensiaquaDb ??= connect().catch((error: unknown) => {
    store.__imensiaquaDb = undefined;
    throw error;
  });
  return store.__imensiaquaDb;
}
