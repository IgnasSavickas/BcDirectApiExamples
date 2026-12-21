import { Pool, type PoolConfig } from "pg";

/**
 * Aspire injects the Postgres connection string in .NET / ADO.NET format:
 *   Host=localhost;Port=5432;Username=postgres;Password=...;Database=bcdata
 * The `pg` library wants a config object, so we translate the keys.
 */
function parseAspireConnectionString(raw: string): PoolConfig {
  const map = new Map<string, string>();
  for (const part of raw.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim().toLowerCase();
    const value = part.slice(eq + 1).trim();
    if (key) map.set(key, value);
  }
  const get = (...keys: string[]) => {
    for (const k of keys) {
      const v = map.get(k);
      if (v !== undefined) return v;
    }
    return undefined;
  };

  // Allow a plain postgres:// URL too, in case one is provided directly.
  if (raw.startsWith("postgres://") || raw.startsWith("postgresql://")) {
    return { connectionString: raw };
  }

  return {
    host: get("host", "server") ?? "localhost",
    port: Number(get("port") ?? 5432),
    user: get("username", "user id", "userid", "uid"),
    password: get("password", "pwd"),
    database: get("database", "initial catalog"),
  };
}

const connectionString = process.env.ConnectionStrings__bcdata;
if (!connectionString) {
  throw new Error(
    "Missing ConnectionStrings__bcdata. Run the app through the Aspire AppHost (aspire run).",
  );
}

export const pool = new Pool(parseAspireConnectionString(connectionString));

/** Creates the schema if it does not exist. Called once at startup. */
export async function migrate(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS bc_setup (
      id             integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      tenant_id      text NOT NULL DEFAULT '',
      client_id      text NOT NULL DEFAULT '',
      client_secret  text NOT NULL DEFAULT '',
      environment    text NOT NULL DEFAULT 'Production',
      company        text NOT NULL DEFAULT '',
      base_url       text NOT NULL DEFAULT '',
      updated_at     timestamptz NOT NULL DEFAULT now()
    );
    INSERT INTO bc_setup (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

    -- Authentication mode: 'oauth' (Entra client credentials, BC online) or
    -- 'basic' (username + password / web service access key, on-prem or container BC).
    ALTER TABLE bc_setup ADD COLUMN IF NOT EXISTS auth_type text NOT NULL DEFAULT 'oauth';
    ALTER TABLE bc_setup ADD COLUMN IF NOT EXISTS username  text NOT NULL DEFAULT '';
    ALTER TABLE bc_setup ADD COLUMN IF NOT EXISTS password  text NOT NULL DEFAULT '';

    CREATE TABLE IF NOT EXISTS customers (
      id                     text PRIMARY KEY,
      number                 text,
      display_name           text,
      email                  text,
      phone_number           text,
      address_line1          text,
      city                   text,
      country                text,
      postal_code            text,
      currency_code          text,
      blocked                text,
      balance                numeric,
      last_modified          timestamptz,
      raw                    jsonb NOT NULL,
      synced_at              timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS delivery_sheet (
      id          uuid PRIMARY KEY,
      line_no     integer NOT NULL,
      item_no     text NOT NULL,
      quantity    numeric(18, 2) NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
  `);
}

export interface DeliveryLine {
  id: string;
  line_no: number;
  item_no: string;
  quantity: string; // numeric comes back from pg as a string
  created_at: string;
}

export async function listDeliverySheet(): Promise<DeliveryLine[]> {
  const { rows } = await pool.query<DeliveryLine>(
    "SELECT id, line_no, item_no, quantity, created_at FROM delivery_sheet ORDER BY line_no",
  );
  return rows;
}

export async function addDeliveryLine(itemNo: string, quantity: number): Promise<DeliveryLine> {
  // line_no is assigned as the next sequential number on the sheet.
  const { rows } = await pool.query<DeliveryLine>(
    `INSERT INTO delivery_sheet (id, line_no, item_no, quantity)
     VALUES ($1, (SELECT COALESCE(MAX(line_no), 0) + 1 FROM delivery_sheet), $2, $3)
     RETURNING id, line_no, item_no, quantity, created_at`,
    [crypto.randomUUID(), itemNo, quantity],
  );
  return rows[0];
}

export async function deleteDeliveryLine(id: string): Promise<void> {
  await pool.query("DELETE FROM delivery_sheet WHERE id = $1", [id]);
}

export type AuthType = "oauth" | "basic";

export interface SetupRow {
  auth_type: AuthType;
  tenant_id: string;
  client_id: string;
  client_secret: string;
  username: string;
  password: string;
  environment: string;
  company: string;
  base_url: string;
  updated_at: string;
}

export async function getSetup(): Promise<SetupRow> {
  const { rows } = await pool.query<SetupRow>(
    `SELECT auth_type, tenant_id, client_id, client_secret, username, password,
            environment, company, base_url, updated_at
     FROM bc_setup WHERE id = 1`,
  );
  return rows[0];
}

export interface SetupInput {
  auth_type: AuthType;
  tenant_id: string;
  client_id: string;
  client_secret?: string; // when omitted/blank, keep the stored secret
  username: string;
  password?: string; // when omitted/blank, keep the stored password
  environment: string;
  company: string;
  base_url: string;
}

export async function saveSetup(input: SetupInput): Promise<void> {
  await pool.query(
    `UPDATE bc_setup SET
       auth_type     = $1,
       tenant_id     = $2,
       client_id     = $3,
       client_secret = CASE WHEN $4::text IS NULL OR $4 = '' THEN client_secret ELSE $4 END,
       username      = $5,
       password      = CASE WHEN $6::text IS NULL OR $6 = '' THEN password ELSE $6 END,
       environment   = $7,
       company       = $8,
       base_url      = $9,
       updated_at    = now()
     WHERE id = 1`,
    [
      input.auth_type,
      input.tenant_id,
      input.client_id,
      input.client_secret ?? "",
      input.username,
      input.password ?? "",
      input.environment,
      input.company,
      input.base_url,
    ],
  );
}
