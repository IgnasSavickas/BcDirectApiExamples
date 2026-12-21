import { useEffect, useState } from "react";
import { api, type AuthType, type Setup } from "../api.js";

type Msg = { kind: "ok" | "err"; text: string } | null;

const empty = {
  auth_type: "oauth" as AuthType,
  tenant_id: "",
  client_id: "",
  client_secret: "",
  username: "",
  password: "",
  environment: "Production",
  company: "",
  base_url: "",
};

export function SetupPage() {
  const [form, setForm] = useState(empty);
  const [hasSecret, setHasSecret] = useState(false);
  const [hasPassword, setHasPassword] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);

  useEffect(() => {
    api
      .getSetup()
      .then((s: Setup) => {
        setForm({
          ...empty,
          auth_type: s.auth_type === "basic" ? "basic" : "oauth",
          tenant_id: s.tenant_id,
          client_id: s.client_id,
          username: s.username,
          environment: s.environment,
          company: s.company,
          base_url: s.base_url,
        });
        setHasSecret(s.has_client_secret);
        setHasPassword(s.has_password);
      })
      .catch((e) => setMsg({ kind: "err", text: e.message }));
  }, []);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value });

  async function run(label: string, fn: () => Promise<Msg>) {
    setBusy(label);
    setMsg(null);
    try {
      setMsg(await fn());
    } catch (e) {
      setMsg({ kind: "err", text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  const save = () =>
    run("save", async () => {
      await api.saveSetup(form);
      if (form.client_secret) setHasSecret(true);
      if (form.password) setHasPassword(true);
      setForm({ ...form, client_secret: "", password: "" });
      return { kind: "ok", text: "Setup saved." };
    });

  const test = () =>
    run("test", async () => {
      await save();
      const { companies } = await api.test();
      return {
        kind: "ok",
        text: `Connected. Companies: ${companies.map((c) => c.name).join(", ") || "(none)"}`,
      };
    });

  const pull = () =>
    run("pull", async () => {
      await save();
      const { count } = await api.pullCustomers();
      return { kind: "ok", text: `Pulled ${count} customer(s) into the database.` };
    });

  const basic = form.auth_type === "basic";

  return (
    <section className="card">
      <h2>Business Central connection</h2>

      <div className="auth-switch" role="radiogroup" aria-label="Authentication">
        <span>Authentication</span>
        <label>
          <input
            type="radio"
            name="auth_type"
            checked={!basic}
            onChange={() => setForm({ ...form, auth_type: "oauth" })}
          />
          OAuth (BC online)
        </label>
        <label>
          <input
            type="radio"
            name="auth_type"
            checked={basic}
            onChange={() => setForm({ ...form, auth_type: "basic" })}
          />
          Basic (on-prem / container)
        </label>
      </div>

      <p className="hint">
        {basic
          ? "Username and password (or web service access key) of a BC user on an on-premises server or Docker container. BC online does not accept Basic authentication."
          : "Credentials for an Entra ID app registration with the Business Central API permission (client-credentials flow)."}
      </p>

      {basic ? (
        <div className="grid">
          <Field
            label="Base URL"
            value={form.base_url}
            onChange={set("base_url")}
            placeholder="http://bccontainer:7048/BC"
          />
          <Field
            label="Tenant (optional)"
            value={form.tenant_id}
            onChange={set("tenant_id")}
            placeholder="only for multitenant servers, e.g. default"
          />
          <Field label="Username" value={form.username} onChange={set("username")} placeholder="admin" />
          <Field
            label="Password / web service key"
            value={form.password}
            onChange={set("password")}
            type="password"
            placeholder={hasPassword ? "•••••••• (leave blank to keep)" : "password or web service access key"}
          />
          <Field label="Company (optional)" value={form.company} onChange={set("company")} placeholder="defaults to first company" />
        </div>
      ) : (
        <div className="grid">
          <Field label="Tenant ID" value={form.tenant_id} onChange={set("tenant_id")} placeholder="00000000-0000-0000-0000-000000000000" />
          <Field label="Environment" value={form.environment} onChange={set("environment")} placeholder="Production" />
          <Field label="Client ID" value={form.client_id} onChange={set("client_id")} placeholder="app registration client id" />
          <Field
            label="Client secret"
            value={form.client_secret}
            onChange={set("client_secret")}
            type="password"
            placeholder={hasSecret ? "•••••••• (leave blank to keep)" : "app registration secret"}
          />
          <Field label="Company (optional)" value={form.company} onChange={set("company")} placeholder="defaults to first company" />
          <Field label="Base URL (optional)" value={form.base_url} onChange={set("base_url")} placeholder="https://api.businesscentral.dynamics.com" />
        </div>
      )}

      <div className="actions">
        <button onClick={save} disabled={!!busy}>
          {busy === "save" ? "Saving…" : "Save"}
        </button>
        <button onClick={test} disabled={!!busy}>
          {busy === "test" ? "Testing…" : "Test connection"}
        </button>
        <button className="primary" onClick={pull} disabled={!!busy}>
          {busy === "pull" ? "Pulling…" : "Pull customers"}
        </button>
      </div>

      {msg && <div className={`msg ${msg.kind}`}>{msg.text}</div>}
    </section>
  );
}

function Field(props: {
  label: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  type?: string;
  placeholder?: string;
}) {
  return (
    <label className="field">
      <span>{props.label}</span>
      <input
        type={props.type ?? "text"}
        value={props.value}
        onChange={props.onChange}
        placeholder={props.placeholder}
        autoComplete="off"
      />
    </label>
  );
}
