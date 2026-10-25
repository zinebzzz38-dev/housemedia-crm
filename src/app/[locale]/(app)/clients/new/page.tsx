import type { Metadata } from "next";
import { Lock } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { Card, EmptyPanel, PageSkeleton } from "@/components/ui";
import { requireActiveUser } from "@/lib/auth";
import { createStandaloneClient } from "../actions";
import { ClientForm } from "../client-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Clients");
  return { title: t("newClient") };
}

export default async function NewClientPage() {
  const t = await getTranslations("Clients");
  return (
    <>
      <PageHeader title={t("newClient")} description={t("newDescription")} />
      <Suspense fallback={<PageSkeleton rows={3} />}>
        <NewClient />
      </Suspense>
    </>
  );
}

async function NewClient() {
  const [user, t] = await Promise.all([requireActiveUser(), getTranslations("Clients")]);
  // The database refuses non-admins anyway; this only avoids showing a form that cannot work.
  if (!user.isAdmin) return <EmptyPanel icon={Lock} title={t("adminOnlyTitle")} description={t("adminOnlyDescription")} />;
  return (
    <Card>
      <ClientForm action={createStandaloneClient} submitLabel={t("create")} />
    </Card>
  );
}
