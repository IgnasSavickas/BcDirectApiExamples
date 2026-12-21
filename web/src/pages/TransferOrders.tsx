import { useState } from "react";
import { api } from "../api.js";
import { ConfirmActionButton, DocumentCard, type CardActionContext } from "./DocumentCard.js";
import { LiveEntity } from "./LiveEntity.js";

/** Transfer Orders: the live list, and a click on a row opens the order card. */
export function TransferOrders() {
  const [openId, setOpenId] = useState<string | null>(null);

  if (openId) {
    return (
      <DocumentCard
        entity="transferOrders"
        label="Transfer Order"
        id={openId}
        onBack={() => setOpenId(null)}
        actions={(ctx) => (
          <>
            <ReleaseReopen {...ctx} id={openId} />
            <ConfirmActionButton
              {...ctx}
              entity="transferOrders"
              id={openId}
              action="createPick"
              label="Create Pick"
              busyLabel="Creating pick…"
              successText="Pick created."
              hint="Create a warehouse pick for this transfer order in Business Central"
            />
            <ConfirmActionButton
              {...ctx}
              entity="transferOrders"
              id={openId}
              action="createPutAway"
              label="Create Put-Away"
              busyLabel="Creating put-away…"
              successText="Put-away created."
              hint="Create a warehouse put-away for this transfer order in Business Central"
            />
          </>
        )}
      />
    );
  }
  return (
    <LiveEntity
      entity="transferOrders"
      title="Transfer Orders — live from Business Central"
      subtitle="Direct fields only, 30 per page (native BC paging). Click a row to open the order card."
      onOpen={(row) => setOpenId(String(row.id))}
    />
  );
}

// --- Release / Reopen (release / reopen bound actions) ----------------------

/**
 * One button that follows the order's status: Release when it is open,
 * Reopen when it is released. Runs the bound action, then reloads the card.
 */
function ReleaseReopen(props: CardActionContext & { id: string }) {
  const { id, record, dirty, reload, setResult } = props;
  const [running, setRunning] = useState(false);

  const released = String(record.status ?? "").toLowerCase() === "released";
  const action = released ? "reopen" : "release";
  const label = released ? "Reopen" : "Release";

  async function run() {
    setRunning(true);
    setResult(null);
    try {
      const { outcome } = await api.runAction("transferOrders", id, action);
      if (outcome.ok) {
        setResult({ ok: true, text: released ? "Order reopened." : "Order released." });
        reload(); // status (header and lines) has changed
      } else {
        setResult({ ok: false, text: outcome.error ?? `${label} failed.` });
      }
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message });
    } finally {
      setRunning(false);
    }
  }

  return (
    <button
      onClick={run}
      disabled={running || dirty > 0}
      title={
        dirty > 0
          ? `Submit or discard your changes first — ${label} runs on the saved order`
          : `${label} this transfer order in Business Central`
      }
    >
      {running ? `${label === "Release" ? "Releasing" : "Reopening"}…` : label}
    </button>
  );
}
