import Link from "next/link";
import ConsoleShell from "../../components/console/ConsoleShell.tsx";
import ReportsWorkspace from "../../components/reports/ReportsWorkspace.tsx";

export default function ReportsPage() {
  return <ConsoleShell reportHistoryAction={<Link href="/dashboard" className="workspaceHistoryLink">Overview</Link>}><ReportsWorkspace /></ConsoleShell>;
}
