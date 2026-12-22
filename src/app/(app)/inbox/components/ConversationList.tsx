"use client";

import type { RefObject } from "react";
import { MessageSquarePlus, MessageSquareText, Search } from "lucide-react";
import { ContactAvatar } from "./ContactAvatar";
import {
  formatPhone,
  formatShortTime,
  STATUS_META,
  type ConversationItem,
  type QuickFilter,
  type StatusFilter,
  type TagItem,
} from "../types";

export function ConversationList({
  hiddenOnMobile,
  statusFilter,
  onStatusFilterChange,
  quickFilter,
  onQuickFilterChange,
  tagFilter,
  onTagFilterChange,
  tagOptions,
  query,
  onQueryChange,
  searchInputRef,
  listLoading,
  firstLoaded,
  conversations,
  selectedId,
  onSelect,
  onNewConversation,
}: {
  hiddenOnMobile: boolean;
  statusFilter: StatusFilter;
  onStatusFilterChange: (s: StatusFilter) => void;
  quickFilter: QuickFilter;
  onQuickFilterChange: (q: QuickFilter) => void;
  tagFilter: string;
  onTagFilterChange: (tagId: string) => void;
  tagOptions: TagItem[];
  query: string;
  onQueryChange: (q: string) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  listLoading: boolean;
  firstLoaded: boolean;
  conversations: ConversationItem[];
  selectedId: string | null;
  onSelect: (conv: ConversationItem) => void;
  onNewConversation: () => void;
}) {
  return (
    <div
      className={`${
        hiddenOnMobile ? "hidden lg:flex" : "flex"
      } min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm`}
    >
      <div className="border-b border-slate-100 p-3">
        <div className="grid grid-cols-4 gap-1 rounded-lg bg-slate-100 p-1 text-xs font-medium">
          {(
            [
              ["ALL", "Todos"],
              ["PENDING", "Pendente"],
              ["OPEN", "Aberto"],
              ["CLOSED", "Encerrado"],
            ] as const
          ).map(([s, label]) => (
            <button
              key={s}
              onClick={() => onStatusFilterChange(s as StatusFilter)}
              className={`rounded-md px-1.5 py-1.5 transition-all ${
                statusFilter === s
                  ? "bg-white font-semibold text-slate-900 shadow-sm"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              {label}
              {statusFilter === s ? (
                <span className="ml-1 text-[10px] text-slate-500">
                  ({conversations.length})
                </span>
              ) : null}
            </button>
          ))}
        </div>
        <div className="mt-2.5 flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
              aria-hidden
            />
            <input
              ref={searchInputRef}
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="Buscar contato, telefone ou msg..."
              className="w-full rounded-lg border border-slate-200 py-1.5 pl-8 pr-3 text-sm transition-colors focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            />
          </div>
          <button
            type="button"
            onClick={onNewConversation}
            title="Iniciar nova conversa"
            aria-label="Iniciar nova conversa"
            className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-sky-600 transition-colors hover:border-sky-300 hover:bg-sky-50"
          >
            <MessageSquarePlus className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {(
            [
              ["ALL", "Todas"],
              ["MINE", "Minhas"],
              ["UNASSIGNED", "Sem atendente"],
              ["UNREAD", "Não lidas"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => onQuickFilterChange(k)}
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                quickFilter === k
                  ? "bg-sky-600 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {label}
            </button>
          ))}
          {tagOptions.length > 0 && (
            <select
              value={tagFilter}
              onChange={(e) => onTagFilterChange(e.target.value)}
              title="Filtrar por etiqueta"
              className="ml-auto max-w-[110px] rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-600 focus:border-sky-500 focus:outline-none"
            >
              <option value="">Etiqueta...</option>
              {tagOptions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto chat-scroll">
        {listLoading && conversations.length === 0 && !firstLoaded
          ? Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="animate-pulse border-b border-slate-100 px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="h-3.5 w-36 rounded bg-slate-200" />
                  <div className="h-4 w-16 rounded-full bg-slate-200" />
                </div>
                <div className="mt-2 h-2.5 w-48 rounded bg-slate-200" />
                <div className="mt-2 h-2.5 w-40 rounded bg-slate-100" />
              </div>
            ))
          : null}
        {!listLoading && conversations.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-2 p-8 text-center">
            <MessageSquareText className="h-8 w-8 text-slate-400" aria-hidden />
            <p className="text-sm text-slate-500">Nenhuma conversa nessa lista.</p>
          </div>
        )}
        {conversations.map((item) => (
          <button
            key={item.id}
            onClick={() => onSelect(item)}
            className={`flex w-full items-start gap-3 border-b border-slate-100 px-3.5 py-3 text-left transition-colors ${
              selectedId === item.id
                ? "border-l-4 border-l-sky-600 bg-sky-50 hover:bg-sky-100/70"
                : item.status === "CLOSED"
                  ? "opacity-75 hover:bg-slate-50"
                  : "hover:bg-slate-50"
            }`}
          >
            <ContactAvatar
              name={item.contactName || item.contactPhone}
              isGroup={item.contactIsGroup}
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`truncate text-sm text-slate-900 ${
                    (item.unreadCount ?? 0) > 0 ? "font-bold" : "font-semibold"
                  }`}
                >
                  {item.contactName || item.contactPhone}
                </span>
                <span
                  className={`shrink-0 text-[11px] ${
                    (item.unreadCount ?? 0) > 0
                      ? "font-semibold text-emerald-600"
                      : "text-slate-500"
                  }`}
                  title={new Date(item.lastMessageAt).toLocaleString("pt-BR")}
                >
                  {formatShortTime(item.lastMessageAt)}
                </span>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-slate-500">
                {item.numberLabel} · {item.contactIsGroup ? "Grupo" : formatPhone(item.contactPhone)}
              </p>
              <div className="mt-1 flex items-center justify-between gap-2">
                <p
                  className={`min-w-0 truncate text-xs ${
                    (item.unreadCount ?? 0) > 0 ? "font-semibold text-slate-800" : "text-slate-600"
                  }`}
                >
                  {item.status !== "CLOSED" ? item.lastMessage || "(sem texto)" : "Conversa encerrada"}
                </p>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      STATUS_META[item.status].chip
                    }`}
                  >
                    {STATUS_META[item.status].label}
                  </span>
                  {(item.unreadCount ?? 0) > 0 ? (
                    <span
                      className="inline-flex min-w-[18px] items-center justify-center rounded-full bg-emerald-500 px-1.5 text-[10px] font-bold leading-4 text-white"
                      title={`${item.unreadCount} mensagem(ns) não lida(s)`}
                    >
                      {(item.unreadCount ?? 0) > 99 ? "99+" : item.unreadCount}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
