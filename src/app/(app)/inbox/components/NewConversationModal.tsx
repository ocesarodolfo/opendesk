"use client";

import { useEffect, useState } from "react";
import Modal from "@/components/modal";
import { Button } from "@/components/ui/button";
import { showToast } from "@/components/toast";
import type { ConversationItem, NumberOption } from "../types";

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
  const [numberId, setNumberId] = useState("");
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [initialMessage, setInitialMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (!numberId && numbers.length > 0) {
      const connected = numbers.find((n) => n.status === "CONNECTED");
      setNumberId((connected ?? numbers[0]).id);
    }
  }, [open, numbers, numberId]);

  const selectedNumber = numbers.find((n) => n.id === numberId);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!numberId) {
      showToast("Selecione um número de WhatsApp.", "erro");
      return;
    }
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 10) {
      showToast("Informe o telefone com DDD (ex.: 27999999999).", "erro");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          whatsappNumberId: numberId,
          phone: digits,
          name: name.trim() || null,
          initialMessage: initialMessage.trim() || null,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.id) {
        showToast(data?.error ?? "Não foi possível iniciar a conversa.", "erro");
        return;
      }
      setPhone("");
      setName("");
      setInitialMessage("");
      onClose();
      onCreated(data as ConversationItem);
      showToast("Conversa iniciada.", "sucesso");
    } catch {
      showToast("Erro de conexão ao iniciar conversa.", "erro");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onClose={() => !submitting && onClose()} title="Nova conversa">
      <form onSubmit={submit} className="space-y-4">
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
            disabled={submitting || numbers.length === 0}
          >
            {submitting ? "Iniciando..." : "Iniciar conversa"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
