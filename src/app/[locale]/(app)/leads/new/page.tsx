import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { PageSkeleton } from "@/components/ui";
import { requireActiveUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getTeam, personLabel } from "@/lib/team";
import { createLead } from "../actions";
import { LeadForm } from "../lead-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Leads");
  return { title: t("newTitle") };
}

export default async function NewLeadPage() {
  const t = await getTranslations("Leads");
  return (
    <>
      <PageHeader title={t("newTitle")} description={t("newDescription")} />
      <Suspense fallback={<PageSkeleton rows={4} />}>
        <NewLeadForm />
      </Suspense>
    </>
  );
}

async function NewLeadForm() {
  const user = await requireActiveUser();
  const supabase = await createClient();
  const team = (await getTeam(supabase)).filter((m) => m.status === "active");
  return (
    <LeadForm
      mode="create"
      action={createLead}
      team={team.map((m) => ({ id: m.id, label: personLabel(m) }))}
      canAssign={user.isLeadManager}
      currentUserId={user.id}
      cancelHref="/leads"
    />
  );
}
