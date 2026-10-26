import Image from "next/image";
// Generated from the official logo (public/brand/LOGO.JPG.jpg) by scripts/brand-assets.mjs. Static imports give Next.js
// the real dimensions (no layout shift) and make a missing file a build error instead of a broken image.
import logoDark from "../../public/brand/house-media-logo.png";
import logoLight from "../../public/brand/house-media-logo-light.png";
import markDark from "../../public/brand/house-media-mark.png";
import markLight from "../../public/brand/house-media-mark-light.png";

const VARIANTS = {
  /** The "HM" monogram alone: navigation, next to the product name. */
  mark: { ink: markDark, inverse: markLight },
  /** Monogram and "HOUSE MEDIA" wordmark: sign-in and account screens. */
  full: { ink: logoDark, inverse: logoLight },
} as const;

/**
 * The official House Media logo. Both inks are rendered and CSS shows the one for the active theme (dark ink on the
 * light theme, light ink on the dark theme), so server and client markup are identical.
 * Size it with a height class (e.g. "h-8"); the width follows the logo's own proportions.
 * Pass `decorative` when the brand name is written right next to it, so screen readers do not hear it twice.
 */
export function HouseMediaLogo({
  variant = "mark",
  className = "h-8",
  decorative = false,
}: {
  variant?: keyof typeof VARIANTS;
  className?: string;
  decorative?: boolean;
}) {
  const { ink, inverse } = VARIANTS[variant];
  const alt = decorative ? "" : "House Media";
  return (
    <>
      <Image src={ink} alt={alt} loading="eager" className={`w-auto dark:hidden ${className}`} />
      <Image src={inverse} alt={alt} loading="eager" className={`hidden w-auto dark:block ${className}`} />
    </>
  );
}
