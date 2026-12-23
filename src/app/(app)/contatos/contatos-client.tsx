"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  MessageSquarePlus,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
} from "lucide-react";
import Modal from "@/components/modal";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { showToast } from "@/components/toast";
import { ContactAvatar } from "@/app/(app)/inbox/components/ContactAvatar";
import {
  formatPhone,
  formatShortTime,
  STATUS_META,
  TAG_CHIP,
  TAG_DOT,
  type NumberOption,
  type Status,
  type TagItem,
} from "@/app/(app)/inbox/types";

type ContactRow = {
  id: string;
  name: string | null;
  pushName: string | null;
  phone: string;
  isGroup: boolean;
  tags: TagItem[];
  conversationsCount: number;
  lastConversationId: string | null;
  lastWhatsappNumberId: string | null;
  lastStatus: Status | null;
  lastMessageAt: string | null;
};

type ContactListResponse = {
  items: ContactRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

type TypeFilter = "all" | "person" | "group";

function displayContactName(c: ContactRow): string {
  return c.name || c.pushName || (c.isGroup ? "Grupo sem nome" : formatPhone(c.phone));
}

export default function ContatosClient({ isAdmin }: { isAdmin: boolean }) {
  const router = useRouter();
  const [items, setItems] = useState<ContactRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [tagFilter, setTagFilter] = useState("");
  const [tags, setTags] = useState<TagItem[]>([]);
  const [numbers, setNumbers] = useState<NumberOption[]>([]);

  // Modal Novo contato
  const [createOpen, setCreateOpen] = useState(false);
  const [createPhone, setCreatePhone] = useState("");
  const [createName, setCreateName] = useState("");
  const [createTagIds, setCreateTagIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  // Modal Editar contato
  const [editTarget, setEditTarget] = useState<ContactRow | null>(null);
  const [editName, setEditName] = useState("");
  const [editTagIds, setEditTagIds] = useState<string[]>([]);
  const [savingEdit, setSavingEdit] = useState(false);

  // Modal Iniciar conversa
  const [chatTarget, setChatTarget] = useState<ContactRow | null>(null);
  const [chatNumberId, setChatNumberId] = useState("");
  const [chatMessage, setChatMessage] = useState("");
  const [startingChat, setStartingChat] = useState(false);

  // Modal Excluir contato (ADMIN)
  const [deleteTarget, setDeleteTarget] = useState<ContactRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    void fetch("/api/tags")
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: TagItem[]) => setTags(rows));
    void fetch("/api/numbers?scoped=1")
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: NumberOption[]) => setNumbers(rows));
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  const load = useCallback(
    async (targetPage = page) => {
      setLoading(true);
      try {
        const sp = new URLSearchParams();
        sp.set("page", String(targetPage));
        sp.set("limit", "25");
        if (debouncedQuery.trim()) sp.set("q", debouncedQuery.trim());
        if (typeFilter !== "all") sp.set("type", typeFilter);
        if (tagFilter) sp.set("tagId", tagFilter);

        const res = await fetch(`/api/contacts?${sp.toString()}`);
        if (!res.ok) {
          showToast("Não foi possível carregar os contatos.", "erro");
          return;
        }
        const data = (await res.json()) as ContactListResponse;
        setItems(data.items);
        setTotal(data.total);
        setPage(data.page);
        setTotalPages(data.totalPages);
      } catch {
        showToast("Erro de conexão ao carregar contatos.", "erro");
      } finally {
        setLoading(false);
      }
    },
    [page, debouncedQuery, typeFilter, tagFilter]
  );

  useEffect(() => {
    void load(page);
  }, [load, page]);

  function toggleTagId(list: string[], id: string): string[] {
    return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
  }

  async function submitCreate(e: React.FormEvent) {
    e.preventDefault();
    const digits = createPhone.replace(/\D/g, "");
    if (digits.length < 10) {
      showToast("Informe o telefone com DDD (ex.: 27999999999).", "erro");
      return;
    }
    setCreating(true);
    try {
      const res = await fetch("/api/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: digits,
          name: createName.trim() || null,
          tagIds: createTagIds,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        showToast(data?.error ?? "Não foi possível cadastrar o contato.", "erro");
        return;
      }
      setCreateOpen(false);
      setCreatePhone("");
      setCreateName("");
      setCreateTagIds([]);
      showToast("Contato cadastrado com sucesso.", "sucesso");
      setPage(1);
      await load(1);
    } catch {
      showToast("Erro de conexão ao cadastrar contato.", "erro");
    } finally {
      setCreating(false);
    }
  }

  function openEdit(contact: ContactRow) {
    setEditTarget(contact);
    setEditName(contact.name ?? "");
    setEditTagIds(contact.tags.map((t) => t.id));
  }

  async function submitEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/contacts/${editTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName.trim() || null,
          tagIds: editTagIds,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        showToast(data?.error ?? "Não foi possível salvar o contato.", "erro");
        return;
      }
      setEditTarget(null);
      showToast("Contato atualizado.", "sucesso");
      await load(page);
    } catch {
      showToast("Erro de conexão ao salvar contato.", "erro");
    } finally {
      setSavingEdit(false);
    }
  }

  function openChatModal(contact: ContactRow) {
    setChatTarget(contact);
    setChatMessage("");
    if (
      contact.lastWhatsappNumberId &&
      numbers.some((n) => n.id === contact.lastWhatsappNumberId)
    ) {
      setChatNumberId(contact.lastWhatsappNumberId);
    } else {
      const connected = numbers.find((n) => n.status === "CONNECTED");
      setChatNumberId((connected ?? numbers[0])?.id ?? "");
    }
  }

  async function submitStartChat(e: React.FormEvent) {
    e.preventDefault();
    if (!chatTarget || !chatNumberId) {
      showToast("Selecione um número de WhatsApp.", "erro");
      return;
    }
    setStartingChat(true);
    try {
      const res = await fetch("/api/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          whatsappNumberId: chatNumberId,
          contactId: chatTarget.id,
          initialMessage: chatMessage.trim() || null,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.id) {
        showToast(data?.error ?? "Não foi possível iniciar a conversa.", "erro");
        return;
      }
      setChatTarget(null);
      router.push(`/inbox?conversationId=${encodeURIComponent(data.id)}`);
    } catch {
      showToast("Erro de conexão ao iniciar conversa.", "erro");
    } finally {
      setStartingChat(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/contacts/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        showToast(data?.error ?? "Não foi possível excluir o contato.", "erro");
        return;
      }
      setDeleteTarget(null);
      showToast("Contato excluído.", "sucesso");
      const nextPage = items.length === 1 && page > 1 ? page - 1 : page;
      setPage(nextPage);
      await load(nextPage);
    } catch {
      showToast("Erro de conexão ao excluir contato.", "erro");
    } finally {
      setDeleting(false);
    }
  }

  const selectedChatNumber = numbers.find((n) => n.id === chatNumberId);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
            aria-hidden
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por nome ou telefone..."
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
          />
        </div>

        <select
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value as TypeFilter);
            setPage(1);
          }}
          aria-label="Filtrar por tipo"
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-sky-500 focus:outline-none"
        >
          <option value="all">Todos os tipos</option>
          <option value="person">Apenas contatos</option>
          <option value="group">Apenas grupos</option>
        </select>

        <select
          value={tagFilter}
          onChange={(e) => {
            setTagFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filtrar por etiqueta"
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-sky-500 focus:outline-none"
        >
          <option value="">Todas as etiquetas</option>
          {tags.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>

        <Button
          onClick={() => {
            setCreatePhone("");
            setCreateName("");
            setCreateTagIds([]);
            setCreateOpen(true);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden />
          Novo contato
        </Button>
      </div>

      <Card className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Contato</th>
                <th className="px-4 py-3">Telefone</th>
                <th className="px-4 py-3">Etiquetas</th>
                <th className="px-4 py-3">Conversas</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="h-9 w-9 rounded-full bg-slate-200" />
                        <div className="h-3.5 w-36 rounded bg-slate-200" />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="h-3.5 w-32 rounded bg-slate-200" />
                    </td>
                    <td className="px-4 py-3">
                      <div className="h-5 w-20 rounded-full bg-slate-200" />
                    </td>
                    <td className="px-4 py-3">
                      <div className="h-3.5 w-24 rounded bg-slate-200" />
                    </td>
                    <td className="px-4 py-3">
                      <div className="ml-auto h-7 w-28 rounded bg-slate-200" />
                    </td>
                  </tr>
                ))
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500">
                    Nenhum contato encontrado com os filtros atuais.
                  </td>
                </tr>
              ) : (
                items.map((c) => {
                  const displayName = displayContactName(c);
                  const showPushName =
                    !c.isGroup && c.name && c.pushName && c.name !== c.pushName;
                  const statusMeta = c.lastStatus ? STATUS_META[c.lastStatus] : null;
                  return (
                    <tr key={c.id} className="transition-colors hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <ContactAvatar name={displayName} isGroup={c.isGroup} size="sm" />
                          <div className="min-w-0">
                            <p className="flex items-center gap-1.5 font-medium text-slate-900">
                              <span className="truncate">{displayName}</span>
                              {c.isGroup ? (
                                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
                                  <Users className="h-2.5 w-2.5" aria-hidden />
                                  Grupo
                                </span>
                              ) : null}
                            </p>
                            {showPushName ? (
                              <p className="truncate text-xs text-slate-500">
                                WhatsApp: {c.pushName}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-600 tabular-nums">
                        {c.isGroup ? "Grupo WhatsApp" : formatPhone(c.phone)}
                      </td>
                      <td className="px-4 py-3">
                        {c.tags.length === 0 ? (
                          <span className="text-xs text-slate-500">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {c.tags.map((t) => (
                              <span
                                key={t.id}
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                  TAG_CHIP[t.color] ?? TAG_CHIP.slate
                                }`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    TAG_DOT[t.color] ?? TAG_DOT.slate
                                  }`}
                                />
                                {t.name}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-medium text-slate-700">
                              {c.conversationsCount}{" "}
                              {c.conversationsCount === 1 ? "conversa" : "conversas"}
                            </span>
                            {statusMeta ? (
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusMeta.chip}`}
                              >
                                {statusMeta.label}
                              </span>
                            ) : null}
                          </div>
                          {c.lastMessageAt ? (
                            <span className="text-[11px] text-slate-500">
                              Última: {formatShortTime(c.lastMessageAt)}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="whatsapp"
                            onClick={() => openChatModal(c)}
                            title="Iniciar conversa"
                          >
                            <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden />
                            <span className="hidden sm:inline">Conversar</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openEdit(c)}
                            title="Editar contato"
                            aria-label={`Editar ${displayName}`}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden />
                          </Button>
                          {isAdmin ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setDeleteTarget(c)}
                              title="Excluir contato"
                              aria-label={`Excluir ${displayName}`}
                              className="text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden />
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
          <span>
            {total} {total === 1 ? "registro" : "registros"} · Página {page} de {totalPages}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="outline"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
              Anterior
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Próxima
              <ChevronRight className="h-3.5 w-3.5" aria-hidden />
            </Button>
          </div>
        </div>
      </Card>

      {/* Modal: Novo contato */}
      <Modal
        open={createOpen}
        onClose={() => !creating && setCreateOpen(false)}
        title="Novo contato"
      >
        <form onSubmit={submitCreate} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Telefone (com DDD)
            </label>
            <input
              required
              value={createPhone}
              onChange={(e) => setCreatePhone(e.target.value)}
              placeholder="Ex.: 27999999999 ou 5527999999999"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Números com 10 ou 11 dígitos recebem automaticamente o DDI 55.
            </p>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Nome (opcional)
            </label>
            <input
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              maxLength={120}
              placeholder="Ex.: João Pereira"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
            />
          </div>
          {tags.length > 0 ? (
            <div>
              <p className="text-xs font-semibold text-slate-700">Etiquetas</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {tags.map((t) => {
                  const selected = createTagIds.includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setCreateTagIds((prev) => toggleTagId(prev, t.id))}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                        selected
                          ? `${TAG_CHIP[t.color] ?? TAG_CHIP.slate} border-sky-500`
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${TAG_DOT[t.color] ?? TAG_DOT.slate}`}
                      />
                      {t.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={creating}
              onClick={() => setCreateOpen(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={creating}>
              {creating ? "Salvando..." : "Salvar contato"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Editar contato */}
      <Modal
        open={Boolean(editTarget)}
        onClose={() => !savingEdit && setEditTarget(null)}
        title="Editar contato"
      >
        {editTarget ? (
          <form onSubmit={submitEdit} className="space-y-4">
            <p className="text-xs text-slate-500">
              {editTarget.isGroup ? "Grupo WhatsApp" : formatPhone(editTarget.phone)}
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Nome exibido
              </label>
              <input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                maxLength={120}
                placeholder={editTarget.pushName || "Nome do contato"}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
              {editTarget.pushName ? (
                <p className="mt-1 text-[11px] text-slate-500">
                  Deixe em branco para usar o nome do WhatsApp ({editTarget.pushName}).
                </p>
              ) : null}
            </div>
            {tags.length > 0 ? (
              <div>
                <p className="text-xs font-semibold text-slate-700">Etiquetas</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {tags.map((t) => {
                    const selected = editTagIds.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setEditTagIds((prev) => toggleTagId(prev, t.id))}
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                          selected
                            ? `${TAG_CHIP[t.color] ?? TAG_CHIP.slate} border-sky-500`
                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${TAG_DOT[t.color] ?? TAG_DOT.slate}`}
                        />
                        {t.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={savingEdit}
                onClick={() => setEditTarget(null)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={savingEdit}>
                {savingEdit ? "Salvando..." : "Salvar"}
              </Button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Modal: Iniciar conversa */}
      <Modal
        open={Boolean(chatTarget)}
        onClose={() => !startingChat && setChatTarget(null)}
        title="Iniciar conversa"
      >
        {chatTarget ? (
          <form onSubmit={submitStartChat} className="space-y-4">
            <p className="text-sm text-slate-600">
              Atendimento para{" "}
              <strong className="font-semibold text-slate-900">
                {displayContactName(chatTarget)}
              </strong>
              {chatTarget.lastStatus === "CLOSED"
                ? " — a conversa anterior continuará encerrada."
                : "."}
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Número de WhatsApp
              </label>
              {numbers.length === 0 ? (
                <p className="mt-1 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  Nenhum número ativo disponível no seu escopo.
                </p>
              ) : (
                <select
                  value={chatNumberId}
                  onChange={(e) => setChatNumberId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-sky-500 focus:outline-none"
                >
                  {numbers.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.label}
                      {n.sectorName ? ` · ${n.sectorName}` : ""}
                      {n.status === "CONNECTED" ? " (Conectado)" : " (Desconectado)"}
                    </option>
                  ))}
                </select>
              )}
              {selectedChatNumber && selectedChatNumber.status !== "CONNECTED" ? (
                <p className="mt-1 text-xs text-amber-700">
                  Este número está desconectado. Deixe a mensagem em branco para apenas abrir o atendimento.
                </p>
              ) : null}
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Mensagem inicial (opcional)
              </label>
              <textarea
                value={chatMessage}
                onChange={(e) => setChatMessage(e.target.value)}
                rows={3}
                maxLength={4096}
                placeholder="Olá! Como posso ajudar?"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={startingChat}
                onClick={() => setChatTarget(null)}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                variant="whatsapp"
                disabled={startingChat || numbers.length === 0}
              >
                {startingChat ? "Abrindo..." : "Abrir conversa"}
              </Button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Modal: Excluir contato (ADMIN) */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title="Excluir contato"
      >
        {deleteTarget ? (
          <>
            <p className="text-sm text-slate-600">
              Deseja excluir{" "}
              <strong className="font-semibold text-slate-900">
                {displayContactName(deleteTarget)}
              </strong>{" "}
              e todo o histórico de conversas vinculado? Esta ação não pode ser desfeita.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                Cancelar
              </Button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void confirmDelete()}
                className="rounded-md bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {deleting ? "Excluindo..." : "Excluir contato"}
              </button>
            </div>
          </>
        ) : null}
      </Modal>
    </div>
  );
}
