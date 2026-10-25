import { connection } from "next/server";
import { Archive, ArchiveRestore, ArrowLeft, ExternalLink, Lock } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { ConfirmSubmit, SubmitButton } from "@/components/form-controls";
import { Alert, Badge, Card, Field, inputStyles, PageSkeleton } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireActiveUser } from "@/lib/auth";
import { clientStatusTone, countryName } from "@/lib/crm";
import { UUID_PATTERN } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";
import { personLabel } from "@/lib/team";
import { setClientArchived, updateClient, updateClientPrivate } from "../actions";
import { ClientForm } from "../client-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Clients");
  return { title: t("detailTitle") };
}

export default function ClientPage({ params, searchParams }: PageProps<"/[locale]/clients/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ClientDetail params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function ClientDetail({ params, searchParams }: Pick<PageProps<"/[locale]/clients/[id]">, "params" | "searchParams">) {
  await connection();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!UUID_PATTERN.test(id)) notFound();
  const user = await requireActiveUser();
  const supabase = await createClient();

  const { data: client } = await supabase
    .from("clients")
    .select("id, name, city, country_code, website, status, source_lead_id, created_at, archived_at, creator:profiles!clients_created_by_fkey(full_name, email)")
    .eq("id", id)
    .maybeSingle();
  // RLS: a client the user may not see is indistinguishable from one that does not exist.
  if (!client) notFound();

  // Contact data is read only for managers; members never query client_private (it would return nothing anyway).
  const [{ data: contact }, t, format, locale] = await Promise.all([
    user.isAdmin
      ? supabase.from("client_private").select("contact_name, email, phone, notes").eq("client_id", id).maybeSingle()
      : Promise.resolve({ data: null }),
    getTranslations("Clients"),
    getFormatter(),
    getLocale(),
  ]);
  const notice = typeof query.notice === "string" ? query.notice : null;
  const archived = Boolean(client.archived_at);

  return (
    <>
      <Link href="/clients" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
        {t("backToClients")}
      </Link>

      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{client.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge tone={clientStatusTone[client.status]}>{t(`statuses.${client.status}`)}</Badge>
            {archived && <Badge>{t("archived")}</Badge>}
            <span className="text-sm text-slate-500">{[client.city, countryName(client.country_code, locale)].filter(Boolean).join(" · ")}</span>
            {client.website && (
              <a href={/^https?:\/\//.test(client.website) ? client.website : `https://${client.website}`} target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-sm text-brand-700 hover:underline" dir="ltr">
                {client.website.replace(/^https?:\/\//, "")}
                <ExternalLink aria-hidden className="size-3" />
              </a>
            )}
          </div>
        </div>
        {user.isAdmin && (
          <ActionForm action={setClientArchived} messageClassName="mt-2 max-w-xs">
            <input type="hidden" name="client_id" value={client.id} />
            <input type="hidden" name="archive" value={archived ? "0" : "1"} />
            {archived ? (
              <SubmitButton variant="secondary"><ArchiveRestore aria-hidden className="size-4" />{t("restore")}</SubmitButton>
            ) : (
              <ConfirmSubmit
                label={<><Archive aria-hidden className="size-4" />{t("archive")}</>}
                title={t("archiveTitle")}
                description={t("archiveDescription")}
                confirmLabel={t("archive")}
                variant="secondary"
              />
            )}
          </ActionForm>
        )}
      </div>

      {notice === "created" && <div className="mb-4"><Alert tone="success">{t("created")}</Alert></div>}
      {notice === "exists" && <div className="mb-4"><Alert tone="info">{t("alreadyExists")}</Alert></div>}
      {archived && <div className="mb-4"><Alert tone="info">{t("archivedReadOnly")}</Alert></div>}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={t("details")}>
            {user.isAdmin ? (
              <ClientForm action={updateClient} initial={client} submitLabel={t("save")} showStatus disabled={archived} />
            ) : (
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                <div><dt className="text-xs font-medium text-slate-500">{t("fields.city")}</dt><dd className="mt-0.5 text-slate-900">{client.city ?? "—"}</dd></div>
                <div><dt className="text-xs font-medium text-slate-500">{t("fields.country")}</dt><dd className="mt-0.5 text-slate-900">{countryName(client.country_code, locale) ?? "—"}</dd></div>
              </dl>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          {user.isAdmin && (
            <Card title={<span className="inline-flex items-center gap-1.5"><Lock aria-hidden className="size-4 text-slate-400" />{t("contact")}</span>}>
              <p className="mb-3 text-xs text-slate-500">{t("contactHint")}</p>
              <ActionForm action={updateClientPrivate} className="space-y-3">
                <input type="hidden" name="client_id" value={client.id} />
                <fieldset disabled={archived} className="space-y-3">
                  <Field label={t("fields.contactName")} htmlFor="contact_name">
                    <input id="contact_name" name="contact_name" defaultValue={contact?.contact_name ?? ""} maxLength={200} className={inputStyles} />
                  </Field>
                  <Field label={t("fields.email")} htmlFor="email">
                    <input id="email" name="email" type="email" defaultValue={contact?.email ?? ""} maxLength={320} dir="ltr" className={inputStyles} />
                  </Field>
                  <Field label={t("fields.phone")} htmlFor="phone">
                    <input id="phone" name="phone" type="tel" defaultValue={contact?.phone ?? ""} maxLength={40} dir="ltr" className={inputStyles} />
                  </Field>
                  <Field label={t("fields.notes")} htmlFor="notes">
                    <textarea id="notes" name="notes" rows={3} defaultValue={contact?.notes ?? ""} maxLength={5000} className={inputStyles} />
                  </Field>
                </fieldset>
                {!archived && <SubmitButton variant="secondary" className="w-full">{t("saveContact")}</SubmitButton>}
              </ActionForm>
            </Card>
          )}

          <Card title={t("about")}>
            <dl className="space-y-2 text-xs">
              <div><dt className="font-medium text-slate-500">{t("createdBy")}</dt>
                <dd className="text-slate-700">{personLabel(client.creator as { full_name: string; email: string | null } | null)} · {format.dateTime(new Date(client.created_at), { dateStyle: "medium" })}</dd></div>
              {client.source_lead_id && (
                <div><dt className="font-medium text-slate-500">{t("sourceLead")}</dt>
                  <dd>{user.isLeadManager
                    ? <Link href={`/leads/${client.source_lead_id}`} className="text-brand-700 hover:underline">{t("openLead")}</Link>
                    : <span className="text-slate-700">{t("fromLead")}</span>}</dd></div>
              )}
            </dl>
          </Card>
        </div>
      </div>
    </>
  );
}
