"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  BookUser,
  Building2,
  Inbox,
  LayoutDashboard,
  MessageSquareText,
  Phone,
  ShieldCheck,
  Users,
  Zap,
  type LucideIcon,
} from "lucide-react";
import InboxUnreadBadge from "@/components/inbox-unread-badge";
import { cn } from "@/lib/utils";

export type SidebarNavItem = {
  href: string;
  label: string;
};

const NAV_ICONS: Record<string, LucideIcon> = {
  "/inbox": Inbox,
  "/contatos": BookUser,
  "/dashboard": LayoutDashboard,
  "/relatorios": BarChart3,
  "/numeros": Phone,
  "/setores": Building2,
  "/respostas": Zap,
  "/usuarios": Users,
  "/auditoria": ShieldCheck,
};

export default function SidebarNav({
  items,
  onNavigate,
}: {
  items: SidebarNavItem[];
  onNavigate?: () => void;
}) {
  const pathname = usePathname();

  return (
    <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-1">
      {items.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = NAV_ICONS[item.href] ?? MessageSquareText;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group flex items-center justify-between rounded-lg px-3 py-2 text-sm transition-all",
              active
                ? "bg-sky-50 font-semibold text-sky-700 shadow-sm"
                : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
            )}
          >
            <span className="flex items-center gap-2.5 truncate">
              <Icon
                className={cn(
                  "h-4 w-4 shrink-0 transition-colors",
                  active ? "text-sky-600" : "text-slate-500 group-hover:text-slate-700"
                )}
                aria-hidden
              />
              <span className="truncate">{item.label}</span>
            </span>
            {/* nao lidas: badge verde, como as bolhas do WhatsApp */}
            {item.href === "/inbox" ? <InboxUnreadBadge /> : null}
          </Link>
        );
      })}
    </nav>
  );
}
