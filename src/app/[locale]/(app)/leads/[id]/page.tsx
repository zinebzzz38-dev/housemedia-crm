import { connection } from "next/server";
import { Archive, ArchiveRestore, ArrowLeft, BadgeCheck, Building2, CalendarPlus, ExternalLink, History, Pencil, StickyNote, UserPlus, X } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { ConfirmSubmit, SubmitButton } from "@/components/form-controls";
import { FollowUpItem, type FollowUpRow } from "@/components/follow-up-item";
import { Alert, Badge, buttonStyles, Card, Field, inputStyles, PageSkeleton } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { type CurrentUser, requireActiveUser } from "@/lib/auth";
import { countryName, FOLLOW_UP_PRIORITIES, FOLLOW_UP_TYPES, LEAD_STAGES, stageDot, stageTone, type LeadStage } from "@/lib/crm";
import { UUID_PATTERN } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";
import { getTeam, personLabel } from "@/lib/team";
import {
  addCollaborator, addNote, changeStage, confirmContract, createFollowUp, removeCollaborator, setArchived,
} from "../actions";
import { convertLead } from "../../clients/actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Leads");
  return { title: t("detailTitle") };
}

export default function LeadPage({ params, searchParams }: PageProps<"/[locale]/leads/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <LeadDetail params={params} searchParams={searchParams} />
    </Suspense>
  );
}

type Person = { full_name: string; email: string | null } | null;

async function LeadDetail({ params, searchParams }: Pick<PageProps<"/[locale]/leads/[id]">, "params" | "searchParams">) {
  // Uses the current time: render at request time.
  await connection();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!UUID_PATTERN.test(id)) notFound();
  const user = await requireActiveUser();
  const supabase = await createClient();

  const { data: lead } = await supabase
    .from("leads")
    .select(`*,
      owner:profiles!leads_owner_id_fkey(full_name, email),
      sourcer:profiles!leads_sourced_by_fkey(full_name, email),
      creator:profiles!leads_created_by_fkey(full_name, email),
      confirmer:profiles!leads_contract_confirmed_by_fkey(full_name, email),
      archiver:profiles!leads_archived_by_fkey(full_name, email)`)
    .eq("id", id)
    .maybeSingle();
  // RLS: a lead the user may not see is indistinguishable from one that does not exist.
  if (!lead) notFound();

  const [collaborators, followUps, activities, history, team, t, stages, sources, services, format, locale] = await Promise.all([
    supabase.from("lead_collaborators").select("user_id, added_at, person:profiles!lead_collaborators_user_id_fkey(full_name, email)").eq("lead_id", id).order("added_at"),
    supabase.from("follow_ups").select("*, assignee:profiles!follow_ups_assigned_to_fkey(full_name, email)").eq("lead_id", id).order("due_at"),
    supabase.from("lead_activities").select("id, kind, body, details, created_at, actor:profiles!lead_activities_actor_id_fkey(full_name, email)").eq("lead_id", id).order("created_at", { ascending: false }).limit(50),
    supabase.from("lead_stage_history").select("id, from_stage, to_stage, note, changed_at, changer:profiles!lead_stage_history_changed_by_fkey(full_name, email)").eq("lead_id", id).order("changed_at", { ascending: false }),
    getTeam(supabase),
    getTranslations("Leads"),
    getTranslations("Pipeline.stages"),
    getTranslations("Leads.sources"),
    getTranslations("Leads.services"),
    getFormatter(),
    getLocale(),
  ]);

  const isOwner = lead.owner_id === user.id;
  const collaboratorIds = new Set((collaborators.data ?? []).map((c) => c.user_id));
  const canArchive = user.isLeadManager || isOwner;
  const canManageCollaborators = user.isLeadManager || isOwner;
  const stageLocked = Boolean(lead.contract_confirmed_at);
  const closed = lead.stage === "won" || lead.stage === "lost";
  const canChangeStage = !stageLocked && (!closed || user.isLeadManager);
  const canConfirm = user.isAdmin && lead.stage === "won" && !lead.contract_confirmed_at;
  // A won lead with a confirmed contract can become a client (admins; the database enforces the same rules).
  const convertible = user.isAdmin && lead.stage === "won" && Boolean(lead.contract_confirmed_at);
  const { data: existingClient } = convertible
    ? await supabase.from("clients").select("id").eq("source_lead_id", lead.id).maybeSingle()
    : { data: null };
  const clients = await getTranslations("Clients");
  const activeTeam = team.filter((m) => m.status === "active").map((m) => ({ id: m.id, label: personLabel(m) }));
  const names = new Map(team.map((m) => [m.id, personLabel(m)]));
  const now = new Date();
  const notice = typeof query.notice === "string" ? query.notice : null;

  const links = [
    ["website", lead.website], ["Instagram", lead.instagram_url], ["TikTok", lead.tiktok_url],
    ["Snapchat", lead.snapchat_url], ["X", lead.x_url], ["LinkedIn", lead.linkedin_url],
  ].filter((l): l is [string, string] => Boolean(l[1]));

  return (
    <>
      <Link href="/leads" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
        {t("backToLeads")}
      </Link>

      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{lead.company_name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge tone={stageTone[lead.stage]}>{stages(lead.stage)}</Badge>
            {lead.archived_at && <Badge>{t("archived")}</Badge>}
            {lead.contract_confirmed_at && (
              <Badge tone="emerald"><BadgeCheck aria-hidden className="size-3.5" />{t("contractConfirmed")}</Badge>
            )}
            <span className="text-sm text-slate-500">
              {[lead.city, countryName(lead.country_code, locale)].filter(Boolean).join(" · ")}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/leads/${lead.id}/edit`} className={buttonStyles.secondary}>
            <Pencil aria-hidden className="size-4" />
            {t("edit")}
          </Link>
          {canArchive && (
            <ActionForm action={setArchived} messageClassName="mt-2 max-w-xs">
              <input type="hidden" name="lead_id" value={lead.id} />
              <input type="hidden" name="archive" value={lead.archived_at ? "0" : "1"} />
              {lead.archived_at ? (
                <SubmitButton variant="secondary"><ArchiveRestore aria-hidden className="size-4" />{t("restore")}</SubmitButton>
              ) : (
                <ConfirmSubmit
                  label={<><Archive aria-hidden className="size-4" />{t("archive")}</>}
                  title={t("archiveConfirmTitle")}
                  description={t("archiveConfirmDescription")}
                  confirmLabel={t("archive")}
                  variant="secondary"
                />
              )}
            </ActionForm>
          )}
          {canConfirm && (
            <ActionForm action={confirmContract} messageClassName="mt-2 max-w-xs">
              <input type="hidden" name="lead_id" value={lead.id} />
              <ConfirmSubmit
                label={<><BadgeCheck aria-hidden className="size-4" />{t("confirmContract")}</>}
                title={t("confirmContractTitle")}
                description={t("confirmContractDescription")}
                confirmLabel={t("confirmContract")}
                variant="primary"
              />
            </ActionForm>
          )}
          {convertible && existingClient && (
            <Link href={`/clients/${existingClient.id}`} className={buttonStyles.primary}>
              <Building2 aria-hidden className="size-4" />
              {clients("openClient")}
            </Link>
          )}
          {convertible && !existingClient && (
            <ActionForm action={convertLead} messageClassName="mt-2 max-w-xs">
              <input type="hidden" name="lead_id" value={lead.id} />
              <ConfirmSubmit
                label={<><Building2 aria-hidden className="size-4" />{clients("createFromLead")}</>}
                title={clients("convertTitle")}
                description={clients("convertDescription")}
                confirmLabel={clients("createFromLead")}
                variant="primary"
              />
            </ActionForm>
          )}
        </div>
      </div>

      {notice === "saved" && <div className="mb-4"><Alert tone="success">{t("saved")}</Alert></div>}
      {notice === "followUpFailed" && <div className="mb-4"><Alert>{t("followUpFailed")}</Alert></div>}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={t("details")}>
            <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
              <Detail label={t("form.contactName")} value={lead.contact_name} />
              <Detail label={t("form.email")} value={lead.email && <a href={`mailto:${lead.email}`} className="text-brand-700 hover:underline" dir="ltr">{lead.email}</a>} />
              <Detail label={t("form.phone")} value={lead.phone && <a href={`tel:${lead.phone.replace(/\s/g, "")}`} className="text-brand-700 hover:underline" dir="ltr">{lead.phone}</a>} />
              <Detail label={t("form.source")} value={lead.source && sources(lead.source)} />
              <Detail
                label={t("form.services")}
                value={lead.services.length > 0 && (
                  <span className="flex flex-wrap gap-1">{lead.services.map((s) => <Badge key={s} tone="brand">{services(s)}</Badge>)}</span>
                )}
              />
              <Detail
                label={t("links")}
                value={links.length > 0 && (
                  <span className="flex flex-wrap gap-x-3 gap-y-1">
                    {links.map(([label, href]) => (
                      <a key={label} href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand-700 hover:underline">
                        {label === "website" ? t("form.website") : label}
                        <ExternalLink aria-hidden className="size-3" />
                      </a>
                    ))}
                  </span>
                )}
              />
              {lead.lost_reason && <Detail label={t("lostReason")} value={lead.lost_reason} wide />}
              {lead.notes && <Detail label={t("form.notes")} value={<span className="whitespace-pre-line">{lead.notes}</span>} wide />}
            </dl>
            <dl className="mt-5 grid gap-x-6 gap-y-3 border-t border-slate-100 pt-4 text-xs sm:grid-cols-3">
              <Detail label={t("form.owner")} value={personLabel(lead.owner as Person)} small />
              <Detail label={t("form.sourcedBy")} value={personLabel(lead.sourcer as Person)} small />
              <Detail label={t("createdBy")} value={`${personLabel(lead.creator as Person)} · ${format.dateTime(new Date(lead.created_at), { dateStyle: "medium" })}`} small />
              {lead.contract_confirmed_at && (
                <Detail label={t("contractConfirmed")} value={`${personLabel(lead.confirmer as Person)} · ${format.dateTime(new Date(lead.contract_confirmed_at), { dateStyle: "medium" })}`} small />
              )}
              {lead.archived_at && (
                <Detail label={t("archived")} value={`${personLabel(lead.archiver as Person)} · ${format.dateTime(new Date(lead.archived_at), { dateStyle: "medium" })}`} small />
              )}
            </dl>
          </Card>

          <Card title={t("followUps")}>
            {(followUps.data ?? []).length === 0 ? (
              <p className="text-sm text-slate-500">{t("noFollowUps")}</p>
            ) : (
              <ul className="-my-3 divide-y divide-slate-100">
                {(followUps.data as FollowUpRow[]).map((f) => (
                  <FollowUpItem
                    key={f.id}
                    item={f}
                    now={now}
                    canChangeStatus={f.assigned_to === user.id || canManageFollowUp(user, isOwner, f.created_by)}
                    canManage={canManageFollowUp(user, isOwner, f.created_by)}
                    team={activeTeam}
                  />
                ))}
              </ul>
            )}
            <details className="mt-4 border-t border-slate-100 pt-4">
              <summary className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-brand-700">
                <CalendarPlus aria-hidden className="size-4" />
                {t("addFollowUp")}
              </summary>
              <NewFollowUpForm leadId={lead.id} team={activeTeam} currentUserId={user.id} />
            </details>
          </Card>

          <Card title={t("activity")}>
            <ActionForm action={addNote} resetOnSuccess className="mb-5">
              <input type="hidden" name="lead_id" value={lead.id} />
              <label htmlFor="note-body" className="sr-only">{t("addNote")}</label>
              <textarea id="note-body" name="body" rows={2} maxLength={5000} placeholder={t("notePlaceholder")} className={inputStyles} />
              <div className="mt-2 flex justify-end">
                <SubmitButton variant="secondary"><StickyNote aria-hidden className="size-4" />{t("addNote")}</SubmitButton>
              </div>
            </ActionForm>
            <Suspense>
              <Timeline activities={activities.data ?? []} names={names} />
            </Suspense>
          </Card>
        </div>

        <div className="space-y-6">
          <Card title={t("stage")}>
            <div className="mb-4 flex items-center gap-2 text-sm">
              <span aria-hidden className={`size-2.5 rounded-full ${stageDot[lead.stage]}`} />
              <span className="font-medium text-slate-900">{stages(lead.stage)}</span>
            </div>
            {canChangeStage ? (
              <ActionForm action={changeStage} resetOnSuccess className="space-y-3">
                <input type="hidden" name="lead_id" value={lead.id} />
                <Field label={t("moveTo")} htmlFor="stage">
                  <select id="stage" name="stage" defaultValue="" required className={inputStyles}>
                    <option value="" disabled>{t("chooseStage")}</option>
                    {LEAD_STAGES.filter((s) => s !== lead.stage).map((s) => <option key={s} value={s}>{stages(s)}</option>)}
                  </select>
                </Field>
                <Field label={t("stageNote")} htmlFor="stage-note" hint={t("stageNoteHint")}>
                  <textarea id="stage-note" name="note" rows={2} maxLength={1000} className={inputStyles} />
                </Field>
                <SubmitButton className="w-full">{t("changeStage")}</SubmitButton>
              </ActionForm>
            ) : (
              <p className="text-sm text-slate-500">{stageLocked ? t("stageLocked") : t("reopenManagersOnly")}</p>
            )}
          </Card>

          <Card title={t("collaborators")}>
            <ul className="space-y-2 text-sm">
              <li className="flex items-center justify-between">
                <span className="text-slate-900">{personLabel(lead.owner as Person)}</span>
                <Badge tone="brand">{t("form.owner")}</Badge>
              </li>
              {(collaborators.data ?? []).map((c) => (
                <li key={c.user_id} className="flex items-center justify-between gap-2">
                  <span className="text-slate-700">{personLabel(c.person as Person)}</span>
                  {canManageCollaborators && (
                    <ActionForm action={removeCollaborator}>
                      <input type="hidden" name="lead_id" value={lead.id} />
                      <input type="hidden" name="user_id" value={c.user_id} />
                      <button type="submit" className={buttonStyles.ghost} aria-label={t("removeCollaborator", { name: personLabel(c.person as Person) })}>
                        <X aria-hidden className="size-4" />
                      </button>
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
            {canManageCollaborators && (
              <ActionForm action={addCollaborator} className="mt-4 flex gap-2 border-t border-slate-100 pt-4">
                <input type="hidden" name="lead_id" value={lead.id} />
                <label htmlFor="collaborator" className="sr-only">{t("addCollaborator")}</label>
                <select id="collaborator" name="user_id" defaultValue="" required className={`${inputStyles} min-w-0 py-1.5`}>
                  <option value="" disabled>{t("chooseTeammate")}</option>
                  {activeTeam.filter((p) => p.id !== lead.owner_id && !collaboratorIds.has(p.id)).map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
                <SubmitButton variant="secondary" className="shrink-0 py-1.5" aria-label={t("addCollaborator")}>
                  <UserPlus aria-hidden className="size-4" />
                </SubmitButton>
              </ActionForm>
            )}
            <p className="mt-3 text-xs text-slate-500">{t("collaboratorsHint")}</p>
          </Card>

          <Card title={<span className="inline-flex items-center gap-1.5"><History aria-hidden className="size-4 text-slate-400" />{t("stageHistory")}</span>}>
            <ol className="space-y-3 text-sm">
              {(history.data ?? []).map((h) => (
                <li key={h.id}>
                  <p className="text-slate-900">
                    {h.from_stage ? `${stages(h.from_stage)} → ${stages(h.to_stage)}` : t("historyCreated", { stage: stages(h.to_stage) })}
                  </p>
                  <p className="text-xs text-slate-500">
                    {personLabel(h.changer as Person)} · {format.dateTime(new Date(h.changed_at), { dateStyle: "medium", timeStyle: "short" })}
                  </p>
                  {h.note && <p className="mt-0.5 text-xs text-slate-600">“{h.note}”</p>}
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </>
  );
}

function canManageFollowUp(user: CurrentUser, isOwner: boolean, createdBy: string) {
  return user.isLeadManager || user.isProjectManager || isOwner || createdBy === user.id;
}

function Detail({ label, value, wide, small }: { label: string; value: React.ReactNode; wide?: boolean; small?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <dt className={`font-medium text-slate-500 ${small ? "text-xs" : "text-xs"}`}>{label}</dt>
      <dd className={`mt-0.5 ${small ? "text-slate-700" : "text-slate-900"}`}>{value || <span className="text-slate-500">—</span>}</dd>
    </div>
  );
}

async function NewFollowUpForm({ leadId, team, currentUserId }: { leadId: string; team: { id: string; label: string }[]; currentUserId: string }) {
  const [t, types, priorities, common] = await Promise.all([
    getTranslations("FollowUps"),
    getTranslations("FollowUps.types"),
    getTranslations("FollowUps.priorities"),
    getTranslations("Common"),
  ]);
  return (
    <ActionForm action={createFollowUp} resetOnSuccess className="mt-3 grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="lead_id" value={leadId} />
      <Field label={t("fields.title")} htmlFor="fu-title" required>
        <input id="fu-title" name="title" maxLength={200} required className={inputStyles} />
      </Field>
      <Field label={t("fields.dueAt")} htmlFor="fu-due" required>
        <input id="fu-due" name="due_at" type="datetime-local" required className={inputStyles} />
      </Field>
      <Field label={t("fields.type")} htmlFor="fu-type">
        <select id="fu-type" name="type" defaultValue="call" className={inputStyles}>
          {FOLLOW_UP_TYPES.map((ty) => <option key={ty} value={ty}>{types(ty)}</option>)}
        </select>
      </Field>
      <Field label={t("fields.priority")} htmlFor="fu-priority">
        <select id="fu-priority" name="priority" defaultValue="normal" className={inputStyles}>
          {FOLLOW_UP_PRIORITIES.map((p) => <option key={p} value={p}>{priorities(p)}</option>)}
        </select>
      </Field>
      <Field label={t("fields.assignee")} htmlFor="fu-assignee" hint={t("assigneeHint")} className="sm:col-span-2">
        <select id="fu-assignee" name="assigned_to" defaultValue={currentUserId} className={inputStyles}>
          {team.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </Field>
      <Field label={t("fields.description")} htmlFor="fu-desc" className="sm:col-span-2">
        <textarea id="fu-desc" name="description" rows={2} maxLength={5000} className={inputStyles} />
      </Field>
      <div className="sm:col-span-2">
        <SubmitButton>{common("create")}</SubmitButton>
      </div>
    </ActionForm>
  );
}

type ActivityRow = {
  id: number;
  kind: string;
  body: string | null;
  details: unknown;
  created_at: string;
  actor: unknown;
};

async function Timeline({ activities, names }: { activities: ActivityRow[]; names: Map<string, string> }) {
  const [t, stages, format] = await Promise.all([getTranslations("Leads.timeline"), getTranslations("Pipeline.stages"), getFormatter()]);
  if (activities.length === 0) return <p className="text-sm text-slate-500">{t("empty")}</p>;

  const describe = (a: ActivityRow) => {
    const d = (a.details ?? {}) as Record<string, string>;
    switch (a.kind) {
      case "stage_changed":
        return t("stageChanged", { from: stages(d.from as LeadStage), to: stages(d.to as LeadStage) });
      case "owner_changed":
        return t("ownerChanged", { to: names.get(d.to) ?? "—" });
      case "follow_up_completed":
        return t("followUpCompleted");
      case "created":
      case "note":
      case "archived":
      case "restored":
      case "contract_confirmed":
      case "converted_to_client":
        return t(a.kind);
      default:
        return a.kind;
    }
  };

  return (
    <ol className="relative space-y-4 border-s border-slate-200 ps-4">
      {activities.map((a) => (
        <li key={a.id} className="relative">
          <span aria-hidden className="absolute -start-[1.3rem] top-1.5 size-2 rounded-full bg-slate-300" />
          <p className="text-sm text-slate-900">
            <span className="font-medium">{personLabel(a.actor as Person)}</span> {describe(a)}
          </p>
          {a.body && <p className="mt-0.5 text-sm whitespace-pre-line text-slate-600">{a.body}</p>}
          <p className="mt-0.5 text-xs text-slate-500">{format.dateTime(new Date(a.created_at), { dateStyle: "medium", timeStyle: "short" })}</p>
        </li>
      ))}
    </ol>
  );
}
