/* Gallery — renders every design-system component for visual verification.
   Used by the /showcase route (both themes) and by the smoke tests.
   Dev-only page: labels are intentionally not internationalized. */
"use client";

import { useState } from "react";
import { Drawer, Modal } from "@devdigest/ui";
import { DataGroups } from "./_components/DataGroups";
import { InteractiveGroups } from "./_components/InteractiveGroups";
import { PrimitiveGroups } from "./_components/PrimitiveGroups";
import { SurfaceGroups } from "./_components/SurfaceGroups";
import { s } from "./styles";

export function Gallery() {
  const [drawer, setDrawer] = useState(false);
  const [modal, setModal] = useState(false);

  return (
    <div style={s.gallery}>
      <PrimitiveGroups />
      <SurfaceGroups />
      <InteractiveGroups onOpenDrawer={() => setDrawer(true)} onOpenModal={() => setModal(true)} />
      <DataGroups />

      {drawer && (
        <Drawer title="Example Drawer" subtitle="720px wide" onClose={() => setDrawer(false)}>
          <p style={s.drawerBody}>Drawer body content.</p>
        </Drawer>
      )}
      {modal && (
        <Modal title="Example Modal" subtitle="centered" onClose={() => setModal(false)} width={480}>
          <div style={s.modalBody}>Modal body content.</div>
        </Modal>
      )}
    </div>
  );
}
