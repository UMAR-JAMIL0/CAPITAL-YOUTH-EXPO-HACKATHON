import Link from "next/link";
import ConsoleShell from "../../components/console/ConsoleShell.tsx";
import AccountBehaviorWorkspace from "../../components/account-behavior/AccountBehaviorWorkspace.tsx";

export default function AccountsPage() {
  return (
    <ConsoleShell
      reportHistoryAction={<Link href="/reports" className="workspaceHistoryLink">Reports</Link>}
    >
      <AccountBehaviorWorkspace />
    </ConsoleShell>
  );
}
