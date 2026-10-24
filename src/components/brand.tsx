import { House } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

export function Brand() {
  const t = useTranslations("Brand");

  return (
    <Link href="/" className="flex items-center gap-2.5" dir="ltr">
      <span className="flex size-8 items-center justify-center rounded-lg bg-brand-600 text-white">
        <House aria-hidden className="size-4.5" />
      </span>
      <span className="text-base font-semibold tracking-tight text-slate-900">
        {t("name")}{" "}
        <span className="font-medium text-brand-600">{t("product")}</span>
      </span>
    </Link>
  );
}
