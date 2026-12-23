"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  CheckCircle2,
  Lock,
  MessageSquarePlus,
  MessageSquareText,
  Mic,
  PanelRight,
  Play,
  RotateCcw,
  Send,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { MessageList, type MessageItem } from "./components/MessageBubble";
import {
  GroupMembersModal,
  type GroupInfo,
  type GroupMember,
} from "./components/GroupMembersModal";
import { MentionPopover } from "./components/MentionPopover";
import { ContactAvatar } from "./components/ContactAvatar";
import { ConversationList } from "./components/ConversationList";
import { ConversationDetailsDrawer } from "./components/ConversationDetailsDrawer";
import { ImageViewer } from "./components/ImageViewer";
import { VoiceRecorder } from "./components/VoiceRecorder";
import { NewConversationModal } from "./components/NewConversationModal";
import { useInboxRealtime } from "./hooks/useInboxRealtime";
import { showToast } from "@/components/toast";
import Modal from "@/components/modal";
import { getMute, getSound, SOUND_EVENT } from "@/components/notif-sound";
import { IconBolt, IconPaperclip, IconX } from "@/components/icons";
import {
  formatPhone,
  type ConversationDetail,
  type ConversationItem,
  type Me,
  type NumberOption,
  type PendingFile,
  type QuickFilter,
  type Reply,
  type SectorOption,
  type StatusFilter,
  type TagItem,
  type UserOption,
} from "./types";

export default function InboxClient() {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("ALL");
  const [tagFilter, setTagFilter] = useState("");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [selected, setSelected] = useState<ConversationDetail | null>(null);
  const [draft, setDraft] = useState("");
  const [noteMode, setNoteMode] = useState(false);
  const [recording, setRecording] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [listLoading, setListLoading] = useState(true);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const [replyTo, setReplyTo] = useState<{
    id: string;
    externalId?: string | null;
    name: string;
    snippet: string;
  } | null>(null);
  const [sending, setSending] = useState(false);
  const [usersList, setUsersList] = useState<UserOption[]>([]);
  const [me, setMe] = useState<Me | null>(null);
  const [sectorsList, setSectorsList] = useState<SectorOption[]>([]);
  const [numbersList, setNumbersList] = useState<NumberOption[]>([]);
  const [newConvOpen, setNewConvOpen] = useState(false);
  const [startingNewConv, setStartingNewConv] = useState(false);
  const [movingSector, setMovingSector] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [muted, setMuted] = useState(false);
  const [soundName, setSoundName] = useState("classico");
  const [quickReplies, setQuickReplies] = useState<Reply[]>([]);
  const [repliesOpen, setRepliesOpen] = useState(false);
  const [replyIndex, setReplyIndex] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [tagOptions, setTagOptions] = useState<TagItem[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [tagEditing, setTagEditing] = useState(false);
  const [viewerSrc, setViewerSrc] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletingConv, setDeletingConv] = useState(false);
  const [deleteMessageTarget, setDeleteMessageTarget] = useState<MessageItem | null>(null);
  const [deletingMessage, setDeletingMessage] = useState(false);
  const [groupInfo, setGroupInfo] = useState<GroupInfo | null>(null);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [pendingMentions, setPendingMentions] = useState<
    { jid: string; displayName: string }[]
  >([]);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [cursorPos, setCursorPos] = useState(0);
  const [mentionDismissedKey, setMentionDismissedKey] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const draftsRef = useRef<Record<string, string>>({});
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const pendingFilesRef = useRef(pendingFiles);
  pendingFilesRef.current = pendingFiles;
  const selectedIdRef = useRef<string | null>(null);
  const firstLoadedRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickBottomRef = useRef(true);
  const prependingRef = useRef(false);

  useEffect(() => {
    selectedIdRef.current = selected?.conversation.id ?? null;
  }, [selected]);

  useEffect(() => {
    setMuted(getMute());
    setSoundName(getSound());
    const sync = () => {
      setMuted(getMute());
      setSoundName(getSound());
    };
    window.addEventListener(SOUND_EVENT, sync);
    void fetch("/api/users")
      .then((r) => (r.ok ? r.json() : []))
      .then((list: UserOption[]) => setUsersList(list));
    void fetch("/api/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((info: Me | null) => setMe(info));
    void fetch("/api/sectors")
      .then((r) => (r.ok ? r.json() : []))
      .then((list: SectorOption[]) => setSectorsList(list.filter((s) => s.active)));
    void fetch("/api/numbers?scoped=1")
      .then((r) => (r.ok ? r.json() : []))
      .then((list: NumberOption[]) => setNumbersList(list));
    void fetch("/api/quick-replies")
      .then((r) => (r.ok ? r.json() : []))
      .then((list: Reply[]) => setQuickReplies(list));
    void fetch("/api/tags")
      .then((r) => (r.ok ? r.json() : []))
      .then((list: TagItem[]) => setTagOptions(list));

    const deepLinkConvId = new URLSearchParams(window.location.search).get("conversationId");
    if (deepLinkConvId) {
      setOpeningId(deepLinkConvId);
      void fetch(`/api/conversations/${deepLinkConvId}/read`, { method: "POST" }).catch(() => null);
      void loadDetail(deepLinkConvId).finally(() => setOpeningId(null));
      window.history.replaceState(null, "", "/inbox");
    }

    return () => window.removeEventListener(SOUND_EVENT, sync);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 250);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (e.key === "Escape") {
        if (viewerSrc || deleteOpen || deleteMessageTarget || membersOpen || newConvOpen || editingName || tagEditing) {
          return;
        }
        if (repliesOpen) {
          setRepliesOpen(false);
        } else if (replyTo) {
          setReplyTo(null);
        } else if (detailsOpen) {
          setDetailsOpen(false);
        } else if (selected || openingId) {
          setSelected(null);
          setOpeningId(null);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    viewerSrc,
    deleteOpen,
    deleteMessageTarget,
    membersOpen,
    newConvOpen,
    editingName,
    tagEditing,
    repliesOpen,
    replyTo,
    detailsOpen,
    selected,
    openingId,
  ]);

  const loadList = useCallback(async (opts?: { cache?: boolean }) => {
    const params = new URLSearchParams();
    if (statusFilter !== "ALL") params.set("status", statusFilter);
    if (debouncedQuery.trim()) params.set("q", debouncedQuery.trim());
    const qs = params.toString();
    const cacheKey = `atende_conv_cache:${statusFilter}${debouncedQuery.trim() ? `|${debouncedQuery.trim()}` : ""}`;
    setListLoading(true);
    if (opts?.cache) {
      try {
        const cached = localStorage.getItem(cacheKey);
        if (cached) setConversations(JSON.parse(cached) as ConversationItem[]);
      } catch {
        /* cache invalido */
      }
    }
    const res = await fetch(`/api/conversations${qs ? `?${qs}` : ""}`);
    if (res.ok) {
      const data = (await res.json()) as ConversationItem[];
      setConversations(data);
      try {
        localStorage.setItem(cacheKey, JSON.stringify(data));
      } catch {
        /* sem espaco */
      }
      firstLoadedRef.current = true;
    }
    setListLoading(false);
  }, [statusFilter, debouncedQuery]);

  const loadDetail = useCallback(async (id: string, opts?: { cache?: boolean }) => {
    setRepliesOpen(false);
    setEditingName(false);
    setReplyTo(null);
    if (opts?.cache) {
      try {
        const cached = localStorage.getItem(`atende_detail_cache:${id}`);
        if (cached) setSelected(JSON.parse(cached) as ConversationDetail);
      } catch {
        /* cache invalido */
      }
    }
    const res = await fetch(`/api/conversations/${id}`);
    if (res.ok) {
      const data = (await res.json()) as ConversationDetail;
      setSelected(data);
      try {
        localStorage.setItem(`atende_detail_cache:${id}`, JSON.stringify(data));
      } catch {
        /* sem espaco */
      }
    } else if (res.status === 404) {
      try {
        localStorage.removeItem(`atende_detail_cache:${id}`);
      } catch {
        /* ignora */
      }
      setSelected(null);
    } else if (!opts?.cache) {
      setSelected(null);
    }
  }, []);

  const loadOlderMessages = useCallback(async () => {
    if (!selected?.hasMore || !selected.nextCursor || loadingOlder) return;
    const convId = selected.conversation.id;
    const el = scrollRef.current;
    const prevScrollHeight = el?.scrollHeight ?? 0;
    const prevScrollTop = el?.scrollTop ?? 0;
    setLoadingOlder(true);
    try {
      const res = await fetch(
        `/api/conversations/${convId}?before=${encodeURIComponent(selected.nextCursor)}&limit=100`
      );
      if (!res.ok) {
        showToast("Não foi possível carregar mensagens anteriores.", "erro");
        return;
      }
      const data = (await res.json()) as {
        messages: MessageItem[];
        hasMore: boolean;
        nextCursor: string | null;
      };
      prependingRef.current = true;
      stickBottomRef.current = false;
      setSelected((prev) => {
        if (!prev || prev.conversation.id !== convId) return prev;
        const existingIds = new Set(prev.messages.map((m) => m.id));
        const older = data.messages.filter((m) => !existingIds.has(m.id));
        return {
          ...prev,
          messages: [...older, ...prev.messages],
          hasMore: data.hasMore,
          nextCursor: data.nextCursor,
        };
      });
      requestAnimationFrame(() => {
        const container = scrollRef.current;
        if (container) {
          container.scrollTop = container.scrollHeight - prevScrollHeight + prevScrollTop;
        }
        prependingRef.current = false;
      });
    } finally {
      setLoadingOlder(false);
    }
  }, [selected, loadingOlder]);

  useEffect(() => {
    void loadList({ cache: true });
  }, [loadList]);

  useInboxRealtime({
    selectedIdRef,
    muted,
    soundName,
    setSelected,
    setConversations,
    loadList,
    loadDetail,
  });

  useEffect(() => {
    const conv = selected?.conversation;
    if (!conv || !conv.contactIsGroup) {
      setGroupInfo(null);
      setMembersLoading(false);
      setMembersOpen(false);
      return;
    }
    const controller = new AbortController();
    setMembersLoading(true);
    void fetch(`/api/conversations/${conv.id}/members`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: GroupInfo | null) => {
        if (!controller.signal.aborted && data) setGroupInfo(data);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setMembersLoading(false);
      });
    return () => controller.abort();
  }, [selected?.conversation.id, selected?.conversation.contactIsGroup]);

  const refreshMembers = useCallback(async () => {
    const conv = selected?.conversation;
    if (!conv || !conv.contactIsGroup) return;
    setMembersLoading(true);
    try {
      const res = await fetch(`/api/conversations/${conv.id}/members?refresh=1`);
      if (res.ok) {
        setGroupInfo((await res.json()) as GroupInfo);
      } else {
        showToast("Não foi possível atualizar os membros do grupo.", "erro");
      }
    } finally {
      setMembersLoading(false);
    }
  }, [selected?.conversation]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    stickBottomRef.current = nearBottom;
    setShowScrollBottom(!nearBottom);
  }, []);

  function scrollToBottom(smooth = true) {
    stickBottomRef.current = true;
    setShowScrollBottom(false);
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: (smooth ? "smooth" : "instant") as ScrollBehavior,
    });
  }

  useEffect(() => {
    return () => {
      pendingFilesRef.current.forEach((p) => {
        if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
      });
    };
  }, []);

  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [draft, selected?.conversation.id]);

  function clearPendingFiles() {
    setPendingFiles((prev) => {
      prev.forEach((p) => {
        if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
      });
      return [];
    });
  }

  function removePendingFile(id: string) {
    setPendingFiles((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  }

  function stageFiles(fileList: FileList | File[]) {
    const arr = Array.from(fileList);
    if (arr.length === 0) return;
    const valid: PendingFile[] = [];
    for (const f of arr) {
      if (f.size === 0) {
        showToast(`Arquivo vazio ignorado: ${f.name}`, "erro");
        continue;
      }
      if (f.size > 25 * 1024 * 1024) {
        showToast(`${f.name} excede o limite de 25 MB.`, "erro");
        continue;
      }
      valid.push({
        id: crypto.randomUUID(),
        file: f,
        previewUrl: f.type.startsWith("image/") ? URL.createObjectURL(f) : null,
      });
    }
    if (valid.length > 0) {
      setNoteMode(false);
      setPendingFiles((prev) => [...prev, ...valid]);
      setTimeout(() => composerRef.current?.focus(), 0);
    }
  }

  useEffect(() => {
    stickBottomRef.current = true;
    setShowScrollBottom(false);
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [selected?.conversation.id]);

  useEffect(() => {
    if (!selected || prependingRef.current) return;
    if (stickBottomRef.current) {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    }
  }, [selected?.messages.length]);

  const c = selected?.conversation;
  const canSend = Boolean(c && c.status !== "CLOSED");
  const canCompose = Boolean(c && (canSend || noteMode));

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    if (!selected || !canCompose) return;
    if (!noteMode && pendingFiles.length > 0) {
      await sendPendingFiles();
      return;
    }
    const text = draft.trim();
    if (!text) return;
    const convId = selected.conversation.id;
    const conv = selected.conversation;
    const isInternal = noteMode;
    const prefix = !isInternal && conv.prefixAgent && me?.name ? `[${me.name}]\n` : "";
    const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const temp: MessageItem = {
      id: tempId,
      direction: "OUTGOING",
      content: `${prefix}${text}`,
      createdAt: new Date().toISOString(),
      status: "SENT",
      pending: true,
      isInternal,
      senderName: me?.name ?? (isInternal ? "Você" : null),
      sentByUserId: me?.id ?? null,
      quotedSnippet: !isInternal ? replyTo?.snippet : undefined,
      quotedSenderName: !isInternal ? replyTo?.name : undefined,
      quotedMessageId: !isInternal ? replyTo?.id ?? null : null,
      quotedExternalId: !isInternal ? replyTo?.externalId ?? null : null,
    };
    setSelected((prev) =>
      prev && prev.conversation.id === convId
        ? { ...prev, messages: [...prev.messages, temp] }
        : prev
    );
    setDraft("");
    delete draftsRef.current[convId];
    const reply = isInternal ? null : replyTo;
    const mentionsToSend = isInternal ? [] : pendingMentions;
    if (!isInternal) {
      setReplyTo(null);
      setPendingMentions([]);
    }
    setSending(true);
    try {
      const res = await fetch(`/api/conversations/${convId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: text,
          isInternal,
          replyName: reply?.name ?? null,
          replySnippet: reply?.snippet ?? null,
          replyToMessageId: reply?.id ?? null,
          ...(conv.contactIsGroup && mentionsToSend.length > 0
            ? { mentions: mentionsToSend }
            : {}),
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { message: MessageItem };
        setSelected((prev) => {
          if (!prev || prev.conversation.id !== convId) return prev;
          const withoutTemp = prev.messages.filter((m) => m.id !== tempId);
          if (withoutTemp.some((m) => m.id === data.message.id)) {
            return { ...prev, messages: withoutTemp };
          }
          return { ...prev, messages: [...withoutTemp, data.message] };
        });
        if (!isInternal) void loadList();
      } else {
        setSelected((prev) =>
          prev && prev.conversation.id === convId
            ? { ...prev, messages: prev.messages.filter((m) => m.id !== tempId) }
            : prev
        );
        const data = await res.json().catch(() => null);
        showToast(data?.error ?? "Não foi possível enviar a mensagem.", "erro");
      }
    } catch {
      setSelected((prev) =>
        prev && prev.conversation.id === convId
          ? { ...prev, messages: prev.messages.filter((m) => m.id !== tempId) }
          : prev
      );
      showToast("Erro de conexão ao enviar.", "erro");
    } finally {
      setSending(false);
    }
  }

  async function sendVoiceNote(file: File) {
    setRecording(false);
    if (!selected || !canSend) return;
    const convId = selected.conversation.id;
    const tempId = `tmp-voice-${Date.now()}`;
    setUploading(true);
    setSelected((prev) =>
      prev && prev.conversation.id === convId
        ? {
            ...prev,
            messages: [
              ...prev.messages,
              {
                id: tempId,
                direction: "OUTGOING",
                content: "",
                createdAt: new Date().toISOString(),
                status: "SENT",
                pending: true,
                senderName: me?.name ?? null,
                sentByUserId: me?.id ?? null,
                mediaType: file.type,
                fileName: file.name,
                mediaUrl: null,
              },
            ],
          }
        : prev
    );
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("ptt", "1");
      const res = await fetch(`/api/conversations/${convId}/media`, {
        method: "POST",
        body: form,
      });
      if (res.ok) {
        const data = (await res.json()) as { message: MessageItem };
        setSelected((prev) => {
          if (!prev || prev.conversation.id !== convId) return prev;
          const withoutTemp = prev.messages.filter((m) => m.id !== tempId);
          if (withoutTemp.some((m) => m.id === data.message.id)) {
            return { ...prev, messages: withoutTemp };
          }
          return { ...prev, messages: [...withoutTemp, data.message] };
        });
        void loadList();
      } else {
        setSelected((prev) =>
          prev && prev.conversation.id === convId
            ? { ...prev, messages: prev.messages.filter((m) => m.id !== tempId) }
            : prev
        );
        const data = await res.json().catch(() => null);
        showToast(data?.error ?? "Falha ao enviar áudio.", "erro");
      }
    } catch {
      setSelected((prev) =>
        prev && prev.conversation.id === convId
          ? { ...prev, messages: prev.messages.filter((m) => m.id !== tempId) }
          : prev
      );
      showToast("Erro de conexão ao enviar áudio.", "erro");
    } finally {
      setUploading(false);
    }
  }

  async function saveTranscript(message: MessageItem, transcript: string) {
    if (!selected || !transcript.trim()) return;
    const convId = selected.conversation.id;
    const res = await fetch(`/api/conversations/${convId}/messages`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messageId: message.id, transcript }),
    });
    if (res.ok) {
      setSelected((prev) =>
        prev && prev.conversation.id === convId
          ? {
              ...prev,
              messages: prev.messages.map((m) =>
                m.id === message.id ? { ...m, transcript } : m
              ),
            }
          : prev
      );
    }
  }

  function openConversation(item: ConversationItem) {
    const prevId = selectedIdRef.current;
    if (prevId) {
      if (draftRef.current.trim()) draftsRef.current[prevId] = draftRef.current;
      else delete draftsRef.current[prevId];
    }
    setDraft(draftsRef.current[item.id] ?? "");
    setNoteMode(false);
    setRecording(false);
    setPendingMentions([]);
    setMentionDismissedKey(null);
    setGroupInfo(null);
    setMembersOpen(false);
    clearPendingFiles();
    setSelected(null);
    setOpeningId(item.id);
    setConversations((prev) =>
      prev.map((conv) => (conv.id === item.id ? { ...conv, unreadCount: 0 } : conv))
    );
    void fetch(`/api/conversations/${item.id}/read`, { method: "POST" }).catch(() => null);
    void loadDetail(item.id, { cache: true }).then(() => setOpeningId(null));
  }

  function startReply(message: MessageItem) {
    const name = message.direction === "OUTGOING" ? "Você" : message.senderName ?? "Contato";
    setNoteMode(false);
    setReplyTo({
      id: message.id,
      externalId: message.externalId ?? null,
      name,
      snippet: (message.content || message.fileName || "Mídia").slice(0, 120),
    });
    setTimeout(() => composerRef.current?.focus(), 0);
  }

  async function confirmDeleteForAll() {
    if (!selected || !deleteMessageTarget || deletingMessage) return;
    const convId = selected.conversation.id;
    const msgId = deleteMessageTarget.id;
    setDeletingMessage(true);
    try {
      const res = await fetch(
        `/api/conversations/${convId}/messages?messageId=${encodeURIComponent(msgId)}`,
        { method: "DELETE" }
      );
      if (res.ok) {
        setDeleteMessageTarget(null);
        showToast("Mensagem apagada para todos.", "sucesso");
        await loadDetail(convId);
        await loadList();
      } else {
        const data = await res.json().catch(() => null);
        showToast(data?.error ?? "Não foi possível apagar a mensagem.", "erro");
      }
    } finally {
      setDeletingMessage(false);
    }
  }

  async function startNewConversationForContact(conv: ConversationItem) {
    if (startingNewConv) return;
    setStartingNewConv(true);
    try {
      const res = await fetch("/api/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          whatsappNumberId: conv.whatsappNumberId,
          contactId: conv.contactId,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.id) {
        showToast(data?.error ?? "Não foi possível iniciar nova conversa.", "erro");
        return;
      }
      const created = data as ConversationItem & { reusedExisting?: boolean };
      if (statusFilter === "CLOSED") setStatusFilter("ALL");
      setConversations((prev) => [created, ...prev.filter((item) => item.id !== created.id)]);
      openConversation(created);
      showToast(
        created.reusedExisting
          ? "Conversa ativa já existente aberta."
          : "Nova conversa iniciada.",
        "sucesso"
      );
      setTimeout(() => composerRef.current?.focus(), 0);
    } catch {
      showToast("Erro de conexão ao iniciar conversa.", "erro");
    } finally {
      setStartingNewConv(false);
    }
  }

  async function act(action: "take" | "close" | "reopen") {
    if (!selected) return;
    const status = action === "close" ? "CLOSED" : "OPEN";
    const res = await fetch(`/api/conversations/${selected.conversation.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      await loadDetail(selected.conversation.id);
      await loadList();
    } else {
      const data = await res.json().catch(() => null);
      showToast(data?.error ?? "Não foi possível atualizar a conversa.", "erro");
    }
  }

  async function deleteConversation() {
    if (!selected || deletingConv) return;
    setDeletingConv(true);
    const id = selected.conversation.id;
    try {
      const res = await fetch(`/api/conversations/${id}`, { method: "DELETE" });
      if (res.ok) {
        try {
          localStorage.removeItem(`atende_detail_cache:${id}`);
        } catch {
          /* ignora */
        }
        setDeleteOpen(false);
        setSelected(null);
        setDetailsOpen(false);
        showToast("Conversa excluída.", "sucesso");
        await loadList();
      } else {
        const data = await res.json().catch(() => null);
        showToast(data?.error ?? "Não foi possível excluir a conversa.", "erro");
      }
    } finally {
      setDeletingConv(false);
    }
  }

  async function assignTo(userId: string | null) {
    if (!selected) return;
    const res = await fetch(`/api/conversations/${selected.conversation.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assignedUserId: userId }),
    });
    if (res.ok) {
      await loadDetail(selected.conversation.id);
      await loadList();
    } else {
      showToast("Não foi possível transferir a conversa.", "erro");
    }
  }

  function handlePaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    if (!canSend || uploading || noteMode) return;
    const files = Array.from(e.clipboardData.files ?? []).filter(
      (f) => f.type.startsWith("image/") || f.type.startsWith("video/") || f.type.startsWith("audio/")
    );
    if (files.length > 0) {
      e.preventDefault();
      stageFiles(files);
    }
  }

  async function saveContactName(name: string | null) {
    if (!selected) return;
    const res = await fetch(`/api/contacts/${selected.conversation.contactId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (!res.ok) {
      showToast("Não foi possível salvar o nome do contato.", "erro");
      return;
    }
    setEditingName(false);
    await loadDetail(selected.conversation.id);
    await loadList();
  }

  async function applyContactTags(tags: TagItem[]) {
    if (!selected) return;
    const res = await fetch(`/api/contacts/${selected.conversation.contactId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tagIds: tags.map((t) => t.id) }),
    });
    if (!res.ok) {
      showToast("Não foi possível salvar as etiquetas do contato.", "erro");
      return;
    }
    await loadDetail(selected.conversation.id);
  }

  async function addContactTag(rawName: string) {
    const name = rawName.trim();
    if (!selected || !name) return;
    setTagInput("");
    let tag = tagOptions.find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (!tag) {
      if (me?.role !== "ADMIN") {
        showToast("Etiqueta inexistente. Peça a um administrador para criá-la.", "erro");
        return;
      }
      const res = await fetch("/api/tags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.id) {
        showToast(data?.error ?? "Não foi possível criar a etiqueta.", "erro");
        return;
      }
      tag = data as TagItem;
      setTagOptions((list) => [...list, tag!].sort((a, b) => a.name.localeCompare(b.name)));
    }
    const current = selected.conversation.contactTags ?? [];
    if (current.some((t) => t.id === tag.id)) return;
    setTagEditing(false);
    await applyContactTags([...current, tag]);
  }

  async function removeContactTag(tagId: string) {
    if (!selected) return;
    const current = selected.conversation.contactTags ?? [];
    await applyContactTags(current.filter((t) => t.id !== tagId));
  }

  async function reactToMessage(message: MessageItem, emoji: string) {
    if (!selected) return;
    const next = message.reaction === emoji ? "" : emoji;
    const res = await fetch(`/api/conversations/${selected.conversation.id}/react`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messageId: message.id, emoji: next }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      showToast(data?.error ?? "Não foi possível reagir.", "erro");
      return;
    }
    const upd = data as { id: string; reaction: string | null; reactionMine: boolean | null };
    setSelected((prev) =>
      prev
        ? {
            ...prev,
            messages: prev.messages.map((m) =>
              m.id === upd.id ? { ...m, reaction: upd.reaction, reactionMine: upd.reactionMine } : m
            ),
          }
        : prev
    );
  }

  async function moveToSector(sectorId: string | null) {
    if (!selected) return;
    setMovingSector(true);
    try {
      const res = await fetch(`/api/conversations/${selected.conversation.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sectorId }),
      });
      if (res.ok) {
        await loadDetail(selected.conversation.id);
        await loadList();
      } else {
        const data = await res.json().catch(() => null);
        showToast(data?.error ?? "Não foi possível mover a conversa de setor.", "erro");
      }
    } finally {
      setMovingSector(false);
    }
  }

  async function sendPendingFiles() {
    if (!selected || pendingFiles.length === 0) return;
    const convId = selected.conversation.id;
    const isGroupConv = selected.conversation.contactIsGroup;
    const items = [...pendingFiles];
    const caption = draft.trim();
    const mentionsToSend = pendingMentions;
    const groupKey = items.length > 1 ? crypto.randomUUID().slice(0, 8) : null;

    setUploading(true);
    clearPendingFiles();
    setDraft("");
    setPendingMentions([]);
    delete draftsRef.current[convId];

    let failed = false;
    try {
      for (let i = 0; i < items.length; i++) {
        const { file } = items[i];
        setSelected((prev) =>
          prev && prev.conversation.id === convId
            ? {
                ...prev,
                messages: [
                  ...prev.messages,
                  {
                    id: `tmp-${groupKey ?? "single"}-${i}`,
                    direction: "OUTGOING" as const,
                    content: i === 0 ? caption : "",
                    createdAt: new Date().toISOString(),
                    status: "SENT",
                    pending: true,
                    senderName: me?.name ?? null,
                    sentByUserId: me?.id ?? null,
                    mediaType: file.type,
                    fileName: file.name,
                    mediaUrl: null,
                    groupKey,
                  },
                ],
              }
            : prev
        );
        const form = new FormData();
        form.set("file", file);
        form.set("caption", i === 0 ? caption : "");
        if (i === 0 && caption && isGroupConv && mentionsToSend.length > 0) {
          form.set("mentions", JSON.stringify(mentionsToSend));
        }
        if (groupKey) form.set("groupKey", groupKey);

        const res = await fetch(`/api/conversations/${convId}/media`, {
          method: "POST",
          body: form,
        });
        if (!res.ok) {
          const data = await res.json().catch(() => null);
          showToast(data?.error ?? `Falha ao enviar ${file.name}.`, "erro");
          failed = true;
          break;
        }
      }
      await loadDetail(convId);
      await loadList();
      if (!failed && items.length > 1) {
        showToast(`${items.length} arquivos enviados.`, "sucesso");
      }
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  const slashMatch = !noteMode ? draft.match(/^\/([^\s\n]*)$/) : null;
  const slashQuery = slashMatch ? slashMatch[1].toLowerCase() : "";
  const isSlashOpen = Boolean(canSend && !noteMode && slashMatch);
  const showReplies = Boolean(canSend && !noteMode && (repliesOpen || isSlashOpen));
  const filteredQuickReplies = slashMatch
    ? quickReplies.filter(
        (r) =>
          r.shortcut.toLowerCase().includes(slashQuery) ||
          r.content.toLowerCase().includes(slashQuery)
      )
    : quickReplies;

  function applyQuickReply(r: Reply) {
    setDraft(r.content);
    setRepliesOpen(false);
    setReplyIndex(0);
    setTimeout(() => composerRef.current?.focus(), 0);
  }

  const mentionableMembers = useMemo(
    () => (groupInfo?.members ?? []).filter((m) => !m.isSelf),
    [groupInfo]
  );

  const mentionNames = useMemo(() => {
    const names = new Set<string>();
    for (const m of groupInfo?.members ?? []) {
      if (m.name) names.add(m.name);
    }
    for (const msg of selected?.messages ?? []) {
      if (msg.senderName) names.add(msg.senderName);
    }
    return [...names];
  }, [groupInfo, selected?.messages]);

  const mentionTrigger = useMemo(() => {
    if (!c?.contactIsGroup || !canSend || noteMode || isSlashOpen) return null;
    const before = draft.slice(0, cursorPos);
    const match = before.match(/(?:^|[\s(\["'])(@([^\n@]{0,40}))$/);
    if (!match) return null;
    const atToken = match[1];
    const rawQuery = match[2] ?? "";
    if (
      pendingMentions.some((m) =>
        rawQuery.toLowerCase().startsWith(`${m.displayName.toLowerCase()} `)
      )
    ) {
      return null;
    }
    const start = before.length - atToken.length;
    const key = `${start}:${rawQuery}`;
    if (mentionDismissedKey === key) return null;
    return { start, end: cursorPos, query: rawQuery, key };
  }, [c?.contactIsGroup, canSend, noteMode, isSlashOpen, draft, cursorPos, pendingMentions, mentionDismissedKey]);

  const filteredMentionMembers = useMemo(() => {
    if (!mentionTrigger) return [];
    const norm = (s: string) =>
      s
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
    const q = norm(mentionTrigger.query.trim());
    if (!q) return mentionableMembers.slice(0, 12);
    return mentionableMembers
      .filter((m) => {
        const nameHit = norm(m.name).includes(q);
        const phoneHit = m.phone ? m.phone.includes(q) : false;
        return nameHit || phoneHit;
      })
      .slice(0, 12);
  }, [mentionTrigger, mentionableMembers]);

  const showMentions = Boolean(
    mentionTrigger &&
      mentionableMembers.length > 0 &&
      !(filteredMentionMembers.length === 0 && mentionTrigger.query.includes(" "))
  );

  function insertMention(member: GroupMember, mode: "composer" | "append" = "composer") {
    const token = `@${member.name} `;
    let nextDraft = draft;
    let nextCursor = draft.length;

    if (mode === "composer" && mentionTrigger) {
      nextDraft = draft.slice(0, mentionTrigger.start) + token + draft.slice(mentionTrigger.end);
      nextCursor = mentionTrigger.start + token.length;
    } else {
      const pos = composerRef.current?.selectionStart ?? draft.length;
      const before = draft.slice(0, pos);
      const needsSpace = before.length > 0 && !/[\s\n]$/.test(before);
      const inserted = `${needsSpace ? " " : ""}${token}`;
      nextDraft = before + inserted + draft.slice(pos);
      nextCursor = before.length + inserted.length;
    }

    setDraft(nextDraft);
    setCursorPos(nextCursor);
    setMentionIndex(0);
    setMentionDismissedKey(null);
    setMembersOpen(false);
    setPendingMentions((prev) => {
      if (prev.some((p) => p.jid === member.jid && p.displayName === member.name)) return prev;
      return [...prev, { jid: member.jid, displayName: member.name }];
    });

    setTimeout(() => {
      const el = composerRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(nextCursor, nextCursor);
    }, 0);
  }

  const visibleConversations = conversations.filter((item) => {
    if (quickFilter === "MINE" && item.assignedUserId !== me?.id) return false;
    if (quickFilter === "UNASSIGNED" && item.assignedUserId !== null) return false;
    if (quickFilter === "UNREAD" && (item.unreadCount ?? 0) === 0) return false;
    if (tagFilter && !(item.contactTags ?? []).some((t) => t.id === tagFilter)) return false;
    return true;
  });

  return (
    <div className="grid h-[calc(100dvh-5.5rem)] min-h-0 min-w-0 grid-cols-1 grid-rows-[minmax(0,1fr)] gap-4 overflow-hidden sm:h-[calc(100dvh-6.5rem)] md:h-[calc(100dvh-4rem)] lg:grid-cols-[360px_minmax(0,1fr)]">
      <ConversationList
        hiddenOnMobile={Boolean(selected || openingId)}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        quickFilter={quickFilter}
        onQuickFilterChange={setQuickFilter}
        tagFilter={tagFilter}
        onTagFilterChange={setTagFilter}
        tagOptions={tagOptions}
        query={query}
        onQueryChange={setQuery}
        searchInputRef={searchInputRef}
        listLoading={listLoading}
        firstLoaded={firstLoadedRef.current}
        conversations={visibleConversations}
        selectedId={selected?.conversation.id ?? null}
        onSelect={openConversation}
        onNewConversation={() => setNewConvOpen(true)}
      />

      {/* ---- conversa aberta ---- */}
      <div
        onDragOver={(e) => {
          if (!canSend || uploading || noteMode) return;
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setDragActive(true);
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setDragActive(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          if (!canSend || uploading || noteMode) return;
          if (e.dataTransfer.files?.length) {
            stageFiles(e.dataTransfer.files);
          }
        }}
        className={`${
          !selected && !openingId ? "hidden lg:flex" : "flex"
        } relative min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm`}
      >
        {dragActive && canSend ? (
          <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center border-2 border-dashed border-sky-500 bg-sky-50/90 backdrop-blur-[1px]">
            <div className="rounded-lg bg-white px-5 py-3 text-center shadow-sm">
              <p className="text-sm font-semibold text-sky-700">Solte os arquivos aqui para anexar</p>
              <p className="text-xs text-slate-500">Eles serão agrupados antes do envio</p>
            </div>
          </div>
        ) : null}

        {!selected ? (
          openingId ? (
            <div className="flex flex-1 flex-col p-5">
              <div className="mb-5 flex items-center gap-3">
                <div className="h-8 w-8 rounded-full bg-slate-200" />
                <div className="h-3.5 w-40 rounded bg-slate-200" />
              </div>
              <div className="flex-1 animate-pulse space-y-3">
                <div className="ml-auto h-10 w-2/5 rounded-xl bg-slate-200" />
                <div className="mr-auto h-10 w-1/3 rounded-xl bg-slate-100" />
                <div className="ml-auto h-14 w-1/2 rounded-xl bg-slate-200" />
                <div className="mr-auto h-10 w-2/5 rounded-xl bg-slate-100" />
                <div className="ml-auto h-10 w-1/4 rounded-xl bg-slate-200" />
              </div>
            </div>
          ) : (
            <div className="chat-wallpaper flex flex-1 flex-col items-center justify-center p-6 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-200 bg-white text-sky-600 shadow-sm">
                <MessageSquareText className="h-7 w-7" aria-hidden />
              </div>
              <p className="mt-4 text-sm font-semibold text-slate-800">Nenhuma conversa aberta</p>
              <p className="mt-1 max-w-xs text-xs text-slate-500">
                Selecione um atendimento na lista à esquerda, inicie uma nova conversa ou use Ctrl+K para buscar.
              </p>
            </div>
          )
        ) : (
          <>
            {/* cabecalho */}
            <div className="flex shrink-0 min-w-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2.5 sm:flex-nowrap sm:gap-3 sm:px-4">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelected(null);
                    setDetailsOpen(false);
                  }}
                  title="Voltar para a lista"
                  className="shrink-0 rounded-lg border border-slate-200 p-1.5 text-slate-600 transition-colors hover:bg-slate-50 lg:hidden"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden />
                </button>
                <ContactAvatar
                  name={c?.contactName || c?.contactPhone || "?"}
                  isGroup={c?.contactIsGroup}
                  size="sm"
                />
                <div className="min-w-0">
                  <p className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-slate-900">
                    <span className="truncate">{c?.contactName || c?.contactPhone}</span>
                    {c?.contactIsGroup ? (
                      <span className="shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-700">
                        Grupo
                      </span>
                    ) : null}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {c?.contactIsGroup
                      ? groupInfo
                        ? `${groupInfo.size} ${groupInfo.size === 1 ? "membro" : "membros"}`
                        : "grupo"
                      : formatPhone(c?.contactPhone ?? "")}{" "}
                    · {c?.numberLabel}
                    {c?.sectorName ? ` · ${c.sectorName}` : ""}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                <select
                  value={c?.assignedUserId ?? ""}
                  onChange={(e) => void assignTo(e.target.value || null)}
                  disabled={c?.status === "CLOSED"}
                  className="hidden rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700 transition-colors focus:border-sky-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400 sm:block"
                  title="Transferir para atendente"
                >
                  <option value="">Sem atendente</option>
                  {usersList.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
                {c?.status === "PENDING" && (
                  <Button variant="whatsapp" size="sm" onClick={() => void act("take")}>
                    <Play className="h-3.5 w-3.5" aria-hidden />
                    <span>Iniciar</span>
                  </Button>
                )}
                {c?.status === "OPEN" && (
                  <Button variant="outline" size="sm" onClick={() => void act("close")}>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden />
                    <span>Encerrar</span>
                  </Button>
                )}
                {c?.status === "CLOSED" && (
                  <>
                    <Button
                      variant="whatsapp"
                      size="sm"
                      disabled={startingNewConv}
                      onClick={() => void startNewConversationForContact(c)}
                      title="Iniciar uma nova conversa mantendo este histórico encerrado"
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden />
                      <span>{startingNewConv ? "Iniciando..." : "Nova conversa"}</span>
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => void act("reopen")}>
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                      <span>Reabrir</span>
                    </Button>
                  </>
                )}
                {c?.contactIsGroup && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setMembersOpen(true)}
                    title="Ver membros do grupo"
                  >
                    <Users className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span className="hidden sm:inline">Membros</span>
                    {groupInfo ? (
                      <span className="rounded-full bg-slate-200 px-1.5 text-[10px] text-slate-700">
                        {groupInfo.size}
                      </span>
                    ) : null}
                  </Button>
                )}
                <Button
                  variant={detailsOpen ? "secondary" : "outline"}
                  size="sm"
                  onClick={() => setDetailsOpen((o) => !o)}
                  title="Detalhes, setor e etiquetas"
                  className={detailsOpen ? "border border-sky-300 bg-sky-50 text-sky-700" : ""}
                >
                  <PanelRight className="h-3.5 w-3.5" aria-hidden />
                  <span className="hidden sm:inline">Detalhes</span>
                  {(c?.contactTags?.length ?? 0) > 0 ? (
                    <span className="rounded-full bg-slate-200 px-1.5 text-[10px] text-slate-700">
                      {c?.contactTags?.length}
                    </span>
                  ) : null}
                </Button>
              </div>
            </div>

            {c?.status === "PENDING" && (
              <div className="flex items-center justify-between border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-xs text-amber-800">
                <span>Conversa pendente — aguardando atendimento.</span>
                <button
                  type="button"
                  onClick={() => void act("take")}
                  className="font-semibold text-emerald-700 hover:underline"
                >
                  Assumir agora
                </button>
              </div>
            )}
            {c?.status === "CLOSED" && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-1.5 text-xs text-slate-600">
                <span>Conversa encerrada — inicie uma nova para manter este histórico fechado.</span>
                <button
                  type="button"
                  disabled={startingNewConv}
                  onClick={() => void startNewConversationForContact(c)}
                  className="font-semibold text-sky-700 hover:underline disabled:opacity-50"
                >
                  Iniciar nova conversa
                </button>
              </div>
            )}

            <div className="relative flex min-h-0 flex-1 overflow-hidden">
              <div className="relative flex min-w-0 flex-1 flex-col">
                <div
                  ref={scrollRef}
                  onScroll={handleScroll}
                  className="chat-wallpaper chat-scroll min-w-0 flex-1 space-y-2 overflow-x-hidden overflow-y-auto p-4 sm:p-5"
                >
                  {selected.hasMore ? (
                    <div className="mb-3 flex justify-center">
                      <button
                        type="button"
                        disabled={loadingOlder}
                        onClick={() => void loadOlderMessages()}
                        className="rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-sky-700 shadow-sm transition-colors hover:bg-sky-50 disabled:opacity-50"
                      >
                        {loadingOlder ? "Carregando..." : "Carregar mensagens anteriores"}
                      </button>
                    </div>
                  ) : null}
                  <MessageList
                    messages={selected.messages}
                    events={selected.events}
                    mentionNames={mentionNames}
                    onReact={reactToMessage}
                    onOpenImage={setViewerSrc}
                    onDelete={(m) => setDeleteMessageTarget(m)}
                    onReply={startReply}
                    onSaveTranscript={(m, text) => void saveTranscript(m, text)}
                    onQuoteNotFound={() =>
                      showToast("Mensagem citada não encontrada no histórico carregado.", "info")
                    }
                  />
                  <div ref={bottomRef} />
                </div>
                {showScrollBottom && (
                  <button
                    type="button"
                    onClick={() => scrollToBottom(true)}
                    title="Ir para o fim da conversa"
                    className="absolute bottom-3 right-4 z-10 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/90 px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-md backdrop-blur transition-colors hover:bg-slate-50"
                  >
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden />
                    Ir para o fim
                  </button>
                )}
              </div>

              {detailsOpen && c && (
                <ConversationDetailsDrawer
                  conversation={c}
                  me={me}
                  usersList={usersList}
                  sectorsList={sectorsList}
                  movingSector={movingSector}
                  editingName={editingName}
                  setEditingName={setEditingName}
                  nameDraft={nameDraft}
                  setNameDraft={setNameDraft}
                  onSaveContactName={(name) => void saveContactName(name)}
                  onAssignTo={(uid) => void assignTo(uid)}
                  onMoveToSector={(sid) => void moveToSector(sid)}
                  tagOptions={tagOptions}
                  tagInput={tagInput}
                  setTagInput={setTagInput}
                  tagEditing={tagEditing}
                  setTagEditing={setTagEditing}
                  onAddTag={(raw) => void addContactTag(raw)}
                  onRemoveTag={(tid) => void removeContactTag(tid)}
                  groupInfo={groupInfo}
                  membersLoading={membersLoading}
                  onOpenMembers={() => setMembersOpen(true)}
                  onOpenDelete={() => setDeleteOpen(true)}
                />
              )}
            </div>

            {/* Composer */}
            <div className="relative border-t border-slate-100 bg-white">
              {noteMode ? (
                <div className="chat-composer-internal mx-3 mt-2 flex items-center justify-between rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    Modo nota interna — visível somente para a equipe
                  </span>
                  <button
                    type="button"
                    onClick={() => setNoteMode(false)}
                    className="font-semibold underline hover:opacity-80"
                  >
                    Voltar ao WhatsApp
                  </button>
                </div>
              ) : null}

              {replyTo && canSend && !noteMode ? (
                <div className="chat-quote mx-3 mt-2 flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-sky-700">↩ {replyTo.name}</p>
                    <p className="truncate text-xs text-slate-600">{replyTo.snippet}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    title="Cancelar resposta"
                    className="ml-2 shrink-0 text-sm text-slate-500 hover:text-rose-600"
                  >
                    <IconX className="inline h-3.5 w-3.5" />
                  </button>
                </div>
              ) : null}

              {pendingFiles.length > 0 && canSend && !noteMode ? (
                <div className="mx-3 mt-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-600">
                      {pendingFiles.length}{" "}
                      {pendingFiles.length === 1 ? "arquivo selecionado" : "arquivos agrupados"}
                    </span>
                    <button
                      type="button"
                      onClick={clearPendingFiles}
                      className="text-xs text-slate-500 hover:text-rose-600"
                    >
                      Limpar tudo
                    </button>
                  </div>
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {pendingFiles.map((item) => (
                      <div
                        key={item.id}
                        className="relative shrink-0 overflow-hidden rounded-md border border-slate-200 bg-white"
                      >
                        {item.previewUrl ? (
                          <img
                            src={item.previewUrl}
                            alt={item.file.name}
                            className="h-16 w-16 object-cover"
                          />
                        ) : (
                          <div className="flex h-16 w-36 flex-col justify-center px-2.5">
                            <p className="truncate text-xs font-medium text-slate-700">
                              {item.file.name}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {(item.file.size / 1024).toFixed(0)} KB
                            </p>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => removePendingFile(item.id)}
                          title="Remover arquivo"
                          className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/65 text-white hover:bg-rose-600"
                        >
                          <IconX className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      title="Adicionar mais arquivos"
                      className="flex h-16 w-14 shrink-0 items-center justify-center rounded-md border border-dashed border-slate-300 text-lg font-medium text-slate-500 hover:border-sky-400 hover:text-sky-600"
                    >
                      +
                    </button>
                  </div>
                </div>
              ) : null}

              {showMentions ? (
                <MentionPopover
                  members={filteredMentionMembers}
                  activeIndex={mentionIndex}
                  onSelect={(m) => insertMention(m, "composer")}
                  onHover={setMentionIndex}
                />
              ) : null}

              {showReplies ? (
                <div className="absolute bottom-full left-3 right-3 z-20 mb-2 max-h-[40vh] max-w-md overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                  {filteredQuickReplies.length === 0 ? (
                    <p className="p-3 text-xs text-slate-500">
                      {slashMatch
                        ? "Nenhuma resposta rápida encontrada."
                        : "Nenhuma resposta rápida disponível."}
                    </p>
                  ) : (
                    filteredQuickReplies.map((r, idx) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => applyQuickReply(r)}
                        onMouseEnter={() => setReplyIndex(idx)}
                        className={`block w-full border-b border-slate-100 px-3 py-2 text-left last:border-b-0 ${
                          idx === Math.min(replyIndex, filteredQuickReplies.length - 1)
                            ? "bg-sky-50"
                            : "hover:bg-slate-50"
                        }`}
                      >
                        <span className="font-mono text-xs font-semibold text-sky-700">
                          {r.shortcut}
                        </span>
                        <span className="ml-2 text-xs text-slate-500">{r.sectorName ?? "todos"}</span>
                        <p className="truncate text-xs text-slate-600">{r.content}</p>
                      </button>
                    ))
                  )}
                </div>
              ) : null}

              {recording && canSend && !noteMode ? (
                <VoiceRecorder
                  onCancel={() => setRecording(false)}
                  onRecorded={(file) => void sendVoiceNote(file)}
                />
              ) : (
                <form onSubmit={send} className="flex items-end gap-2 p-2.5 sm:p-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    accept="image/*,video/*,audio/*,.pdf,.txt,.csv,.zip,.doc,.docx,.xls,.xlsx"
                    onChange={(e) => {
                      if (e.target.files?.length) stageFiles(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  <div
                    className={`flex flex-1 items-end gap-1.5 rounded-2xl border px-2 py-1.5 transition-colors focus-within:ring-2 ${
                      noteMode
                        ? "chat-composer-internal border-amber-300 bg-amber-50 focus-within:border-amber-500 focus-within:ring-amber-500/20"
                        : "border-slate-200 bg-slate-50 focus-within:border-sky-500 focus-within:ring-sky-500/20"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setNoteMode((m) => !m);
                        setRecording(false);
                        setRepliesOpen(false);
                        setTimeout(() => composerRef.current?.focus(), 0);
                      }}
                      title={noteMode ? "Voltar ao modo WhatsApp" : "Escrever nota interna"}
                      aria-pressed={noteMode}
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors ${
                        noteMode
                          ? "bg-amber-200 text-amber-900"
                          : "text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                      }`}
                    >
                      <Lock className="h-4 w-4" aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={!canSend || uploading || noteMode}
                      title="Anexar imagem, documento, áudio ou vídeo (até 25 MB)"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-200 hover:text-slate-900 disabled:opacity-50"
                    >
                      <IconPaperclip className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReplyIndex(0);
                        setRepliesOpen((o) => !o);
                      }}
                      disabled={!canSend || noteMode}
                      title="Respostas rápidas (ou digite /)"
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors disabled:opacity-50 ${
                        showReplies
                          ? "bg-sky-100 text-sky-700"
                          : "text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                      }`}
                    >
                      <IconBolt className="h-4 w-4" />
                    </button>
                    <textarea
                      ref={composerRef}
                      rows={1}
                      value={draft}
                      onChange={(e) => {
                        setDraft(e.target.value);
                        setCursorPos(e.target.selectionStart ?? e.target.value.length);
                        setMentionIndex(0);
                        setMentionDismissedKey(null);
                        setReplyIndex(0);
                      }}
                      onClick={(e) => {
                        setCursorPos(e.currentTarget.selectionStart ?? draft.length);
                      }}
                      onSelect={(e) => {
                        setCursorPos(e.currentTarget.selectionStart ?? draft.length);
                      }}
                      onPaste={handlePaste}
                      onKeyDown={(e) => {
                        if (showMentions && filteredMentionMembers.length > 0) {
                          if (e.key === "ArrowDown") {
                            e.preventDefault();
                            setMentionIndex((i) => (i + 1) % filteredMentionMembers.length);
                            return;
                          }
                          if (e.key === "ArrowUp") {
                            e.preventDefault();
                            setMentionIndex(
                              (i) =>
                                (i - 1 + filteredMentionMembers.length) %
                                filteredMentionMembers.length
                            );
                            return;
                          }
                          if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
                            e.preventDefault();
                            const chosen =
                              filteredMentionMembers[
                                Math.min(mentionIndex, filteredMentionMembers.length - 1)
                              ];
                            if (chosen) insertMention(chosen, "composer");
                            return;
                          }
                        }
                        if (showMentions && e.key === "Escape") {
                          e.preventDefault();
                          if (mentionTrigger) setMentionDismissedKey(mentionTrigger.key);
                          return;
                        }
                        if (showReplies && filteredQuickReplies.length > 0) {
                          if (e.key === "ArrowDown") {
                            e.preventDefault();
                            setReplyIndex((i) => (i + 1) % filteredQuickReplies.length);
                            return;
                          }
                          if (e.key === "ArrowUp") {
                            e.preventDefault();
                            setReplyIndex(
                              (i) =>
                                (i - 1 + filteredQuickReplies.length) %
                                filteredQuickReplies.length
                            );
                            return;
                          }
                          if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
                            e.preventDefault();
                            const chosen =
                              filteredQuickReplies[
                                Math.min(replyIndex, filteredQuickReplies.length - 1)
                              ];
                            if (chosen) applyQuickReply(chosen);
                            return;
                          }
                        }
                        if (e.key === "Escape") {
                          if (repliesOpen) {
                            e.preventDefault();
                            setRepliesOpen(false);
                            return;
                          }
                          if (replyTo) {
                            e.preventDefault();
                            setReplyTo(null);
                            return;
                          }
                        }
                        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          void send();
                        }
                      }}
                      placeholder={
                        noteMode
                          ? "Escreva uma nota interna para a equipe..."
                          : !canSend
                            ? "Conversa encerrada (ative o cadeado para nota interna)"
                            : pendingFiles.length > 0
                              ? "Adicione uma legenda (opcional) e pressione Enter..."
                              : c?.contactIsGroup
                                ? "Escreva a mensagem (@ para mencionar, / para rápidas)..."
                                : "Escreva a mensagem (Shift+Enter quebra linha, / para rápidas)..."
                      }
                      disabled={!canCompose || uploading}
                      className="max-h-[140px] min-h-[32px] flex-1 resize-none overflow-y-auto border-0 bg-transparent px-1.5 py-1.5 text-sm leading-snug focus:outline-none disabled:opacity-50"
                    />
                  </div>
                  {!noteMode && canSend && !draft.trim() && pendingFiles.length === 0 ? (
                    <Button
                      type="button"
                      variant="whatsapp"
                      disabled={uploading || sending}
                      onClick={() => setRecording(true)}
                      className="h-11 rounded-2xl px-4 shadow-sm"
                      title="Gravar mensagem de voz"
                      aria-label="Gravar mensagem de voz"
                    >
                      <Mic className="h-4 w-4" aria-hidden />
                      <span className="hidden sm:inline">Gravar</span>
                    </Button>
                  ) : (
                    <Button
                      type="submit"
                      variant={noteMode ? "default" : "whatsapp"}
                      disabled={
                        !canCompose ||
                        uploading ||
                        sending ||
                        (!draft.trim() && (noteMode || pendingFiles.length === 0))
                      }
                      className={`h-11 rounded-2xl px-4 shadow-sm ${
                        noteMode ? "bg-amber-600 text-white hover:bg-amber-700" : ""
                      }`}
                      title={noteMode ? "Salvar nota interna (Enter)" : "Enviar mensagem (Enter)"}
                    >
                      {noteMode ? (
                        <Lock className="h-4 w-4" aria-hidden />
                      ) : (
                        <Send className="h-4 w-4" aria-hidden />
                      )}
                      <span className="hidden sm:inline">
                        {noteMode ? "Salvar nota" : uploading ? "Enviando..." : "Enviar"}
                      </span>
                    </Button>
                  )}
                </form>
              )}
            </div>
          </>
        )}
      </div>

      {/* modal de confirmacao para excluir conversa */}
      <Modal
        open={deleteOpen}
        onClose={() => {
          if (!deletingConv) setDeleteOpen(false);
        }}
        title="Excluir conversa"
      >
        <p className="text-sm text-slate-600">
          Deseja excluir a conversa com{" "}
          <strong className="font-semibold text-slate-900">
            {c?.contactName || c?.contactPhone}
          </strong>{" "}
          e todo o histórico de mensagens? Esta ação não pode ser desfeita.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={deletingConv}
            onClick={() => setDeleteOpen(false)}
            className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={deletingConv}
            onClick={() => void deleteConversation()}
            className="rounded-md bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
          >
            {deletingConv ? "Excluindo..." : "Excluir conversa"}
          </button>
        </div>
      </Modal>

      {/* modal de confirmacao para apagar mensagem para todos */}
      <Modal
        open={Boolean(deleteMessageTarget)}
        onClose={() => {
          if (!deletingMessage) setDeleteMessageTarget(null);
        }}
        title="Apagar mensagem"
      >
        <p className="text-sm text-slate-600">
          Deseja apagar esta mensagem para todos no WhatsApp?
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={deletingMessage}
            onClick={() => setDeleteMessageTarget(null)}
            className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={deletingMessage}
            onClick={() => void confirmDeleteForAll()}
            className="rounded-md bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
          >
            {deletingMessage ? "Apagando..." : "Apagar para todos"}
          </button>
        </div>
      </Modal>

      <NewConversationModal
        open={newConvOpen}
        onClose={() => setNewConvOpen(false)}
        numbers={numbersList}
        onCreated={(conv) => {
          if (statusFilter === "CLOSED") setStatusFilter("ALL");
          setConversations((prev) => [conv, ...prev.filter((item) => item.id !== conv.id)]);
          openConversation(conv);
          setTimeout(() => composerRef.current?.focus(), 0);
        }}
      />

      <GroupMembersModal
        open={membersOpen}
        onClose={() => setMembersOpen(false)}
        groupName={c?.contactName || c?.contactPhone || ""}
        groupInfo={groupInfo}
        loading={membersLoading}
        canMention={Boolean(c?.contactIsGroup && canSend)}
        onRefresh={() => void refreshMembers()}
        onMention={(m) => insertMention(m, "append")}
      />

      {viewerSrc ? <ImageViewer src={viewerSrc} onClose={() => setViewerSrc(null)} /> : null}
    </div>
  );
}
