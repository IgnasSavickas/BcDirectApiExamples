import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, type EntityField, type Rec } from "../api.js";
import { coerce, FieldInput, fmt, READONLY } from "./fieldEditing.js";

type Result = { ok: boolean; text: string } | null;

/** What a page-specific header action (e.g. Create Pick) gets to work with. */
export interface CardActionContext {
  record: Rec;
  /** Number of unsaved header changes; actions on the saved record should wait. */
  dirty: number;
  reload: () => void;
  setResult: (r: Result) => void;
}

/**
 * Full-page card for a Marinar document (sales order, transfer order, …):
 * every header field as a type-aware editor with dirty tracking, Submit
 * changes (PATCH only what changed), a two-step Delete, and the document's
 * lines as an inline-editable grid. Page-specific buttons go in `actions`.
 */
export function DocumentCard(props: {
  /** Header entity set, e.g. "salesOrders". */
  entity: string;
  /** Singular label for the title and messages, e.g. "Sales Order". */
  label: string;
  id: string;
  onBack: () => void;
  actions?: (ctx: CardActionContext) => ReactNode;
}) {
  const { entity, label, id, onBack } = props;
  const [record, setRecord] = useState<Rec | null>(null);
  const [fields, setFields] = useState<EntityField[]>([]);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Bumped on every reload so the lines grid refetches too (actions like
  // Release change line fields as well).
  const [linesKey, setLinesKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [r, f] = await Promise.all([api.getRecord(entity, id), api.marinarFields(entity)]);
      setRecord(r.record);
      setFields(f.fields);
      setEdits({});
      setLinesKey((k) => k + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [entity, id]);

  useEffect(() => {
    load();
  }, [load]);

  const orig = (name: string) => fmt(record?.[name]);
  const current = (name: string) => (name in edits ? edits[name] : orig(name));
  const dirty = fields.filter((f) => f.name in edits && edits[f.name] !== orig(f.name));

  function setField(name: string, v: string) {
    setResult(null);
    setEdits((e) => ({ ...e, [name]: v }));
  }

  async function submit() {
    if (dirty.length === 0) return;
    const patch: Record<string, unknown> = {};
    for (const f of dirty) patch[f.name] = coerce(f.type, edits[f.name]);
    setSaving(true);
    setResult(null);
    try {
      const { record } = await api.patchRecord(entity, id, patch);
      setRecord(record);
      setEdits({});
      setResult({ ok: true, text: `Saved ${dirty.length} change(s).` });
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }

  async function doDelete() {
    setDeleting(true);
    setResult(null);
    try {
      await api.deleteRecord(entity, id);
      onBack();
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message });
      setDeleting(false);
      setConfirmDelete(false);
    }
  }

  const title = record ? `${label} ${fmt(record.number)}` : label;

  return (
    <section className="card">
      <div className="card-head">
        <div className="card-head-left">
          <button onClick={onBack}>‹ Back</button>
          <h2>{title}</h2>
          {dirty.length > 0 && <span className="dirty-badge">{dirty.length} unsaved</span>}
        </div>
        <div className="card-head-right">
          <button className="primary" onClick={submit} disabled={saving || dirty.length === 0}>
            {saving ? "Submitting…" : "Submit changes"}
          </button>
          {record && props.actions?.({ record, dirty: dirty.length, reload: load, setResult })}
          {!confirmDelete ? (
            <button className="danger" onClick={() => setConfirmDelete(true)} disabled={deleting}>
              Delete {label.toLowerCase()}
            </button>
          ) : (
            <>
              <button className="danger" onClick={doDelete} disabled={deleting}>
                {deleting ? "Deleting…" : "Confirm delete"}
              </button>
              <button onClick={() => setConfirmDelete(false)} disabled={deleting}>
                Cancel
              </button>
            </>
          )}
        </div>
      </div>

      {error && <div className="msg err">{error}</div>}
      {result && <div className={`msg ${result.ok ? "ok" : "err"}`}>{result.text}</div>}
      {loading && <p className="hint">Loading…</p>}

      {record && (
        <>
          <h4>Header fields</h4>
          <div className="field-grid">
            {fields.map((f) => {
              const ro = READONLY.has(f.name);
              const isDirty = f.name in edits && edits[f.name] !== orig(f.name);
              return (
                <label key={f.name} className={`fg-item${isDirty ? " dirty" : ""}`}>
                  <span>
                    {f.name}
                    <em>{f.type.replace("Microsoft.NAV.", "").replace("Edm.", "")}</em>
                  </span>
                  <FieldInput
                    field={f}
                    value={current(f.name)}
                    disabled={ro}
                    onChange={(v) => setField(f.name, v)}
                  />
                </label>
              );
            })}
          </div>

          <DocumentLines key={linesKey} entity={entity} id={id} label={label} />
        </>
      )}
    </section>
  );
}

// --- Two-step bound-action button (Create Pick, Create Put-Away, …) ---------

/**
 * Header button that runs a BC bound action on the saved document after a
 * confirm click. Disabled while the card has unsaved changes; reloads the
 * card on success.
 */
export function ConfirmActionButton(
  props: CardActionContext & {
    entity: string;
    id: string;
    /** Bound action name, e.g. "createPick". */
    action: string;
    /** Button text, e.g. "Create Pick". */
    label: string;
    /** Text while running, e.g. "Creating pick…". */
    busyLabel: string;
    /** Message on success, e.g. "Pick created." */
    successText: string;
    /** Tooltip when enabled. */
    hint: string;
  },
) {
  const { entity, id, action, label, busyLabel, successText, hint, dirty, reload, setResult } = props;
  const [confirm, setConfirm] = useState(false);
  const [running, setRunning] = useState(false);

  async function run() {
    setConfirm(false);
    setRunning(true);
    setResult(null);
    try {
      const { outcome } = await api.runAction(entity, id, action);
      if (outcome.ok) {
        setResult({ ok: true, text: successText });
        reload(); // the document may have changed
      } else {
        setResult({ ok: false, text: outcome.error ?? `${label} failed.` });
      }
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message });
    } finally {
      setRunning(false);
    }
  }

  if (confirm) {
    return (
      <>
        <button className="primary" onClick={run}>
          Confirm {label.toLowerCase()}
        </button>
        <button onClick={() => setConfirm(false)}>Cancel</button>
      </>
    );
  }
  return (
    <button
      onClick={() => setConfirm(true)}
      disabled={running || dirty > 0}
      title={
        dirty > 0 ? `Submit or discard your changes first — ${label} runs on the saved document` : hint
      }
    >
      {running ? busyLabel : label}
    </button>
  );
}

// --- Lines grid (inline editable) -----------------------------------------

function DocumentLines(props: { entity: string; id: string; label: string }) {
  const { entity, id, label } = props;
  const [lines, setLines] = useState<Rec[]>([]);
  const [linesEntity, setLinesEntity] = useState<string | null>(null);
  const [fields, setFields] = useState<EntityField[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<Result>(null);
  // edits keyed by line id -> field -> new string value
  const [edits, setEdits] = useState<Record<string, Record<string, string>>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const l = await api.getDocumentLines(entity, id);
      const f = await api.marinarFields(l.linesEntity);
      setLines(l.lines);
      setLinesEntity(l.linesEntity);
      setFields(f.fields);
      setEdits({});
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [entity, id]);

  useEffect(() => {
    load();
  }, [load]);

  const orig = (line: Rec, name: string) => fmt(line[name]);
  const current = (line: Rec, name: string) => {
    const lid = String(line.id);
    return edits[lid] && name in edits[lid] ? edits[lid][name] : orig(line, name);
  };
  function setCell(lineId: string, name: string, v: string) {
    setResult(null);
    setEdits((e) => ({ ...e, [lineId]: { ...(e[lineId] ?? {}), [name]: v } }));
  }

  // which lines have at least one field that differs from the original
  const dirtyLineIds = lines
    .filter((line) => {
      const lid = String(line.id);
      const e = edits[lid];
      return e && Object.keys(e).some((name) => e[name] !== orig(line, name));
    })
    .map((l) => String(l.id));

  async function submit() {
    if (dirtyLineIds.length === 0 || !linesEntity) return;
    setSaving(true);
    setResult(null);
    let ok = 0;
    const failures: string[] = [];
    for (const line of lines) {
      const lid = String(line.id);
      if (!dirtyLineIds.includes(lid)) continue;
      const e = edits[lid];
      const patch: Record<string, unknown> = {};
      for (const name of Object.keys(e)) {
        if (e[name] !== orig(line, name)) {
          const field = fields.find((f) => f.name === name);
          patch[name] = coerce(field?.type ?? "Edm.String", e[name]);
        }
      }
      try {
        await api.patchRecord(linesEntity, lid, patch);
        ok++;
      } catch (err) {
        const name = fmt(line.lineObjectNumber) || fmt(line.itemNumber) || lid.slice(0, 8);
        failures.push(`${name}: ${(err as Error).message}`);
      }
    }
    setSaving(false);
    setResult(
      failures.length === 0
        ? { ok: true, text: `Saved ${ok} line(s).` }
        : { ok: false, text: `${ok} saved, ${failures.length} failed — ${failures[0]}` },
    );
    load();
  }

  return (
    <div className="lines-section">
      <div className="lines-head">
        <h4>{label} lines</h4>
        <button className="primary" onClick={submit} disabled={saving || dirtyLineIds.length === 0}>
          {saving ? "Submitting…" : `Submit line changes${dirtyLineIds.length ? ` (${dirtyLineIds.length})` : ""}`}
        </button>
      </div>

      {error && <div className="msg err">{error}</div>}
      {result && <div className={`msg ${result.ok ? "ok" : "err"}`}>{result.text}</div>}
      {loading && <p className="hint">Loading lines…</p>}

      {!loading && !error && lines.length === 0 && (
        <p className="hint">This {label.toLowerCase()} has no lines.</p>
      )}

      {lines.length > 0 && (
        <div className="table-wrap">
          <table className="dense grid-edit">
            <thead>
              <tr>
                {fields.map((f) => (
                  <th key={f.name}>{f.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => {
                const lid = String(line.id);
                return (
                  <tr key={lid} className={dirtyLineIds.includes(lid) ? "row-dirty" : ""}>
                    {fields.map((f) => {
                      const ro = READONLY.has(f.name);
                      const isDirty =
                        edits[lid] && f.name in edits[lid] && edits[lid][f.name] !== orig(line, f.name);
                      return (
                        <td key={f.name} className={isDirty ? "cell-dirty" : ""}>
                          <FieldInput
                            field={f}
                            value={current(line, f.name)}
                            disabled={ro}
                            onChange={(v) => setCell(lid, f.name, v)}
                          />
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
