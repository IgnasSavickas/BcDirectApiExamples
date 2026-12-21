import { useState } from "react";
import { api } from "../api.js";
import { DocumentCard, type CardActionContext } from "./DocumentCard.js";
import { LiveEntity } from "./LiveEntity.js";

// --- Page: list <-> card ---------------------------------------------------

export function SalesOrders() {
  const [openId, setOpenId] = useState<string | null>(null);

  if (openId) {
    return (
      <DocumentCard
        entity="salesOrders"
        label="Sales Order"
        id={openId}
        onBack={() => setOpenId(null)}
        actions={(ctx) => <CreatePick {...ctx} id={openId} />}
      />
    );
  }
  return (
    <LiveEntity
      entity="salesOrders"
      title="Sales Orders — live from Business Central"
      subtitle="Direct fields only, 30 per page (native BC paging). Click a row to open the order card."
      onOpen={(row) => setOpenId(String(row.id))}
    />
  );
}

// --- Create Pick (createPick bound action) ---------------------------------

/** Two-step button that runs createPick (warehouse pick for this order) in BC. */
function CreatePick(props: CardActionContext & { id: string }) {
  const { id, dirty, reload, setResult } = props;
  const [confirm, setConfirm] = useState(false);
  const [picking, setPicking] = useState(false);

  async function run() {
    setConfirm(false);
    setPicking(true);
    setResult(null);
    try {
      const { outcome } = await api.runAction("salesOrders", id, "createPick");
      if (outcome.ok) {
        setResult({ ok: true, text: "Pick created." });
        reload(); // the order may have changed (e.g. status)
      } else {
        setResult({ ok: false, text: outcome.error ?? "Create Pick failed." });
      }
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message });
    } finally {
      setPicking(false);
    }
  }

  if (confirm) {
    return (
      <>
        <button className="primary" onClick={run}>
          Confirm create pick
        </button>
        <button onClick={() => setConfirm(false)}>Cancel</button>
      </>
    );
  }
  return (
    <button
      onClick={() => setConfirm(true)}
      disabled={picking || dirty > 0}
      title={
        dirty > 0
          ? "Submit or discard your changes first — Create Pick runs on the saved order"
          : "Create a warehouse pick for this order in Business Central"
      }
    >
      {picking ? "Creating pick…" : "Create Pick"}
    </button>
  );
}
