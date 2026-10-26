import { connection } from "next/server";
import { ArrowRightLeft } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { DueLabel } from "@/components/due-label";
import { SubmitButton } from "@/components/form-controls";
import { PageHeader } from "@/components/page-header";
import { Alert, inputStyles, Skeleton } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireActiveUser } from "@/lib/auth";
import { LEAD_STAGES, stageDot, type LeadStage } from "@/lib/crm";
import { createClient } from "@/lib/supabase/server";
import { personLabel } from "@/lib/team";
import { changeStage } from "../leads/actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Pipeline");
  return { title: t("title") };
}

const PER_STAGE = 50;

export default async function PipelinePage({ searchParams }: PageProps<"/[locale]/pipeline">) {
  const t = await getTranslations("Pipeline");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Suspense
        fallback={
          <div className="flex gap-3 overflow-hidden">
            {LEAD_STAGES.map((s) => <Skeleton key={s} className="h-80 w-60 shrink-0" />)}
          </div>
        }
      >
        <Board searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Board({ searchParams }: { searchParams: PageProps<"/[locale]/pipeline">["searchParams"] }) {
  // Uses the current time: render at request time.
  await connection();
  const [user, params, supabase, t, stages] = await Promise.all([
    requireActiveUser(),
    searchParams,
    createClient(),
    getTranslations("Pipeline"),
    getTranslations("Pipeline.stages"),
  ]);
  const mine = params.mine === "1";

  // Counts and cards come from the database; RLS limits both to leads the user can see.
  const countsQuery = supabase.rpc("lead_stage_counts");
  const columns = await Promise.all(
    LEAD_STAGES.map(async (stage) => {
      let q = supabase
        .from("leads")
        .select("id, company_name, city, stage, owner_id, next_follow_up_at, owner:profiles!leads_owner_id_fkey(full_name, email)")
        .eq("stage", stage)
        .is("archived_at", null)
        .order("updated_at", { ascending: false })
        .limit(PER_STAGE);
      if (mine) q = q.eq("owner_id", user.id);
      return { stage, result: await q };
    }),
  );
  const { data: counts, error: countsError } = await countsQuery;
  const countFor = (stage: LeadStage) => counts?.find((c) => c.stage === stage)?.total ?? 0;
  const failed = countsError || columns.some((c) => c.result.error);
  const now = new Date();

  return (
    <>
      <div className="mb-4 inline-flex rounded-lg border border-slate-200 bg-surface p-1 text-sm">
        <Link href="/pipeline" aria-current={!mine ? "page" : undefined} className={`rounded-md px-3 py-1.5 font-medium ${!mine ? "bg-brand-600 text-on-brand" : "text-slate-600 hover:bg-slate-100"}`}>
          {t("allLeads")}
        </Link>
        <Link href="/pipeline?mine=1" aria-current={mine ? "page" : undefined} className={`rounded-md px-3 py-1.5 font-medium ${mine ? "bg-brand-600 text-on-brand" : "text-slate-600 hover:bg-slate-100"}`}>
          {t("myLeads")}
        </Link>
      </div>
      {failed && <div className="mb-4"><Alert>{t("loadError")}</Alert></div>}

      <div className="relative -mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
        <ol className="flex min-w-max gap-3">
          {columns.map(({ stage, result }) => {
            const leads = result.data ?? [];
            return (
              <li key={stage} className="flex w-64 shrink-0 flex-col rounded-xl border border-slate-200 bg-slate-100/60">
                <h2 className="flex items-center gap-2 px-3 py-3 text-sm font-semibold text-slate-700">
                  <span aria-hidden className={`size-2 rounded-full ${stageDot[stage]}`} />
                  {stages(stage)}
                  <span className="ms-auto rounded-full bg-surface px-2 py-0.5 text-xs font-medium text-slate-600" aria-label={t("countLabel", { count: mine ? leads.length : Number(countFor(stage)) })}>
                    {mine ? leads.length : Number(countFor(stage))}
                  </span>
                </h2>
                <ul className="flex min-h-40 flex-col gap-2 px-2 pb-2">
                  {leads.length === 0 && (
                    <li className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-slate-300 py-8 text-xs text-slate-600">
                      {t("columnEmpty")}
                    </li>
                  )}
                  {leads.map((lead) => {
                    const closed = lead.stage === "won" || lead.stage === "lost";
                    const canMove = !closed || user.isLeadManager;
                    return (
                      <li key={lead.id} className="rounded-lg border border-slate-200 bg-surface p-3 shadow-xs">
                        <Link href={`/leads/${lead.id}`} className="text-sm font-medium text-slate-900 hover:text-brand-700 hover:underline">
                          {lead.company_name}
                        </Link>
                        <p className="mt-0.5 text-xs text-slate-500">{[lead.city, personLabel(lead.owner)].filter(Boolean).join(" · ")}</p>
                        {lead.next_follow_up_at && (
                          <p className="mt-1 text-xs"><DueLabel iso={lead.next_follow_up_at} now={now} /></p>
                        )}
                        {canMove && (
                          <details className="mt-2">
                            <summary className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900">
                              <ArrowRightLeft aria-hidden className="size-3" />
                              {t("move")}
                            </summary>
                            <ActionForm action={changeStage} className="mt-2 space-y-2">
                              <input type="hidden" name="lead_id" value={lead.id} />
                              <label htmlFor={`move-${lead.id}`} className="sr-only">{t("moveTo", { company: lead.company_name })}</label>
                              <select id={`move-${lead.id}`} name="stage" defaultValue="" required className={`${inputStyles} py-1 text-xs`}>
                                <option value="" disabled>{t("chooseStage")}</option>
                                {LEAD_STAGES.filter((s) => s !== stage).map((s) => <option key={s} value={s}>{stages(s)}</option>)}
                              </select>
                              <label htmlFor={`note-${lead.id}`} className="sr-only">{t("note")}</label>
                              <input id={`note-${lead.id}`} name="note" maxLength={1000} placeholder={t("notePlaceholder")} className={`${inputStyles} py-1 text-xs`} />
                              <SubmitButton className="w-full py-1 text-xs">{t("moveSubmit")}</SubmitButton>
                            </ActionForm>
                          </details>
                        )}
                      </li>
                    );
                  })}
                  {!mine && Number(countFor(stage)) > leads.length && (
                    <li>
                      <Link href={`/leads?stage=${stage}`} className="block rounded-lg px-2 py-1.5 text-center text-xs font-medium text-brand-700 hover:bg-surface">
                        {t("viewAll", { count: Number(countFor(stage)) })}
                      </Link>
                    </li>
                  )}
                </ul>
              </li>
            );
          })}
        </ol>
      </div>
    </>
  );
}
