import { ClipboardCheck, Plus } from "lucide-react";
import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { DisabledAction, EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Audits");
  return { title: t("title") };
}

export default function AuditsPage() {
  const t = useTranslations("Audits");
  const common = useTranslations("Common");

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <DisabledAction icon={Plus} label={t("newAudit")} hint={common("comingSoon")} />
        }
      />
      <EmptyState
        icon={ClipboardCheck}
        title={t("emptyTitle")}
        description={t("emptyDescription")}
        badge={common("comingSoon")}
      />
    </>
  );
}
