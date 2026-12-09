import React, { useState } from "react";
import UserPage from "./pages/UserPage";
import AdminPage from "./pages/AdminPage";
import KioskStatusBanner from "./components/KioskStatusBanner";

export default function App() {
  const [kioskReady, setKioskReady] = useState(true);
  const isAdmin = window.location.pathname.startsWith("/admin");

  if (isAdmin) {
    return <AdminPage />;
  }

  return (
    <div>
      <div className="mx-auto max-w-4xl px-4 pt-4">
        <KioskStatusBanner onReadyChange={setKioskReady} />
      </div>

      <div
        className={
          !kioskReady ? "pointer-events-none select-none opacity-50" : ""
        }
      >
        <UserPage />
      </div>
    </div>
  );
}
