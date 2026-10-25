import { connection } from "next/server";
import { ArrowLeft, Lock, MailPlus } from "lucide-react";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { ConfirmSubmit, SubmitButton } from "@/components/form-controls";
import { PageHeader } from "@/components/page-header";
import { Badge, type BadgeTone, Card, EmptyPanel, Field, inputStyles, PageSkeleton } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireActiveUser } from "@/lib/auth";
import { APP_ROLES, type AppRole } from "@/lib/crm";
import { createClient } from "@/lib/supabase/server";
import { personLabel } from "@/lib/team";
import { inviteMember, revokeInvitation, setAccountStatus, setRole } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Team");
  return { title: t("title") };
}

export default async function TeamPage() {
  const t = await getTranslations("Team");
  return (
    <>
      <Link href="/settings" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
        {t("backToSettings")}
      </Link>
      <PageHeader title={t("title")} description={t("description")} />
      <Suspense fallback={<PageSkeleton />}>
        <TeamAdmin />
      </Suspense>
    </>
  );
}

const statusTone: Record<string, BadgeTone> = { pending: "amber", active: "emerald", deactivated: "slate" };
const ASSIGNABLE: AppRole[] = ["admin", "strategist", "project_manager"];

async function TeamAdmin() {
  // Uses the current time: render at request time.
  await connection();
  const [user, supabase, t, roles, format] = await Promise.all([
    requireActiveUser(),
    createClient(),
    getTranslations("Team"),
    getTranslations("Roles"),
    getFormatter(),
  ]);

  if (!user.isAdmin) {
    return <EmptyPanel icon={Lock} title={t("adminOnlyTitle")} description={t("adminOnlyDescription")} />;
  }

  const [{ data: members }, { data: roleRows }, { data: invitations }] = await Promise.all([
    supabase.from("profiles").select("id, email, full_name, status, created_at").order("created_at"),
    supabase.from("user_roles").select("user_id, role"),
    supabase
      .from("account_invitations")
      .select("id, email, invited_role, created_at, expires_at, accepted_at, revoked_at, inviter:profiles!account_invitations_invited_by_fkey(full_name, email)")
      .order("created_at", { ascending: false })
      .limit(50),
  ]);
  const rolesOf = (id: string) => (roleRows ?? []).filter((r) => r.user_id === id).map((r) => r.role);
  const now = new Date();

  const invitationState = (i: NonNullable<typeof invitations>[number]) =>
    i.accepted_at ? "accepted" : i.revoked_at ? "revoked" : new Date(i.expires_at) <= now ? "expired" : "pending";
  const invitationTone: Record<string, BadgeTone> = { pending: "amber", accepted: "emerald", expired: "slate", revoked: "rose" };

  return (
    <div className="space-y-6">
      <Card title={<span className="inline-flex items-center gap-1.5"><MailPlus aria-hidden className="size-4 text-slate-400" />{t("inviteTitle")}</span>}>
        <ActionForm action={inviteMember} resetOnSuccess className="grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
          <Field label={t("email")} htmlFor="invite-email" required>
            <input id="invite-email" name="email" type="email" required maxLength={320} autoComplete="off" dir="ltr" className={inputStyles} />
          </Field>
          <Field label={t("role")} htmlFor="invite-role">
            <select id="invite-role" name="role" defaultValue="member" className={inputStyles}>
              {APP_ROLES.map((r) => <option key={r} value={r}>{roles(r)}</option>)}
            </select>
          </Field>
          <SubmitButton pendingLabel={t("sending")}>{t("sendInvite")}</SubmitButton>
        </ActionForm>
        <p className="mt-3 text-xs text-slate-500">{t("inviteHint")}</p>
      </Card>

      {/* The scroll wrapper is `relative` so the sr-only header label (absolutely positioned) stays inside it on phones. */}
      <Card title={t("invitationsTitle")} bodyClassName="p-0">
        {(invitations ?? []).length === 0 ? (
          <p className="p-5 text-sm text-slate-500">{t("noInvitations")}</p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[40rem] text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">{t("email")}</th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">{t("role")}</th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">{t("status")}</th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">{t("invitedBy")}</th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">{t("expires")}</th>
                  <th scope="col" className="px-4 py-2.5"><span className="sr-only">{t("actions")}</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(invitations ?? []).map((i) => {
                  const state = invitationState(i);
                  return (
                    <tr key={i.id}>
                      <td className="px-4 py-3 text-slate-900" dir="ltr">{i.email}</td>
                      <td className="px-4 py-3 text-slate-700">{roles(i.invited_role)}</td>
                      <td className="px-4 py-3"><Badge tone={invitationTone[state]}>{t(`invitationStates.${state}`)}</Badge></td>
                      <td className="px-4 py-3 text-slate-600">{personLabel(i.inviter)}</td>
                      <td className="px-4 py-3 text-slate-600">{format.dateTime(new Date(i.expires_at), { dateStyle: "medium" })}</td>
                      <td className="px-4 py-3 text-end">
                        {(state === "pending" || state === "expired") && (
                          <ActionForm action={revokeInvitation} messageClassName="mt-2 text-start">
                            <input type="hidden" name="invitation_id" value={i.id} />
                            <ConfirmSubmit label={t("revoke")} title={t("revokeTitle")} description={t("revokeDescription", { email: i.email })} confirmLabel={t("revoke")} className="py-1" />
                          </ActionForm>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title={t("membersTitle")} bodyClassName="p-0">
        <ul className="divide-y divide-slate-100">
          {(members ?? []).map((m) => {
            const memberRoles = rolesOf(m.id);
            const isSelf = m.id === user.id;
            return (
              <li key={m.id} className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">
                    {personLabel(m)} {isSelf && <span className="text-xs font-normal text-slate-500">({t("you")})</span>}
                  </p>
                  <p className="text-xs text-slate-500" dir="ltr">{m.email}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    <Badge tone={statusTone[m.status]}>{t(`statuses.${m.status}`)}</Badge>
                    {memberRoles.map((r) => <Badge key={r} tone={r === "admin" ? "violet" : "brand"}>{roles(r)}</Badge>)}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {ASSIGNABLE.map((role) => {
                    const has = memberRoles.includes(role);
                    return (
                      <ActionForm key={role} action={setRole} messageClassName="mt-1 max-w-56">
                        <input type="hidden" name="user_id" value={m.id} />
                        <input type="hidden" name="role" value={role} />
                        <input type="hidden" name="enabled" value={has ? "0" : "1"} />
                        <SubmitButton variant={has ? "secondary" : "ghost"} className="py-1 text-xs" aria-pressed={has}
                          aria-label={has ? t("removeRole", { role: roles(role) }) : t("grantRole", { role: roles(role) })}>
                          {has ? "✓ " : "+ "}{roles(role)}
                        </SubmitButton>
                      </ActionForm>
                    );
                  })}
                  {m.status !== "active" ? (
                    <ActionForm action={setAccountStatus} messageClassName="mt-1 max-w-56">
                      <input type="hidden" name="user_id" value={m.id} />
                      <input type="hidden" name="status" value="active" />
                      <ConfirmSubmit label={t("activate")} title={t("activateTitle")} description={t("activateDescription", { name: personLabel(m) })} confirmLabel={t("activate")} variant="primary" className="py-1 text-xs" />
                    </ActionForm>
                  ) : (
                    <ActionForm action={setAccountStatus} messageClassName="mt-1 max-w-56">
                      <input type="hidden" name="user_id" value={m.id} />
                      <input type="hidden" name="status" value="deactivated" />
                      <ConfirmSubmit label={t("deactivate")} title={t("deactivateTitle")} description={t("deactivateDescription", { name: personLabel(m) })} confirmLabel={t("deactivate")} className="py-1 text-xs" />
                    </ActionForm>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
      <p className="text-xs text-slate-500">{t("rolesNote")}</p>
    </div>
  );
}
