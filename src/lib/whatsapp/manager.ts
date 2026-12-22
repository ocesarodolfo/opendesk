import "server-only";
import { rm } from "node:fs/promises";
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  useMultiFileAuthState,
  makeCacheableSignalKeyStore,
  Browsers,
} from "@whiskeysockets/baileys";
import pino from "pino";
import { prisma } from "@/lib/prisma";
import { emitRealtime } from "@/lib/realtime";
import { saveMediaFile } from "@/lib/media";
import { sendIncomingMessagePush } from "@/lib/push";
import type {
  GroupInfoDTO,
  GroupMemberDTO,
  GroupMetaLite,
  IncomingMedia,
  IncomingMessage,
  ManagedSession,
  NumberStatus,
  OutgoingMentionInput,
  QuotedSendInput,
} from "./types";
import {
  digitsOnly,
  formatPhoneDisplay,
  isHumanName,
  isLidJid,
  isPhoneJid,
  jidDigits,
  normalizeJid,
  RAW_MENTION_FIND_RE,
  RAW_MENTION_TEST_RE,
} from "./jid";
import {
  cachedContactLabel,
  getSelfDigits,
  recordContactInfo,
  sessionPath,
  sessions,
  sessionsDir,
  syncSelfIdentity,
} from "./state";
import {
  detectForwarded,
  downloadMessageMedia,
  extractMedia,
  extractMentionedJids,
  extractQuote,
  extractText,
  messageTimestampMs,
  resolvePhone,
  unwrapMessage,
} from "./parsing";
import {
  buildGroupParticipantDirectory,
  buildWireMentionText,
  getGroupMetadata,
  replaceMentionTokens,
  resolveTextMentions,
} from "./mentions";

export type {
  NumberStatus,
  GroupMemberDTO,
  GroupInfoDTO,
  OutgoingMentionInput,
  QuotedSendInput,
};
export { sessionsDir, buildWireMentionText };

const logger = pino({ level: "silent" });

/**
 * Idade maxima para importar mensagens. Pelo pareamento chega o historico
 * inteiro da conta (meses de conversa) via sync; sem esse corte o inbox
 * de "Pendentes" viria inundado de mensagens antigas.
 */
const MAX_BACKFILL_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Re-estabelece as sessoes que estavam ativas antes de um restart do
 * processo (o socket do WhatsApp vive na memoria do Node).
 * Chamada no boot (src/instrumentation.ts).
 */
async function resumeAll(): Promise<void> {
  const numbers = await prisma.whatsAppNumber.findMany({
    where: { active: true, status: { in: ["CONNECTING", "CONNECTED"] } },
  });
  for (const number of numbers) {
    void waManager
      .connect(number.id)
      .catch((e) => console.error(`[whatsapp] retomada de ${number.id} falhou:`, e));
  }
}

export function scheduleResume(): void {
  void Promise.resolve().then(resumeAll).catch((e) => console.error("[whatsapp] resume:", e));
}

function buildQuotedOption(jid: string, quoted?: QuotedSendInput | null) {
  if (!quoted?.externalId) return undefined;
  return {
    quoted: {
      key: {
        remoteJid: jid,
        id: quoted.externalId,
        fromMe: quoted.fromMe,
        ...(quoted.participant ? { participant: quoted.participant } : {}),
      },
      message: {
        conversation: quoted.text || "",
      },
    },
  } as never;
}

/**
 * Garante o contato do chat. Casamento em ordem:
 * 1) por `jid` do chat (inclui LID) — essencial para evitar duplicatas.
 * 2) por `phone`; migra contato criado com os digitos do LID para o numero real.
 */
async function upsertContact(
  _msg: IncomingMessage,
  jid: string,
  phone: string,
  isGroup: boolean,
  groupName: string | null,
  pushName: string | null
) {
  const lidDigits = jid.endsWith("@lid") ? digitsOnly(jid.split("@")[0]) : null;
  const jidKey = normalizeJid(jid) ?? jid;

  let contact = await prisma.contact.findFirst({ where: { jid: jidKey } });

  if (contact && !isGroup && lidDigits && phone !== lidDigits && contact.phone === lidDigits) {
    try {
      contact = await prisma.contact.update({
        where: { id: contact.id },
        data: { phone, jid: jidKey },
      });
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        (error as { code?: string }).code === "P2002"
      ) {
        contact = await prisma.contact.findUnique({ where: { phone } });
      } else {
        throw error;
      }
    }
  }

  if (!contact) {
    contact = await prisma.contact.findUnique({ where: { phone } });
    if (!contact && lidDigits && lidDigits !== phone) {
      const lidContact = await prisma.contact.findUnique({ where: { phone: lidDigits } });
      if (lidContact) {
        try {
          contact = await prisma.contact.update({
            where: { id: lidContact.id },
            data: { phone, updatedAt: new Date(), jid: jidKey },
          });
        } catch (error) {
          if (
            error &&
            typeof error === "object" &&
            (error as { code?: string }).code === "P2002"
          ) {
            contact = await prisma.contact.findUnique({ where: { phone } });
          } else {
            throw error;
          }
        }
      }
    }
  }

  if (contact) {
    return prisma.contact.update({
      where: { id: contact.id },
      data: {
        updatedAt: new Date(),
        jid: jidKey,
        ...(isGroup && groupName ? { name: groupName } : {}),
        ...(isGroup || contact.pushName || !pushName ? {} : { pushName }),
      },
    });
  }
  return prisma.contact.create({
    data: {
      phone,
      isGroup,
      pushName: isGroup ? null : pushName,
      name: groupName,
      jid: jidKey,
    },
  });
}

/**
 * Gerenciador de sessoes WhatsApp (uma sessao por numero da empresa).
 * Fluxo: pareamento por QR -> sessao persistida em disco ->
 * mensagens recebidas -> banco (Prisma) -> UI via SSE (barramento).
 */
export const waManager = {
  getStatus(numberId: string): { status: NumberStatus; qr: string | null; phone: string | null } {
    const session = sessions.get(numberId);
    if (!session) return { status: "DISCONNECTED", qr: null, phone: null };
    const phone = session.socket.user?.id
      ? digitsOnly(session.socket.user.id.split("@")[0])
      : null;
    return { status: session.status, qr: session.qr, phone };
  },

  async connect(numberId: string): Promise<{ status: NumberStatus }> {
    const existing = sessions.get(numberId);
    if (existing && (existing.status === "CONNECTED" || existing.status === "CONNECTING")) {
      return { status: existing.status };
    }

    const { state, saveCreds } = await useMultiFileAuthState(sessionPath(numberId));
    const waWeb = await fetchLatestWaWebVersion({ timeout: 5000 }).catch(() => null);
    const { version } = waWeb?.isLatest ? waWeb : await fetchLatestBaileysVersion();

    const socket = makeWASocket({
      version,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, logger),
      },
      printQRInTerminal: false,
      browser: Browsers.appropriate("Chrome"),
      syncFullHistory: false,
      markOnlineOnConnect: false,
    });

    const session: ManagedSession = {
      socket,
      status: "CONNECTING",
      qr: null,
      groupMetaCache: new Map(),
      contactCache: new Map(),
      lidToPn: new Map(),
      pnToLid: new Map(),
    };
    sessions.set(numberId, session);
    syncSelfIdentity(session);
    await this.setDbStatus(numberId, "CONNECTING");

    socket.ev.on("creds.update", saveCreds);

    socket.ev.on("contacts.upsert", (contacts) => {
      for (const c of contacts) recordContactInfo(session, c);
    });

    socket.ev.on("contacts.update", (contacts) => {
      for (const c of contacts) recordContactInfo(session, c);
    });

    socket.ev.on("messaging-history.set", (data) => {
      if (Array.isArray(data?.contacts)) {
        for (const c of data.contacts) recordContactInfo(session, c);
      }
    });

    socket.ev.on("chats.phoneNumberShare", (share) => {
      recordContactInfo(session, { lid: share.lid, jid: share.jid });
    });

    socket.ev.on("groups.update", (updates) => {
      for (const g of updates) {
        if (g.id) session.groupMetaCache.delete(g.id);
      }
    });

    socket.ev.on("group-participants.update", (update) => {
      if (update?.id) session.groupMetaCache.delete(update.id);
    });

    socket.ev.on("connection.update", (update) => {
      if (update.connection || update.lastDisconnect || update.qr) {
        console.log(
          `[wa-debug] connection.update de ${numberId}:`,
          JSON.stringify({
            connection: update.connection,
            lastDisconnect: update.lastDisconnect?.error
              ? update.lastDisconnect.error instanceof Error
                ? update.lastDisconnect.error.message
                : (update.lastDisconnect.error as unknown)
              : undefined,
            qr: !!update.qr,
          })
        );
      }
      void this.handleConnectionUpdate(numberId, session, update);
    });

    socket.ev.on("messages.upsert", (upsert) => {
      console.log(
        `[wa-debug] messages.upsert de ${numberId}: type=${upsert.type} count=${upsert.messages.length}`
      );
      void this.handleMessagesUpsert(numberId, upsert);
    });

    socket.ev.on("messages.update", (updates) => {
      for (const { key, update } of updates) {
        if (!key?.id) continue;
        const s = update?.status as number | undefined;
        if (s === 2) void this.applyStatus(numberId, key.id, "SENT");
        else if (s === 3) void this.applyStatus(numberId, key.id, "DELIVERED");
        else if (s === 4 || s === 5) void this.applyStatus(numberId, key.id, "READ");
      }
    });

    socket.ev.on("message-receipt.update", (updates) => {
      for (const { key, receipt } of updates) {
        if (!key?.id) continue;
        if (receipt?.readTimestamp) void this.applyStatus(numberId, key.id, "READ");
        else if (receipt?.receiptTimestamp) void this.applyStatus(numberId, key.id, "DELIVERED");
      }
    });

    return { status: session.status };
  },

  async handleConnectionUpdate(
    numberId: string,
    session: ManagedSession,
    update: {
      qr?: string;
      connection?: "connecting" | "open" | "close";
      lastDisconnect?: { error?: unknown };
      user?: { id?: string };
    }
  ) {
    if (update.qr) {
      session.qr = update.qr;
      session.status = "CONNECTING";
      emitRealtime({ type: "connection:update", numberId, status: "CONNECTING" });
    }

    if (update.connection === "open") {
      session.status = "CONNECTED";
      session.qr = null;
      syncSelfIdentity(session);
      const me = (
        session.socket as unknown as {
          authState?: { creds?: { me?: { id?: string; jid?: string; lid?: string } | null } };
        }
      ).authState?.creds?.me;
      const jid = me?.jid?.endsWith("@s.whatsapp.net")
        ? me.jid
        : me?.id?.endsWith("@s.whatsapp.net")
          ? me.id
          : null;
      const phone = jid ? digitsOnly(jid.split("@")[0].split(":")[0]) : null;
      await prisma.whatsAppNumber
        .update({
          where: { id: numberId },
          data: { phone, jid, status: "CONNECTED", lastError: null },
        })
        .catch(() => undefined);
      emitRealtime({ type: "connection:update", numberId, status: "CONNECTED" });
      console.log(
        `[whatsapp] numero ${numberId} conectado (${phone ?? "?"}${session.selfLidDigits ? ` · lid ${session.selfLidDigits}` : ""})`
      );
    }

    if (update.connection === "close") {
      const err = update.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined;
      const code = err?.output?.statusCode ?? -1;
      sessions.delete(numberId);
      clearTimeout(session.reconnectTimer);

      if (code === DisconnectReason.loggedOut) {
        await rm(sessionPath(numberId), { recursive: true, force: true }).catch(() => undefined);
        await this.setDbStatus(numberId, "DISCONNECTED", "Sessao deslogada no celular");
        emitRealtime({ type: "connection:update", numberId, status: "DISCONNECTED" });
        return;
      }

      if (!session.stopping) {
        console.log(`[whatsapp] reconectando ${numberId} em 5s (code ${code})`);
        const timer = setTimeout(() => {
          void this.connect(numberId).catch((e) => console.error("[whatsapp] reconexao falhou:", e));
        }, 5000);
        timer.unref?.();
      }
      await this.setDbStatus(numberId, "CONNECTING", `Reconectando (code ${code})`);
      emitRealtime({ type: "connection:update", numberId, status: "CONNECTING" });
    }
  },

  async handleMessagesUpsert(
    numberId: string,
    upsert: { type: string; messages: unknown[] }
  ) {
    for (const rawUnknown of upsert.messages) {
      const msg = rawUnknown as IncomingMessage;
      try {
        const jid = msg.key.remoteJid ?? "";
        if (!jid || jid.endsWith("@status") || jid.endsWith("@newsletter")) continue;
        console.log(
          `[wa-debug] msg: jid=${jid} fromMe=${msg.key.fromMe} ts=${messageTimestampMs(msg)} id=${msg.key.id}`
        );

        const isGroup = jid.endsWith("@g.us");

        if (!isGroup) {
          const chatDigits = digitsOnly(jid.split("@")[0].split(":")[0]);
          const session = sessions.get(numberId);
          if (
            session &&
            ((session.selfPnDigits && chatDigits === session.selfPnDigits) ||
              (session.selfLidDigits && chatDigits === session.selfLidDigits))
          ) {
            continue;
          }
        }

        const unwrapped = unwrapMessage(msg);
        const protocol = msg.message?.protocolMessage ?? unwrapped?.protocolMessage;
        if (protocol && protocol.type === 0 && protocol.key?.id) {
          await this.applyRevocation(numberId, msg);
          continue;
        }
        if (protocol && protocol.type === 3 && protocol.key?.id) {
          await this.applyReaction(numberId, msg);
          continue;
        }

        if (!msg.key.fromMe) {
          const senderJid = isGroup ? msg.key.participant : jid;
          const senderPn =
            msg.key.participantPn ??
            msg.key.senderPn ??
            (!isGroup ? msg.key.remoteJidAlt : null);
          recordContactInfo(sessions.get(numberId), {
            id: senderJid,
            jid: senderPn,
            lid: isLidJid(senderJid) ? senderJid : undefined,
            notify: msg.pushName ?? undefined,
          });
        }

        const phone = resolvePhone(msg, jid, isGroup);
        if (!phone) {
          console.log(
            `[wa-debug] mensagem SEM telefone resolvivel: jid=${jid} fromMe=${msg.key.fromMe}`
          );
          continue;
        }

        const rawText = extractText(msg);
        const media = extractMedia(msg);
        if (!rawText && !media) continue;

        const ageMs = Date.now() - messageTimestampMs(msg);
        if (ageMs > MAX_BACKFILL_AGE_MS) {
          console.log(
            `[wa-debug] mensagem pulada por idade (${Math.round(ageMs / 3600000)}h): jid=${jid} fromMe=${msg.key.fromMe}`
          );
          continue;
        }

        await this.ingestMessage(numberId, msg, jid, phone, rawText, media, isGroup);
      } catch (error) {
        console.error("[whatsapp] erro ao processar mensagem:", error);
      }
    }
  },

  async deleteMessage(
    numberId: string,
    chatJid: string,
    externalId: string,
    fromMe: boolean,
    participantJid: string | null
  ): Promise<void> {
    const session = sessions.get(numberId);
    if (!session || session.status !== "CONNECTED") {
      throw new Error("Numero WhatsApp nao conectado");
    }
    await session.socket.sendMessage(
      chatJid,
      {
        delete: {
          remoteJid: chatJid,
          id: externalId,
          fromMe,
          ...(participantJid ? { participant: participantJid } : {}),
        },
      } as never
    );
  },

  async applyRevocation(numberId: string, msg: IncomingMessage) {
    const pm = msg.message?.protocolMessage;
    if (!pm?.key?.id) return;
    const target = await prisma.message.findFirst({
      where: { externalId: pm.key.id, conversation: { whatsappNumberId: numberId } },
      select: { id: true, conversationId: true, deleted: true },
    });
    if (!target || target.deleted) return;
    await prisma.message.update({
      where: { id: target.id },
      data: { deleted: true },
    });
    const conv = await prisma.conversation.findUnique({
      where: { id: target.conversationId },
      select: { sectorId: true },
    });
    emitRealtime({
      type: "message:update",
      conversationId: target.conversationId,
      sectorId: conv?.sectorId ?? null,
      message: { id: target.id, deleted: true },
    });
  },

  async applyStatus(numberId: string, externalId: string, status: string) {
    const STATUS_RANK: Record<string, number> = { SENT: 0, DELIVERED: 1, READ: 2, FAILED: 2 };
    const target = await prisma.message.findFirst({
      where: { externalId, direction: "OUTGOING", conversation: { whatsappNumberId: numberId } },
      select: { id: true, conversationId: true, status: true },
    });
    if (!target) return;
    if ((STATUS_RANK[status] ?? 0) <= (STATUS_RANK[target.status] ?? 0)) return;
    await prisma.message.update({
      where: { id: target.id },
      data: { status },
    });
    const conv = await prisma.conversation.findUnique({
      where: { id: target.conversationId },
      select: { sectorId: true },
    });
    emitRealtime({
      type: "message:update",
      conversationId: target.conversationId,
      sectorId: conv?.sectorId ?? null,
      message: { id: target.id, status },
    });
  },

  async applyReaction(numberId: string, msg: IncomingMessage) {
    const pm = msg.message?.protocolMessage;
    if (!pm?.key?.id) return;

    const target = await prisma.message.findFirst({
      where: { externalId: pm.key.id, conversation: { whatsappNumberId: numberId } },
      select: { id: true, conversationId: true, reaction: true, reactionMine: true },
    });
    if (!target) return;

    const mine = msg.key.fromMe === true;
    const emoji = (pm.text ?? "").trim();
    const removing = emoji === "" || (target.reaction === emoji && target.reactionMine === mine);

    const updated = await prisma.message.update({
      where: { id: target.id },
      data: { reaction: removing ? null : emoji, reactionMine: removing ? null : mine },
      select: { id: true, reaction: true, reactionMine: true },
    });

    const conv = await prisma.conversation.findUnique({
      where: { id: target.conversationId },
      select: { sectorId: true },
    });
    emitRealtime({
      type: "message:update",
      conversationId: target.conversationId,
      sectorId: conv?.sectorId ?? null,
      message: { id: updated.id, reaction: updated.reaction, reactionMine: updated.reactionMine },
    });
  },

  async ingestMessage(
    numberId: string,
    msg: IncomingMessage,
    jid: string,
    phone: string,
    rawText: string,
    media: IncomingMedia | null,
    isGroup = false
  ) {
    const direction = msg.key.fromMe ? "OUTGOING" : "INCOMING";
    const createdAt = new Date(messageTimestampMs(msg));
    const session = sessions.get(numberId) ?? null;

    if (msg.key.id) {
      const existing = await prisma.message.findFirst({
        where: { externalId: msg.key.id, conversation: { whatsappNumberId: numberId } },
        select: { id: true },
      });
      if (existing) return;
    }

    let groupMeta: GroupMetaLite | null = null;
    let groupName: string | null = null;
    if (isGroup) {
      groupMeta = await getGroupMetadata(numberId, jid);
      groupName = groupMeta?.subject ?? null;
    }

    const contact = await upsertContact(
      msg,
      jid,
      phone,
      isGroup,
      groupName,
      msg.key.fromMe ? null : (msg.pushName ?? null)
    );

    let conversation = await prisma.conversation.findFirst({
      where: {
        whatsappNumberId: numberId,
        contactId: contact.id,
        status: { in: ["PENDING", "OPEN"] },
      },
      orderBy: { lastMessageAt: "desc" },
    });

    if (!conversation) {
      const whatsappNumber = await prisma.whatsAppNumber.findUnique({
        where: { id: numberId },
        select: { sectorId: true },
      });
      conversation = await prisma.conversation.create({
        data: {
          contactId: contact.id,
          whatsappNumberId: numberId,
          sectorId: whatsappNumber?.sectorId ?? null,
          status: "PENDING",
          lastMessageAt: createdAt,
        },
      });
    }

    const wasClosed = conversation.status === "CLOSED";

    const text = rawText
      ? await resolveTextMentions(numberId, rawText, {
          mentionedJids: extractMentionedJids(msg),
          groupJid: isGroup ? jid : null,
          conversationId: conversation.id,
          groupMeta,
        })
      : rawText;

    let mediaUrl: string | undefined;
    let mediaType: string | undefined;
    let fileName: string | undefined;
    if (media) {
      const buffer = await downloadMessageMedia(msg);
      if (buffer && buffer.length > 0) {
        mediaUrl = await saveMediaFile(buffer, media.mime);
        mediaType = media.mime;
        fileName = media.fileName || undefined;
      } else {
        console.warn(`[whatsapp] midia descartada (download falhou) conversa ${conversation.id}`);
      }
    }

    const quoted = extractQuote(msg);
    const quotedTarget = quoted?.stanzaId
      ? await prisma.message.findFirst({
          where: { conversationId: conversation.id, externalId: quoted.stanzaId },
          select: {
            id: true,
            direction: true,
            senderName: true,
            content: true,
            mediaType: true,
            fileName: true,
          },
        })
      : null;

    let resolvedQuotedSnippet: string | null = null;
    if (quoted?.snippet) {
      resolvedQuotedSnippet = await resolveTextMentions(numberId, quoted.snippet, {
        mentionedJids: quoted.quotedMentionedJids,
        groupJid: isGroup ? jid : null,
        conversationId: conversation.id,
        groupMeta,
      });
    } else if (quotedTarget) {
      const targetText = quotedTarget.content.trim();
      if (targetText) {
        resolvedQuotedSnippet = targetText.slice(0, 200);
      } else {
        const mt = quotedTarget.mediaType ?? "";
        if (mt === "image/webp" || mt === "video/webp") resolvedQuotedSnippet = "[Figurinha]";
        else if (mt.startsWith("image/")) resolvedQuotedSnippet = "[Imagem]";
        else if (mt.startsWith("video/")) resolvedQuotedSnippet = "[Video]";
        else if (mt.startsWith("audio/")) resolvedQuotedSnippet = "[Audio]";
        else if (mt || quotedTarget.fileName) {
          resolvedQuotedSnippet = quotedTarget.fileName
            ? `[Documento: ${quotedTarget.fileName}]`.slice(0, 200)
            : "[Documento]";
        } else {
          resolvedQuotedSnippet = "[Mensagem]";
        }
      }
    }

    const directory = isGroup
      ? await buildGroupParticipantDirectory(numberId, jid, conversation.id, { groupMeta })
      : null;

    let quotedSenderName: string | null = null;
    if (quoted?.senderJidDigits) {
      if (
        (session?.selfPnDigits && quoted.senderJidDigits === session.selfPnDigits) ||
        (session?.selfLidDigits && quoted.senderJidDigits === session.selfLidDigits)
      ) {
        quotedSenderName = "Você";
      } else if (isGroup) {
        const dirHit = directory?.byDigits.get(quoted.senderJidDigits);
        if (dirHit) {
          quotedSenderName = dirHit.mentionLabel;
        } else {
          const mappedPn = session?.lidToPn.get(quoted.senderJidDigits) ?? null;
          const digitsCandidates = mappedPn
            ? [quoted.senderJidDigits, mappedPn]
            : [quoted.senderJidDigits];
          const hit = await prisma.message.findFirst({
            where: {
              conversationId: conversation.id,
              senderName: { not: null },
              OR: digitsCandidates.map((d) => ({ senderJid: { contains: d } })),
            },
            orderBy: { createdAt: "desc" },
            select: { senderName: true },
          });
          quotedSenderName =
            hit?.senderName ??
            cachedContactLabel(session ?? undefined, digitsCandidates) ??
            (mappedPn ? formatPhoneDisplay(mappedPn) : null);
        }
      } else {
        quotedSenderName = contact.name ?? null;
      }
    }
    if (!quotedSenderName && quotedTarget) {
      quotedSenderName =
        quotedTarget.direction === "OUTGOING"
          ? "Você"
          : (quotedTarget.senderName ??
            (!isGroup ? (contact.name ?? contact.pushName ?? null) : null));
    }

    let groupSenderName: string | null = null;
    if (isGroup && !msg.key.fromMe) {
      const partDigits = jidDigits(msg.key.participant);
      const pnDigits =
        jidDigits(msg.key.participantPn) ||
        (partDigits ? session?.lidToPn.get(partDigits) ?? "" : "");
      const dirEntry =
        (partDigits && directory?.byDigits.get(partDigits)) ||
        (pnDigits && directory?.byDigits.get(pnDigits)) ||
        null;
      const pushLabel = isHumanName(msg.pushName) ? msg.pushName!.trim() : null;
      const cacheLabel = cachedContactLabel(
        session ?? undefined,
        [partDigits, pnDigits].filter(Boolean)
      );
      groupSenderName =
        (dirEntry && isHumanName(dirEntry.memberName) ? dirEntry.memberName : null) ||
        pushLabel ||
        cacheLabel ||
        (pnDigits ? formatPhoneDisplay(pnDigits) : null) ||
        partDigits ||
        null;
    }

    const created = await prisma.message.create({
      data: {
        conversationId: conversation.id,
        direction,
        content: text,
        mediaUrl: mediaUrl ?? null,
        mediaType: mediaType ?? null,
        fileName: fileName ?? null,
        externalId: msg.key.id ?? null,
        status: "SENT",
        senderName: groupSenderName,
        senderJid: isGroup && !msg.key.fromMe ? (msg.key.participant ?? null) : null,
        quotedSnippet: resolvedQuotedSnippet,
        forwarded: detectForwarded(msg),
        quotedSender: quoted?.sender ?? null,
        quotedSenderName,
        quotedMessageId: quotedTarget?.id ?? null,
        quotedExternalId: quoted?.stanzaId ?? null,
        createdAt,
      },
    });

    await prisma.conversation.update({
      where: { id: conversation.id },
      data: {
        lastMessageAt: createdAt,
        ...(wasClosed ? { status: "PENDING", closedAt: null } : {}),
      },
    });

    emitRealtime({
      type: "message:new",
      conversationId: conversation.id,
      sectorId: conversation.sectorId,
      message: { ...created, conversationStatus: wasClosed ? "PENDING" : conversation.status },
    });
    emitRealtime({
      type: "conversation:update",
      conversationId: conversation.id,
      sectorId: conversation.sectorId,
      status: wasClosed ? "PENDING" : conversation.status,
    });

    if (direction === "INCOMING") {
      const senderTitle = contact.name?.trim() || contact.phone;
      const preview = (text && text.trim()) || (mediaType ? "[Mídia]" : "Nova mensagem");
      void sendIncomingMessagePush({
        conversationId: conversation.id,
        sectorId: conversation.sectorId,
        assignedUserId: conversation.assignedUserId,
        title: senderTitle,
        body: preview.slice(0, 140),
      }).catch((err) => console.warn("[push] erro ao disparar:", err));
    }
  },

  async getGroupMembers(
    numberId: string,
    groupJid: string,
    conversationId: string | null,
    opts?: { force?: boolean; selfPhoneFallback?: string | null }
  ): Promise<GroupInfoDTO> {
    const dir = await buildGroupParticipantDirectory(numberId, groupJid, conversationId, opts);
    return {
      subject: dir.meta?.subject ?? null,
      description: dir.meta?.desc ?? null,
      size: dir.meta?.size ?? dir.members.length,
      addressingMode: dir.meta?.addressingMode ?? null,
      connected: dir.connected,
      fallbackFromHistory: !dir.meta,
      members: dir.members,
    };
  },

  async resolveStoredGroupMentions<T extends { content: string; quotedSnippet?: string | null }>(
    numberId: string,
    groupJid: string,
    conversationId: string | null,
    items: T[],
    selfPhoneFallback?: string | null
  ): Promise<T[]> {
    const needsResolution = items.some(
      (item) =>
        (item.content && RAW_MENTION_TEST_RE.test(item.content)) ||
        (item.quotedSnippet && RAW_MENTION_TEST_RE.test(item.quotedSnippet))
    );
    if (!needsResolution) return items;

    const session = sessions.get(numberId);
    const { selfPnDigits, selfLidDigits } = await getSelfDigits(numberId, selfPhoneFallback);
    const directory = await buildGroupParticipantDirectory(numberId, groupJid, conversationId, {
      selfPhoneFallback,
    });

    const labels = new Map<string, string>();
    const missing = new Set<string>();

    const scan = (str?: string | null) => {
      if (!str || !str.includes("@")) return;
      for (const m of str.matchAll(RAW_MENTION_FIND_RE)) {
        const d = m[1];
        if (!d || labels.has(d)) continue;
        if ((selfPnDigits && d === selfPnDigits) || (selfLidDigits && d === selfLidDigits)) {
          labels.set(d, "Você");
          continue;
        }
        const dirHit = directory.byDigits.get(d);
        if (dirHit) {
          labels.set(d, dirHit.mentionLabel);
          continue;
        }
        missing.add(d);
      }
    };

    for (const item of items) {
      scan(item.content);
      scan(item.quotedSnippet);
    }

    if (missing.size > 0) {
      const missingArr = [...missing];
      const mappedPns = missingArr
        .map((d) => session?.lidToPn.get(d))
        .filter((v): v is string => Boolean(v));
      const allLookupDigits = [...new Set([...missingArr, ...mappedPns])];

      const [contacts, fallbackMsgs] = await Promise.all([
        prisma.contact.findMany({
          where: {
            isGroup: false,
            OR: [
              { phone: { in: allLookupDigits } },
              ...allLookupDigits.map((d) => ({ jid: { contains: d } })),
            ],
          },
          select: { jid: true, phone: true, name: true, pushName: true },
        }),
        prisma.message.findMany({
          where: {
            senderName: { not: null },
            OR: allLookupDigits.map((d) => ({ senderJid: { contains: d } })),
          },
          orderBy: { createdAt: "desc" },
          take: 150,
          select: { conversationId: true, senderJid: true, senderName: true },
        }),
      ]);

      for (const d of missingArr) {
        const mappedPn = session?.lidToPn.get(d) ?? null;
        const contactHit = contacts.find(
          (c) =>
            c.phone === d ||
            jidDigits(c.jid) === d ||
            (mappedPn && (c.phone === mappedPn || jidDigits(c.jid) === mappedPn))
        );
        const dbLabel =
          (isHumanName(contactHit?.name) ? contactHit!.name!.trim() : null) ||
          (isHumanName(contactHit?.pushName) ? contactHit!.pushName!.trim() : null);
        if (dbLabel) {
          labels.set(d, dbLabel);
          continue;
        }

        const cacheLabel = cachedContactLabel(session, mappedPn ? [d, mappedPn] : [d]);
        if (cacheLabel) {
          labels.set(d, cacheLabel);
          continue;
        }

        const msgHits = fallbackMsgs.filter((m) => {
          const sd = jidDigits(m.senderJid);
          return (sd === d || (mappedPn && sd === mappedPn)) && isHumanName(m.senderName);
        });
        const sameConv = conversationId
          ? msgHits.find((m) => m.conversationId === conversationId)
          : undefined;
        const chosen = sameConv ?? msgHits[0];
        if (chosen?.senderName) {
          labels.set(d, chosen.senderName.trim());
          continue;
        }

        const pnFromContact =
          contactHit && isPhoneJid(contactHit.jid) ? jidDigits(contactHit.jid) : null;
        const knownPn = mappedPn || pnFromContact;
        if (knownPn) {
          labels.set(d, formatPhoneDisplay(knownPn));
        }
      }
    }

    if (labels.size === 0) return items;

    return items.map((item) => ({
      ...item,
      content: replaceMentionTokens(item.content, labels),
      ...(item.quotedSnippet !== undefined
        ? {
            quotedSnippet: item.quotedSnippet
              ? replaceMentionTokens(item.quotedSnippet, labels)
              : item.quotedSnippet,
          }
        : {}),
    }));
  },

  async sendMessage(
    numberId: string,
    toPhone: string,
    text: string,
    toJid?: string | null,
    mentions?: string[],
    quoted?: QuotedSendInput | null
  ): Promise<{ externalId: string | null }> {
    const session = sessions.get(numberId);
    if (!session || session.status !== "CONNECTED") {
      throw new Error("Numero WhatsApp nao conectado");
    }
    const jid = toJid?.includes("@") ? toJid : `${digitsOnly(toPhone)}@s.whatsapp.net`;
    const result = await session.socket.sendMessage(
      jid,
      {
        text,
        ...(mentions?.length ? { mentions } : {}),
      },
      buildQuotedOption(jid, quoted)
    );
    return { externalId: result?.key?.id ?? null };
  },

  /** Envia midia (imagem/video/audio/documento) com legenda opcional. */
  async sendMedia(
    numberId: string,
    toPhone: string,
    buffer: Buffer,
    mime: string,
    caption: string,
    fileName?: string,
    toJid?: string | null,
    mentions?: string[],
    opts?: { ptt?: boolean; quoted?: QuotedSendInput | null }
  ): Promise<{ externalId: string | null }> {
    const session = sessions.get(numberId);
    if (!session || session.status !== "CONNECTED") {
      throw new Error("Numero WhatsApp nao conectado");
    }
    const jid = toJid?.includes("@") ? toJid : `${digitsOnly(toPhone)}@s.whatsapp.net`;
    const mentionOpt = mentions?.length ? { mentions } : {};

    const content = mime.startsWith("image/")
      ? { image: buffer, caption: caption || undefined, mimetype: mime, ...mentionOpt }
      : mime.startsWith("video/")
        ? { video: buffer, caption: caption || undefined, mimetype: mime, ...mentionOpt }
        : mime.startsWith("audio/")
          ? { audio: buffer, mimetype: mime, ...(opts?.ptt ? { ptt: true } : {}) }
          : {
              document: buffer,
              mimetype: mime,
              fileName: fileName || "arquivo",
              caption: caption || undefined,
              ...mentionOpt,
            };

    const result = await session.socket.sendMessage(
      jid,
      content as never,
      buildQuotedOption(jid, opts?.quoted)
    );
    return { externalId: result?.key?.id ?? null };
  },

  async sendReaction(
    numberId: string,
    chatJid: string,
    targetExternalId: string,
    targetFromMe: boolean,
    participantJid: string | null,
    emoji: string
  ): Promise<void> {
    const session = sessions.get(numberId);
    if (!session || session.status !== "CONNECTED") {
      throw new Error("Numero WhatsApp nao conectado");
    }
    await session.socket.sendMessage(chatJid, {
      react: {
        text: emoji,
        key: {
          remoteJid: chatJid,
          id: targetExternalId,
          fromMe: targetFromMe,
          ...(participantJid ? { participant: participantJid } : {}),
        },
      },
    } as never);
  },

  async logout(numberId: string): Promise<void> {
    const session = sessions.get(numberId);
    if (session) {
      session.stopping = true;
      clearTimeout(session.reconnectTimer);
      try {
        await session.socket.logout("logout solicitado pelo painel");
      } catch {
        try {
          session.socket.end(undefined);
        } catch {
          /* sessao ja encerrada */
        }
      }
      sessions.delete(numberId);
    }
    await rm(sessionPath(numberId), { recursive: true, force: true }).catch(() => undefined);
    await this.setDbStatus(numberId, "DISCONNECTED");
    emitRealtime({ type: "connection:update", numberId, status: "DISCONNECTED" });
  },

  async setDbStatus(numberId: string, status: NumberStatus, error?: string) {
    await prisma.whatsAppNumber
      .update({
        where: { id: numberId },
        data: { status, lastError: error ?? null },
      })
      .catch(() => undefined);
  },
};

export type WhatsAppManagerApi = typeof waManager;
