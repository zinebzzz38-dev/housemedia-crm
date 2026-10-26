import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { HouseMediaLogo } from "./house-media-logo";

// Navigation brand: the official monogram with the product name. The name is visible, so the image is decorative.
export function Brand() {
  const t = useTranslations("Brand");

  return (
    <Link href="/" className="flex items-center gap-2.5 rounded-lg" dir="ltr">
      <HouseMediaLogo variant="mark" decorative className="h-8" />
      <span className="text-base font-semibold tracking-tight text-slate-900">
        {t("name")}{" "}
        <span className="font-medium text-brand-600">{t("product")}</span>
      </span>
    </Link>
  );
}
