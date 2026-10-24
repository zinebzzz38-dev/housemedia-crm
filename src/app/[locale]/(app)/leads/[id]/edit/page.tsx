import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { PageSkeleton } from "@/components/ui";
import { requireActiveUser } from "@/lib/auth";
import { UUID_PATTERN } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";
import { getTeam, personLabel } from "@/lib/team";
import { updateLead } from "../../actions";
import { LeadForm } from "../../lead-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Leads");
  return { title: t("editTitle") };
}

export default async function EditLeadPage({ params }: PageProps<"/[locale]/leads/[id]/edit">) {
  const t = await getTranslations("Leads");
  return (
    <>
      <PageHeader title={t("editTitle")} description={t("editDescription")} />
      <Suspense fallback={<PageSkeleton rows={4} />}>
        <EditLeadForm params={params} />
      </Suspense>
    </>
  );
}

async function EditLeadForm({ params }: { params: PageProps<"/[locale]/leads/[id]/edit">["params"] }) {
  const { id } = await params;
  if (!UUID_PATTERN.test(id)) notFound();
  const user = await requireActiveUser();
  const supabase = await createClient();

  const [{ data: lead }, team] = await Promise.all([
    supabase
      .from("leads")
      .select("id, company_name, contact_name, email, phone, country_code, city, website, instagram_url, tiktok_url, snapchat_url, x_url, linkedin_url, source, services, notes, owner_id")
      .eq("id", id)
      .maybeSingle(),
    getTeam(supabase),
  ]);
  // RLS hides leads the user cannot access: "not found" either way.
  if (!lead) notFound();

  return (
    <LeadForm
      mode="edit"
      action={updateLead.bind(null, lead.id)}
      initial={lead}
      team={team.filter((m) => m.status === "active" || m.id === lead.owner_id).map((m) => ({ id: m.id, label: personLabel(m) }))}
      canAssign={user.isLeadManager}
      currentUserId={user.id}
      cancelHref={`/leads/${lead.id}`}
    />
  );
}
