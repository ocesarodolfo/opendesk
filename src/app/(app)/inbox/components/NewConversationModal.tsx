"use client";

import { useEffect, useState } from "react";
import { Search, Users } from "lucide-react";
import Modal from "@/components/modal";
import { Button } from "@/components/ui/button";
import { showToast } from "@/components/toast";
import {
  formatPhone,
  STATUS_META,
  type ConversationItem,
  type NumberOption,
  type Status,
} from "../types";

type ContactOption = {
  id: string;
  name: string | null;
  pushName: string | null;
  phone: string;
  isGroup: boolean;
  lastWhatsappNumberId: string | null;
  lastStatus: Status | null;
};

type Mode = "existing" | "new";

export function NewConversationModal({
  open,
  onClose,
  numbers,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  numbers: NumberOption[];
  onCreated: (conv: ConversationItem) => void;
}) {
  const [mode, setMode] = useState<Mode>("existing");
  const [numberId, setNumberId] = useState("");
  const [contactQuery, setContactQuery] = useState("");
  const [contacts, setContacts] = useState<ContactOption[]>([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [selectedContact, setSelectedContact] = useState<ContactOption | null>(null);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [initialMessage, setInitialMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) {
      setMode("existing");
      setContactQuery("");
      setSelectedContact(null);
      setPhone("");
      setName("");
      setInitialMessage("");
      return;
    }
    if (!numberId && numbers.length > 0) {
      const connected = numbers.find((n) => n.status === "CONNECTED");
      setNumberId((connected ?? numbers[0]).id);
    }
  }, [open, numbers, numberId]);

  useEffect(() => {
    if (!open || mode !== "existing") return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setContactsLoading(true);
      const q = contactQuery.trim();
      const qs = q ? `?q=${encodeURIComponent(q)}` : "";
      void fetch(`/api/contacts${qs}`, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : []))
        .then((rows: ContactOption[]) => {
          if (!controller.signal.aborted) setContacts(rows);
        })
        .catch(() => undefined)
        .finally(() => {
          if (!controller.signal.aborted) setContactsLoading(false);
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, mode, contactQuery]);

  const selectedNumber = numbers.find((n) => n.id === numberId);

  function selectContact(contact: ContactOption) {
    setSelectedContact(contact);
    if (
      contact.lastWhatsappNumberId &&
      numbers.some((n) => n.id === contact.lastWhatsappNumberId)
    ) {
      setNumberId(contact.lastWhatsappNumberId);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!numberId) {
      showToast("Selecione um número de WhatsApp.", "erro");
      return;
    }

    let payload: Record<string, unknown>;
    if (mode === "existing") {
      if (!selectedContact) {
        showToast("Selecione um contato da lista.", "erro");
        return;
      }
      payload = {
        whatsappNumberId: numberId,
        contactId: selectedContact.id,
        initialMessage: initialMessage.trim() || null,
      };
    } else {
      const digits = phone.replace(/\D/g, "");
      if (digits.length < 10) {
        showToast("Informe o telefone com DDD (ex.: 27999999999).", "erro");
        return;
      }
      payload = {
        whatsappNumberId: numberId,
        phone: digits,
        name: name.trim() || null,
        initialMessage: initialMessage.trim() || null,
      };
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.id) {
        showToast(data?.error ?? "Não foi possível iniciar a conversa.", "erro");
        return;
      }
      onClose();
      onCreated(data as ConversationItem);
      showToast(
        data.reusedExisting
          ? "Conversa ativa já existente aberta."
          : "Nova conversa iniciada.",
        "sucesso"
      );
    } catch {
      showToast("Erro de conexão ao iniciar conversa.", "erro");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onClose={() => !submitting && onClose()} title="Nova conversa">
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setMode("existing")}
            className={`rounded-md px-2 py-1.5 transition-all ${
              mode === "existing"
                ? "bg-white font-semibold text-slate-900 shadow-sm"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            Contato existente
          </button>
          <button
            type="button"
            onClick={() => setMode("new")}
            className={`rounded-md px-2 py-1.5 transition-all ${
              mode === "new"
                ? "bg-white font-semibold text-slate-900 shadow-sm"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            Novo número
          </button>
        </div>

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
              value={numberId}
              onChange={(e) => setNumberId(e.target.value)}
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
          {selectedNumber && selectedNumber.status !== "CONNECTED" && (
            <p className="mt-1 text-xs text-amber-700">
              Este número está desconectado. Deixe a mensagem inicial em branco para apenas abrir o atendimento.
            </p>
          )}
        </div>

        {mode === "existing" ? (
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Buscar contato ou grupo
            </label>
            <div className="relative mt-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
                aria-hidden
              />
              <input
                value={contactQuery}
                onChange={(e) => setContactQuery(e.target.value)}
                placeholder="Nome ou telefone..."
                className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div className="mt-2 max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white">
              {contactsLoading ? (
                <p className="px-3 py-4 text-center text-xs text-slate-500">
                  Carregando contatos...
                </p>
              ) : contacts.length === 0 ? (
                <p className="px-3 py-4 text-center text-xs text-slate-500">
                  Nenhum contato encontrado.
                </p>
              ) : (
                contacts.map((contact) => {
                  const displayName = contact.name || contact.pushName || contact.phone;
                  const isSelected = selectedContact?.id === contact.id;
                  const statusMeta = contact.lastStatus ? STATUS_META[contact.lastStatus] : null;
                  return (
                    <button
                      key={contact.id}
                      type="button"
                      onClick={() => selectContact(contact)}
                      className={`flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-left transition-colors last:border-b-0 ${
                        isSelected ? "bg-sky-50" : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 truncate text-sm font-medium text-slate-900">
                          <span className="truncate">{displayName}</span>
                          {contact.isGroup ? (
                            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">
                              <Users className="h-2.5 w-2.5" aria-hidden />
                              Grupo
                            </span>
                          ) : null}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {contact.isGroup ? "Grupo WhatsApp" : formatPhone(contact.phone)}
                        </p>
                      </div>
                      {statusMeta ? (
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusMeta.chip}`}
                        >
                          {statusMeta.label}
                        </span>
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>
            {selectedContact?.lastStatus === "CLOSED" && (
              <p className="mt-1.5 text-[11px] text-slate-500">
                A conversa anterior continuará encerrada; uma nova será aberta.
              </p>
            )}
          </div>
        ) : (
          <>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Telefone (com DDD)
              </label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Ex.: 27999999999 ou 5527999999999"
                required
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Números com 10 ou 11 dígitos recebem automaticamente o DDI 55.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Nome do contato (opcional)
              </label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={120}
                placeholder="Ex.: Maria Silva"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>
          </>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-700">
            Mensagem inicial (opcional)
          </label>
          <textarea
            value={initialMessage}
            onChange={(e) => setInitialMessage(e.target.value)}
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
            onClick={onClose}
            disabled={submitting}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            variant="whatsapp"
            disabled={
              submitting ||
              numbers.length === 0 ||
              (mode === "existing" && !selectedContact)
            }
          >
            {submitting ? "Iniciando..." : "Iniciar conversa"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
