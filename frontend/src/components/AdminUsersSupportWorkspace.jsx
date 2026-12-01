import AdminSupportTools from "./AdminSupportTools";
import AdminViewAsUser from "./AdminViewAsUser";

export default function AdminUsersSupportWorkspace({ accessToken }) {
  return (
    <div data-testid="users-support-workspace">
      <section className="premium-section">
        <div className="premium-header">
          <p className="eyebrow">Support and Approval</p>
          <h2>Users & Support</h2>
          <p>Find users, review approvals, subscription history and audit events, and manage support requests.</p>
        </div>
        <AdminSupportTools accessToken={accessToken} />
      </section>
      <section className="premium-section" style={{ marginTop: 0 }}>
        <div className="premium-header">
          <h3>👁 View as User</h3>
          <p>Read-only simulation of any user context. No JWT exchange. All admin actions remain restricted.</p>
        </div>
        <AdminViewAsUser accessToken={accessToken} />
      </section>
    </div>
  );
}
