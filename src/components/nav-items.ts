import {
  Building2,
  CalendarClock,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  ListTodo,
  Settings,
  SquareKanban,
  TrendingUp,
  Users,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  href: string;
  labelKey: "myWork" | "clients" | "sales" | "settings";
  icon: LucideIcon;
  /** Other routes that belong to this section (highlight it there too). */
  also?: string[];
};

export type SalesSection = {
  href: string;
  labelKey: "salesOverview" | "leads" | "pipeline" | "followUps" | "audits" | "reports";
  icon: LucideIcon;
};

// The sales routes keep their URLs (/leads, /pipeline, /follow-ups, ...); they are grouped under Sales in the UI.
export const salesSections: SalesSection[] = [
  { href: "/sales", labelKey: "salesOverview", icon: LayoutDashboard },
  { href: "/leads", labelKey: "leads", icon: Users },
  { href: "/pipeline", labelKey: "pipeline", icon: SquareKanban },
  { href: "/follow-ups", labelKey: "followUps", icon: CalendarClock },
  { href: "/audits", labelKey: "audits", icon: ClipboardCheck },
  { href: "/reports", labelKey: "reports", icon: FileText },
];

export const navItems: NavItem[] = [
  { href: "/", labelKey: "myWork", icon: ListTodo, also: ["/projects", "/tasks"] },
  { href: "/clients", labelKey: "clients", icon: Building2 },
  { href: "/sales", labelKey: "sales", icon: TrendingUp, also: salesSections.map((s) => s.href) },
  { href: "/settings", labelKey: "settings", icon: Settings },
];

export function isActivePath(pathname: string | null, href: string) {
  if (pathname === null) return false;
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function isActiveItem(pathname: string | null, item: Pick<NavItem, "href" | "also">) {
  return [item.href, ...(item.also ?? [])].some((href) => isActivePath(pathname, href));
}
