import {
  Building2,
  CalendarClock,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  Settings,
  SquareKanban,
  Users,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  href: string;
  labelKey:
    | "dashboard"
    | "clients"
    | "leads"
    | "pipeline"
    | "followUps"
    | "audits"
    | "reports"
    | "settings";
  icon: LucideIcon;
};

export const navItems: NavItem[] = [
  { href: "/", labelKey: "dashboard", icon: LayoutDashboard },
  { href: "/clients", labelKey: "clients", icon: Building2 },
  { href: "/leads", labelKey: "leads", icon: Users },
  { href: "/pipeline", labelKey: "pipeline", icon: SquareKanban },
  { href: "/follow-ups", labelKey: "followUps", icon: CalendarClock },
  { href: "/audits", labelKey: "audits", icon: ClipboardCheck },
  { href: "/reports", labelKey: "reports", icon: FileText },
  { href: "/settings", labelKey: "settings", icon: Settings },
];
