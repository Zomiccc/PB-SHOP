import Link from "next/link";
import { redirect } from "next/navigation";
import { requireStaffPage } from "@/lib/staff";
import { listResets, type ResetStatus } from "@/lib/password-reset";
import { Badge, PageTitle, Panel, dt } from "@/components/admin/Primitives";
import { RefreshButton } from "@/components/admin/RefreshButton";
import { ActionForm, Submit } from "@/components/admin/ui";
import { customerResetCodeAction } from "../../_actions/operations";

export const metadata = { title: "Password reset requests" };

const STATUS: Record<ResetStatus, { label: string; tone: string }> = {
  WAITING: { label: "Waiting", tone: "gold" },
  USED: { label: "Password changed", tone: "green" },
  EXPIRED: { label: "Code expired", tone: "gray" },
  LOCKED: { label: "Too many wrong tries", tone: "red" },
  NO_ACCOUNT: { label: "No customer with this number", tone: "gray" },
};

/** Codes customers asked for on "Forgot password?" (27 Dec 2026) — for the owner and staff the owner allowed. */
export default async function PasswordResetsPage() {
  const me = await requireStaffPage();
  if (!me.canResetPasswords) redirect("/admin?denied=1");
  const rows = await listResets();
  return (
    <>
      <PageTitle title="Password reset requests" sub="Customers who tapped “Forgot password?” on the website in the last 7 days.">
        <RefreshButton everySeconds={20} />
      </PageTitle>
      <p className="mb-4 rounded-xl bg-gold/15 px-4 py-3 text-sm ring-1 ring-gold/40"><b>Check who it is first.</b> Give the code only in person, or when you call the customer on the number shown here. Never read it to someone who calls you from another number.</p>
      <Panel>
        {/* Cards, not a table: the code must be visible on a phone without scrolling sideways. */}
        {rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">No password reset requests.</p>
        ) : (
          <ul className="divide-y divide-ink/5">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 py-4 first:pt-0 last:pb-0">
                <div className="min-w-44 flex-1 text-sm">
                  {r.customer.id ? <Link href={`/admin/customers/${r.customer.id}`} className="font-semibold hover:text-blue">{r.customer.name}</Link> : <span className="font-semibold">{r.customer.name}</span>}
                  <a href={`tel:${r.customer.phone}`} className="block text-blue">{r.customer.phone}</a>
                  <span className="block text-xs text-muted">{dt(r.createdAt)}{r.givenBy && ` · new code by ${r.givenBy}`}</span>
                </div>
                {r.code && <span className="font-mono text-2xl font-bold tracking-[0.2em] text-gold">{r.code}</span>}
                <div className="text-sm">
                  <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                  {r.status === "WAITING" && <span className="mt-1 block text-xs text-muted">until {r.expiresAt.toLocaleTimeString("en-PK", { timeStyle: "short", timeZone: "Asia/Karachi" })}</span>}
                  {r.status === "NO_ACCOUNT" && <span className="mt-1 block max-w-60 text-xs text-muted">Check the number with them, or ask them to create an account on the website.</span>}
                </div>
                {r.customer.id && (r.status === "EXPIRED" || r.status === "LOCKED") && (
                  <ActionForm action={customerResetCodeAction} confirm={`Have you checked this is really ${r.customer.name} (in person, or on a call to ${r.customer.phone})?`}>
                    <input type="hidden" name="customerId" value={r.customer.id} />
                    <Submit variant="ghost">New code</Submit>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <p className="mt-4 text-xs text-muted">Each code works once and for 15 minutes. Every password changed this way is saved in the audit log.</p>
    </>
  );
}
