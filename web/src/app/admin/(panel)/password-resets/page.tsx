import Link from "next/link";
import { redirect } from "next/navigation";
import { requireStaffPage } from "@/lib/staff";
import { listResets, type ResetStatus } from "@/lib/password-reset";
import { Badge, PageTitle, Panel, Table, Td, dt } from "@/components/admin/Primitives";
import { ActionForm, Submit } from "@/components/admin/ui";
import { customerResetCodeAction } from "../../_actions/operations";

export const metadata = { title: "Password reset requests" };

const STATUS: Record<ResetStatus, { label: string; tone: string }> = {
  WAITING: { label: "Waiting", tone: "gold" },
  USED: { label: "Password changed", tone: "green" },
  EXPIRED: { label: "Expired", tone: "gray" },
  LOCKED: { label: "Too many wrong tries", tone: "red" },
};

/** Codes customers asked for on "Forgot password?" (27 Dec 2026) — for the owner and staff the owner allowed. */
export default async function PasswordResetsPage() {
  const me = await requireStaffPage();
  if (!me.canResetPasswords) redirect("/admin?denied=1");
  const rows = await listResets();
  return (
    <>
      <PageTitle title="Password reset requests" sub="Customers who tapped “Forgot password?” on the website in the last 7 days.">
        <Link href="/admin/password-resets" className="btn btn-ghost !py-2.5 !text-sm text-ink"><span>Refresh</span></Link>
      </PageTitle>
      <p className="mb-4 rounded-xl bg-gold/15 px-4 py-3 text-sm ring-1 ring-gold/40"><b>Check who it is first.</b> Give the code only in person, or when you call the customer on the number shown here. Never read it to someone who calls you from another number.</p>
      <Panel>
        <Table head={["Customer", "Mobile", "Code", "Requested", "Status", ""]} empty="No password reset requests.">
          {rows.map((r) => (
            <tr key={r.id}>
              <Td><Link href={`/admin/customers/${r.customer.id}`} className="font-semibold hover:text-blue">{r.customer.name}</Link></Td>
              <Td><a href={`tel:${r.customer.phone}`} className="text-blue">{r.customer.phone}</a></Td>
              <Td>{r.code ? <span className="font-mono text-xl font-bold tracking-[0.2em] text-gold">{r.code}</span> : <span className="text-muted">—</span>}</Td>
              <Td className="text-xs text-muted">{dt(r.createdAt)}{r.givenBy && <span className="block">New code by {r.givenBy}</span>}</Td>
              <Td>
                <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                {r.status === "WAITING" && <span className="mt-1 block text-xs text-muted">until {r.expiresAt.toLocaleTimeString("en-PK", { timeStyle: "short", timeZone: "Asia/Karachi" })}</span>}
              </Td>
              <Td>
                {(r.status === "EXPIRED" || r.status === "LOCKED") && (
                  <ActionForm action={customerResetCodeAction} confirm={`Have you checked this is really ${r.customer.name} (in person, or on a call to ${r.customer.phone})?`}>
                    <input type="hidden" name="customerId" value={r.customer.id} />
                    <Submit variant="ghost">New code</Submit>
                  </ActionForm>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      </Panel>
      <p className="mt-4 text-xs text-muted">Each code works once and for 15 minutes. Every password changed this way is saved in the audit log.</p>
    </>
  );
}
