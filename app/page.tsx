"use client";

import dynamic from "next/dynamic";

// The studio is a client-only app (IndexedDB, editor); no server render of user data.
const WebStudio = dynamic(() => import("@/studio/web/WebStudio"), { ssr: false });

export default function Page() {
  return <WebStudio />;
}
