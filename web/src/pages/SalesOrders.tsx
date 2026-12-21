import { useState } from "react";
import { ConfirmActionButton, DocumentCard } from "./DocumentCard.js";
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
        actions={(ctx) => (
          <ConfirmActionButton
            {...ctx}
            entity="salesOrders"
            id={openId}
            action="createPick"
            label="Create Pick"
            busyLabel="Creating pick…"
            successText="Pick created."
            hint="Create a warehouse pick for this order in Business Central"
          />
        )}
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
