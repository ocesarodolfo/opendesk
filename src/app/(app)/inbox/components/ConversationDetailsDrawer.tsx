"use client";

import { IconPencil, IconX } from "@/components/icons";
import type { GroupInfo } from "./GroupMembersModal";
import {
  formatPhone,
  TAG_CHIP,
  TAG_DOT,
  type ConversationItem,
  type Me,
  type SectorOption,
  type TagItem,
  type UserOption,
} from "../types";

export function ConversationDetailsDrawer({
  conversation: c,
  me,
  usersList,
  sectorsList,
  movingSector,
  editingName,
  setEditingName,
  nameDraft,
  setNameDraft,
  onSaveContactName,
  onAssignTo,
  onMoveToSector,
  tagOptions,
  tagInput,
  setTagInput,
  tagEditing,
  setTagEditing,
  onAddTag,
  onRemoveTag,
  groupInfo,
  membersLoading,
  onOpenMembers,
  onOpenDelete,
}: {
  conversation: ConversationItem;
  me: Me | null;
  usersList: UserOption[];
  sectorsList: SectorOption[];
  movingSector: boolean;
  editingName: boolean;
  setEditingName: (v: boolean) => void;
  nameDraft: string;
  setNameDraft: (v: string) => void;
  onSaveContactName: (name: string | null) => void;
  onAssignTo: (userId: string | null) => void;
  onMoveToSector: (sectorId: string | null) => void;
  tagOptions: TagItem[];
  tagInput: string;
  setTagInput: (v: string) => void;
  tagEditing: boolean;
  setTagEditing: (v: boolean) => void;
  onAddTag: (rawName: string) => void;
  onRemoveTag: (tagId: string) => void;
  groupInfo: GroupInfo | null;
  membersLoading: boolean;
  onOpenMembers: () => void;
  onOpenDelete: () => void;
}) {
  return (
    <aside className="absolute inset-y-0 right-0 z-20 w-72 max-w-[85vw] shrink-0 overflow-y-auto border-l border-slate-200 bg-slate-50 p-4 space-y-4 shadow-lg md:static md:border-slate-100 md:bg-slate-50/60 md:shadow-none">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Contato
        </p>
        {editingName ? (
          <div className="mt-1 flex items-center gap-1">
            <input
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") onSaveContactName(nameDraft.trim() || null);
                if (e.key === "Escape") setEditingName(false);
              }}
              maxLength={120}
              autoFocus
              className="min-w-0 flex-1 rounded-md border border-sky-400 px-2 py-1 text-sm focus:outline-none"
              placeholder="Nome do contato"
            />
            <button
              type="button"
              onClick={() => onSaveContactName(nameDraft.trim() || null)}
              className="rounded-md bg-sky-600 px-2 py-1 text-xs font-semibold text-white hover:bg-sky-700"
            >
              Ok
            </button>
            <button
              type="button"
              onClick={() => setEditingName(false)}
              aria-label="Cancelar edição"
              className="rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
            >
              <IconX className="inline h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <div className="mt-1 flex items-center justify-between gap-2">
            <p className="min-w-0 truncate text-sm font-medium text-slate-800">
              {c.contactName || c.contactPhone}
            </p>
            <button
              type="button"
              onClick={() => {
                setNameDraft(c.contactName ?? "");
                setEditingName(true);
              }}
              title="Renomear contato"
              className="shrink-0 rounded p-1 text-xs text-slate-500 transition-colors hover:bg-slate-100 hover:text-sky-600"
            >
              <IconPencil className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        <p className="text-xs text-slate-500">
          {c.contactIsGroup ? "Grupo" : formatPhone(c.contactPhone)}
        </p>
        <p className="mt-0.5 text-xs text-slate-500">Canal: {c.numberLabel}</p>
      </div>

      {c.contactIsGroup && (
        <div className="border-t border-slate-200 pt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Membros do grupo
            </p>
            <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
              {groupInfo?.size ?? 0}
            </span>
          </div>
          {groupInfo?.description ? (
            <p className="mt-1.5 line-clamp-2 text-xs text-slate-600">
              {groupInfo.description}
            </p>
          ) : null}
          {membersLoading && !groupInfo ? (
            <p className="mt-2 text-xs text-slate-500">Carregando membros...</p>
          ) : (groupInfo?.members?.length ?? 0) === 0 ? (
            <p className="mt-2 text-xs text-slate-500">Nenhum membro carregado.</p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {groupInfo!.members.slice(0, 5).map((m) => (
                <li key={m.jid} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate text-slate-700">{m.name}</span>
                  {m.isSelf ? (
                    <span className="shrink-0 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                      Você
                    </span>
                  ) : m.role !== "member" ? (
                    <span className="shrink-0 rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">
                      {m.role === "superadmin" ? "Criador" : "Admin"}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            onClick={onOpenMembers}
            className="mt-2.5 w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-50"
          >
            Ver todos os membros
          </button>
        </div>
      )}

      <div className="border-t border-slate-200 pt-3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Atendimento
        </p>
        <div className="mt-2 space-y-2">
          <div>
            <label className="block text-xs text-slate-500">Atendente</label>
            <select
              value={c.assignedUserId ?? ""}
              onChange={(e) => onAssignTo(e.target.value || null)}
              disabled={c.status === "CLOSED"}
              className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700 focus:border-sky-500 focus:outline-none disabled:bg-slate-100"
            >
              <option value="">Sem atendente</option>
              {usersList.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </div>
          {me?.role === "ADMIN" && (
            <div>
              <label className="block text-xs text-slate-500">Setor</label>
              <select
                value={c.sectorId ?? ""}
                onChange={(e) => onMoveToSector(e.target.value || null)}
                disabled={movingSector}
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700 focus:border-sky-500 focus:outline-none disabled:bg-slate-100"
              >
                <option value="">Sem setor (empresa)</option>
                {sectorsList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-slate-200 pt-3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Etiquetas
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {(c.contactTags ?? []).map((t) => (
            <span
              key={t.id}
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
                TAG_CHIP[t.color] ?? TAG_CHIP.slate
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${TAG_DOT[t.color] ?? TAG_DOT.slate}`} />
              {t.name}
              <button
                onClick={() => onRemoveTag(t.id)}
                title="Remover etiqueta"
                className="opacity-60 transition-opacity hover:opacity-100"
              >
                <IconX className="inline h-3 w-3" />
              </button>
            </span>
          ))}
          {tagEditing ? (
            <>
              <input
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") onAddTag(tagInput);
                  if (e.key === "Escape") setTagEditing(false);
                }}
                maxLength={40}
                autoFocus
                list="tag-options"
                placeholder="Nova etiqueta + Enter"
                className="w-full rounded-md border border-sky-400 bg-white px-2 py-1 text-xs focus:outline-none"
              />
              <datalist id="tag-options">
                {tagOptions.map((t) => (
                  <option key={t.id} value={t.name} />
                ))}
              </datalist>
            </>
          ) : (
            <button
              onClick={() => {
                setTagInput("");
                setTagEditing(true);
              }}
              title="Adicionar etiqueta ao contato"
              className="rounded-full border border-dashed border-slate-300 px-2 py-0.5 text-xs text-slate-500 hover:border-sky-400 hover:text-sky-600"
            >
              ＋ etiqueta
            </button>
          )}
        </div>
      </div>

      {me?.role === "ADMIN" && (
        <div className="border-t border-slate-200 pt-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Zona de risco
          </p>
          <button
            type="button"
            onClick={onOpenDelete}
            title="Excluir conversa e histórico"
            className="mt-2 w-full rounded-md border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
          >
            Excluir conversa
          </button>
        </div>
      )}
    </aside>
  );
}
