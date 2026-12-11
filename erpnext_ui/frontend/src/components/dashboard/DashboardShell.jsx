import PageContainer from "../PageContainer";

/**
 * Shared page wrapper for all dashboards / hub landings.
 *
 * Now just the `list` tier of PageContainer plus the hub's vertical rhythm:
 * the width itself lives in one place (components/PageContainer.jsx) so a hub
 * can no longer quietly opt out with a className override — pass a `variant`
 * instead. Vertical padding is owned by <main>, see PageContainer's note.
 */
export default function DashboardShell({ children, className = "" }) {
  return (
    <PageContainer variant="list" className={`space-y-3 md:space-y-4 ${className}`}>
      {children}
    </PageContainer>
  );
}
