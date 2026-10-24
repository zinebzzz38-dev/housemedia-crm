import { FileText } from "lucide-react";
import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Reports");
  return { title: t("title") };
}

export default function ReportsPage() {
  const t = useTranslations("Reports");
  const common = useTranslations("Common");

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <EmptyState
        icon={FileText}
        title={t("emptyTitle")}
        description={t("emptyDescription")}
        badge={common("comingSoon")}
      />
    </>
  );
}
