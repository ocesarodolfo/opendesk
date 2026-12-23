export type Status = "PENDING" | "OPEN" | "CLOSED";
export type StatusFilter = Status | "ALL";
export type QuickFilter = "ALL" | "MINE" | "UNASSIGNED" | "UNREAD";

export type TagItem = { id: string; name: string; color: string };

export type ConversationItem = {
  id: string;
  status: Status;
  lastMessage: string;
  lastMessageAt: string;
  contactName: string;
  contactPhone: string;
  contactId: string;
  contactIsGroup: boolean;
  whatsappNumberId: string;
  numberLabel: string;
  prefixAgent?: boolean;
  sectorId: string | null;
  sectorName: string | null;
  assignedUserId: string | null;
  assignedUserName: string | null;
  unreadCount?: number;
  contactTags?: TagItem[];
};

export type UserOption = { id: string; name: string };
export type SectorOption = { id: string; name: string; active: boolean };
export type NumberOption = {
  id: string;
  label: string;
  phone: string | null;
  status: string;
  sectorId: string | null;
  sectorName: string | null;
};
export type Me = {
  id: string;
  name: string;
  role: "ADMIN" | "AGENT";
  supervisorSectorIds: string[];
};
export type Reply = {
  id: string;
  shortcut: string;
  content: string;
  sectorName: string | null;
};

export type PendingFile = {
  id: string;
  file: File;
  previewUrl: string | null;
};

import type { AuditEventItem, MessageItem } from "./components/MessageBubble";

export type ConversationDetail = {
  conversation: ConversationItem;
  messages: MessageItem[];
  events?: AuditEventItem[];
  hasMore?: boolean;
  nextCursor?: string | null;
};

export const STATUS_META: Record<Status, { label: string; chip: string }> = {
  PENDING: { label: "Pendente", chip: "bg-amber-100 text-amber-700" },
  OPEN: { label: "Aberto", chip: "bg-emerald-100 text-emerald-700" },
  CLOSED: { label: "Encerrado", chip: "bg-slate-100 text-slate-600" },
};

export const TAG_CHIP: Record<string, string> = {
  slate: "bg-slate-100 text-slate-600",
  emerald: "bg-emerald-100 text-emerald-700",
  sky: "bg-sky-100 text-sky-700",
  amber: "bg-amber-100 text-amber-700",
  rose: "bg-rose-100 text-rose-700",
  violet: "bg-violet-100 text-violet-700",
};

export const TAG_DOT: Record<string, string> = {
  slate: "bg-slate-400",
  emerald: "bg-emerald-400",
  sky: "bg-sky-400",
  amber: "bg-amber-400",
  rose: "bg-rose-400",
  violet: "bg-violet-400",
};

export function formatPhone(d: string): string {
  if (d.length === 13) return `+${d.slice(0, 2)} (${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`;
  if (d.length === 12) return `+${d.slice(0, 2)} (${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}`;
  return `+${d}`;
}

export function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round((startOfToday.getTime() - startOfDate.getTime()) / 86400000);
  if (diffDays === 0) {
    return date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }
  if (diffDays === 1) return "Ontem";
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  }
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
}
