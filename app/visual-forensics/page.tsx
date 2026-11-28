import { Suspense } from "react";
import Link from "next/link";
import ConsoleShell from "../../components/console/ConsoleShell.tsx";
import VisualForensicsWorkspace from "../../components/features/VisualForensicsWorkspace.tsx";

export default function VisualForensicsPage() {
  return (
    <ConsoleShell reportHistoryAction={<Link href="/reports" className="workspaceHistoryLink">Reports</Link>}>
      <Suspense fallback={<div role="status">Loading media analysis…</div>}>
        <VisualForensicsWorkspace />
      </Suspense>
    </ConsoleShell>
  );
}
