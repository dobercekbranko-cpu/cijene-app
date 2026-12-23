// Database connection.
//
// Driver: Postgres.js ("postgres" on npm) over a plain PostgreSQL connection.
// * On Cloudflare the connection goes through Hyperdrive (binding HYPERDRIVE), which keeps a
//   pool of open connections to Neon close to the database and can cache repeated reads, so
//   each request does not pay for a new TLS + login handshake to Frankfurt.
// * In tests and on a computer the same code gets a normal connection string: `wrangler dev`
//   fills HYPERDRIVE from CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE, and under
//   Node.js DATABASE_URL is used. So CI tests run against an ordinary PostGIS in Docker.
// Neon's own serverless driver would need a WebSocket proxy to talk to a normal PostgreSQL
// in CI, and would tie the API to Neon; Postgres.js + Hyperdrive works with any PostgreSQL.

import postgres from "postgres";
import { ApiError } from "./validate";

export interface Env {
  HYPERDRIVE?: { connectionString: string };
  DATABASE_URL?: string;
  /** Extra allowed browser origins, comma-separated (e.g. the web app's address). */
  ALLOWED_ORIGINS?: string;
}

export type Sql = ReturnType<typeof postgres>;

export function connect(env: Env): Sql {
  const url = env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL;
  if (!url) throw new ApiError(503, "database_unavailable", "Baza podataka nije podešena.");
  return postgres(url, {
    max: 3, // a request runs at most 2 queries side by side
    fetch_types: false, // no extra round trip; we never read array or custom types
    connect_timeout: 10,
    idle_timeout: 5,
  });
}
