"use client";

import { useEffect, useRef } from "react";
import { playSound, type SoundName } from "@/components/notif-sound";
import type { MessageItem } from "../components/MessageBubble";
import type { ConversationDetail, ConversationItem, Status } from "../types";

const RAW_MENTION_RE = /(?<![\w.+-])@\d{10,20}(?!\d)/;

function previewFromMessage(msg: MessageItem, isGroup: boolean): string {
  const body =
    msg.content ||
    (() => {
      const t = msg.mediaType ?? "";
      if (t === "image/webp" || t === "video/webp") return "📌 Figurinha";
      if (t.startsWith("image/")) return "📷 Foto";
      if (t.startsWith("video/")) return "🎥 Vídeo";
      if (t.startsWith("audio/")) return "🎵 Áudio";
      if (t) return `📄 ${msg.fileName || "Documento"}`;
      return "";
    })();
  if (msg.direction === "OUTGOING") return `Você: ${body}`;
  if (isGroup && msg.direction === "INCOMING") return `${msg.senderName ?? "Contato"}: ${body}`;
  return body;
}

export function useInboxRealtime({
  selectedIdRef,
  muted,
  soundName,
  setSelected,
  setConversations,
  loadList,
  loadDetail,
}: {
  selectedIdRef: React.MutableRefObject<string | null>;
  muted: boolean;
  soundName: string;
  setSelected: React.Dispatch<React.SetStateAction<ConversationDetail | null>>;
  setConversations: React.Dispatch<React.SetStateAction<ConversationItem[]>>;
  loadList: (opts?: { cache?: boolean }) => Promise<void>;
  loadDetail: (id: string, opts?: { cache?: boolean }) => Promise<void>;
}) {
  const refs = useRef({
    muted,
    soundName,
    loadList,
    loadDetail,
    setSelected,
    setConversations,
  });
  refs.current = {
    muted,
    soundName,
    loadList,
    loadDetail,
    setSelected,
    setConversations,
  };

  useEffect(() => {
    const source = new EventSource("/api/realtime");
    let listRefreshTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleListRefresh = (delayMs = 250) => {
      if (listRefreshTimer) clearTimeout(listRefreshTimer);
      listRefreshTimer = setTimeout(() => {
        listRefreshTimer = null;
        void refs.current.loadList();
      }, delayMs);
    };

    source.onmessage = (event) => {
      try {
        const evt = JSON.parse(event.data) as {
          type: string;
          conversationId?: string;
          status?: string;
          message?: Record<string, unknown>;
        };

        if (evt.type === "message:new" && typeof evt.conversationId === "string" && evt.message) {
          const convId = evt.conversationId;
          const incoming = evt.message as MessageItem & { conversationStatus?: Status };
          const isOpenConv = convId === selectedIdRef.current;

          if (isOpenConv) {
            if (incoming.id) {
              let needsGroupReload = false;
              refs.current.setSelected((prev) => {
                if (!prev || prev.conversation.id !== convId) return prev;
                if (
                  prev.conversation.contactIsGroup &&
                  incoming.content &&
                  RAW_MENTION_RE.test(incoming.content)
                ) {
                  needsGroupReload = true;
                }
                if (prev.messages.some((m) => m.id === incoming.id)) {
                  return prev;
                }
                // remove bolha otimista equivalente se existir
                const cleaned = prev.messages.filter((m) => {
                  if (!m.pending) return true;
                  if (incoming.isInternal && m.isInternal && m.content === incoming.content) return false;
                  if (!incoming.isInternal && !m.isInternal && m.direction === incoming.direction && m.content === incoming.content && !incoming.mediaUrl && !m.mediaUrl) {
                    return false;
                  }
                  if (incoming.mediaUrl && m.pending && m.mediaType === incoming.mediaType && m.fileName === incoming.fileName) {
                    return false;
                  }
                  return true;
                });
                return {
                  ...prev,
                  conversation: incoming.conversationStatus
                    ? { ...prev.conversation, status: incoming.conversationStatus }
                    : prev.conversation,
                  messages: [...cleaned, incoming],
                };
              });

              if (needsGroupReload) {
                void refs.current.loadDetail(convId);
              }
            } else {
              void refs.current.loadDetail(convId);
            }

            if (!incoming.isInternal && incoming.direction === "INCOMING") {
              void fetch(`/api/conversations/${convId}/read`, { method: "POST" }).catch(() => null);
            }
          }

          // Atualiza a lista localmente quando a conversa ja esta presente
          if (!incoming.isInternal) {
            let foundInList = false;
            refs.current.setConversations((prev) => {
              const idx = prev.findIndex((c) => c.id === convId);
              if (idx === -1) return prev;
              foundInList = true;
              const current = prev[idx];
              const nextItem: ConversationItem = {
                ...current,
                status: incoming.conversationStatus ?? current.status,
                lastMessage: previewFromMessage(incoming, current.contactIsGroup) || current.lastMessage,
                lastMessageAt: incoming.createdAt ?? new Date().toISOString(),
                unreadCount:
                  !isOpenConv && incoming.direction === "INCOMING"
                    ? (current.unreadCount ?? 0) + 1
                    : current.unreadCount ?? 0,
              };
              const rest = prev.filter((_, i) => i !== idx);
              return [nextItem, ...rest];
            });

            if (!foundInList) {
              scheduleListRefresh(150);
            }
          }

          if (
            !refs.current.muted &&
            !incoming.isInternal &&
            incoming.direction === "INCOMING" &&
            !isOpenConv
          ) {
            playSound(refs.current.soundName as SoundName);
          }
        }

        if (evt.type === "message:update" && typeof evt.conversationId === "string" && evt.message) {
          const upd = evt.message as {
            id: string;
            reaction?: string | null;
            reactionMine?: boolean | null;
            status?: string;
            deleted?: boolean;
            transcript?: string | null;
          };
          refs.current.setSelected((prev) =>
            prev && prev.conversation.id === evt.conversationId
              ? {
                  ...prev,
                  messages: prev.messages.map((m) =>
                    m.id === upd.id
                      ? {
                          ...m,
                          reaction: upd.reaction !== undefined ? upd.reaction : m.reaction,
                          reactionMine:
                            upd.reactionMine !== undefined ? upd.reactionMine : m.reactionMine,
                          status: upd.status ?? m.status,
                          deleted: upd.deleted ?? m.deleted,
                          transcript:
                            upd.transcript !== undefined ? upd.transcript : m.transcript,
                        }
                      : m
                  ),
                }
              : prev
          );
        }

        if (evt.type === "conversation:read" && typeof evt.conversationId === "string") {
          refs.current.setConversations((prev) =>
            prev.map((c) => (c.id === evt.conversationId ? { ...c, unreadCount: 0 } : c))
          );
        }

        if (evt.type === "conversation:update") {
          scheduleListRefresh(250);
        }
      } catch {
        /* ignora eventos malformados */
      }
    };

    return () => {
      if (listRefreshTimer) clearTimeout(listRefreshTimer);
      source.close();
    };
  }, [selectedIdRef]);
}
