import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { toConversationDTO } from "@/lib/dto";
import { canViewConversation, conversationVisibilityFilter, getSectorScope } from "@/lib/scope";
import { emitRealtime } from "@/lib/realtime";
import { auditLog, AUDIT_ACTIONS } from "@/lib/audit";
import { waManager } from "@/lib/whatsapp/manager";

function normalizeOutboundPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) return null;
  if ((digits.length === 10 || digits.length === 11) && !digits.startsWith("55")) {
    return `55${digits}`;
  }
  return digits;
}

function brazilPhoneVariants(phone: string): string[] {
  const out = new Set<string>([phone]);
  // 55 + DDD (2) + 9 + 8 digitos (13) <-> 55 + DDD (2) + 8 digitos (12)
  if (phone.startsWith("55") && phone.length === 13 && phone[4] === "9") {
    out.add(`${phone.slice(0, 4)}${phone.slice(5)}`);
  } else if (phone.startsWith("55") && phone.length === 12) {
    out.add(`${phone.slice(0, 4)}9${phone.slice(4)}`);
  }
  return [...out];
}

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Nao autenticado" }, { status: 401 });
  const scope = await getSectorScope(session);

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status");
  const q = searchParams.get("q")?.trim() || "";
  const limit = Math.min(Number(searchParams.get("limit") ?? 60) || 60, 100);

  const conversations = await prisma.conversation.findMany({
    where: {
      // escopo por setor (F3): ADMIN tudo; agente, seus setores + sem-setor
      ...conversationVisibilityFilter(scope),
      ...(status ? { status } : {}),
      ...(q
        ? {
            OR: [
              { contact: { name: { contains: q } } },
              { contact: { pushName: { contains: q } } },
              { contact: { phone: { contains: q } } },
              { messages: { some: { content: { contains: q }, deleted: false } } },
            ],
          }
        : {}),
    },
    include: {
      contact: { include: { tags: { include: { tag: true } } } },
      whatsappNumber: true,
      sector: true,
      assignedUser: { select: { name: true } },
      // última mensagem publica (notas internas nao entram no preview da lista)
      messages: {
        where: { isInternal: false },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          content: true,
          mediaType: true,
          fileName: true,
          direction: true,
          senderName: true,
        },
      },
    },
    orderBy: { lastMessageAt: "desc" },
    take: limit,
  });

  // badges de nao lidas: 1 query agrupada (so INCOMING nunca vistas por
  // atendente, em conversas abertas/pendentes listadas aqui)
  const unreadGroups = await prisma.message.groupBy({
    by: ["conversationId"],
    where: {
      direction: "INCOMING",
      isInternal: false,
      viewed: false,
      conversationId: { in: conversations.map((c) => c.id) },
      conversation: { status: { not: "CLOSED" } },
    },
    _count: { id: true },
  });
  const unread = new Map(unreadGroups.map((g) => [g.conversationId, g._count.id]));

  const RAW_MENTION_RE = /(?<![\w.+-])@\d{10,20}(?!\d)/;
  const resolved = await Promise.all(
    conversations.map(async (c) => {
      const first = c.messages?.[0];
      if (c.contact.isGroup && first?.content && RAW_MENTION_RE.test(first.content)) {
        const groupJid =
          c.contact.jid ?? `${c.contact.phone.replace(/\D/g, "")}@g.us`;
        const [patched] = await waManager.resolveStoredGroupMentions(
          c.whatsappNumberId,
          groupJid,
          c.id,
          [{ content: first.content }],
          c.whatsappNumber.phone
        );
        return {
          ...c,
          messages: [{ ...first, content: patched.content }],
        };
      }
      return c;
    })
  );

  return NextResponse.json(
    resolved.map((c) => {
      const dto = toConversationDTO(c);
      return { ...dto, unreadCount: unread.get(c.id) ?? 0 };
    })
  );
}

// Iniciar nova conversa ativa (outbound) a partir do painel
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Nao autenticado" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const whatsappNumberId =
    typeof body.whatsappNumberId === "string" ? body.whatsappNumberId.trim() : "";
  const contactId =
    typeof body.contactId === "string" ? body.contactId.trim() : "";
  const rawPhone = typeof body.phone === "string" ? body.phone.trim() : "";
  const rawName = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
  const initialMessage =
    typeof body.initialMessage === "string" ? body.initialMessage.trim().slice(0, 4096) : "";

  if (!whatsappNumberId) {
    return NextResponse.json({ error: "Selecione o número de WhatsApp." }, { status: 400 });
  }

  let phone = "";
  if (!contactId) {
    const normalized = normalizeOutboundPhone(rawPhone);
    if (!normalized) {
      return NextResponse.json(
        { error: "Informe um telefone válido com DDD (10 a 15 dígitos)." },
        { status: 400 }
      );
    }
    phone = normalized;
  }

  const number = await prisma.whatsAppNumber.findUnique({
    where: { id: whatsappNumberId },
  });
  if (!number || !number.active) {
    return NextResponse.json({ error: "Número de WhatsApp inexistente ou inativo." }, { status: 404 });
  }

  const scope = await getSectorScope(session);
  if (!canViewConversation(scope, number.sectorId)) {
    return NextResponse.json({ error: "Sem permissão para este número." }, { status: 403 });
  }

  // Se houver mensagem inicial, envia ANTES de criar conversa nova para nao deixar orfa se desconectado
  const prefix = number.prefixAgent ? `[${session.name}]\n` : "";
  const fullText = initialMessage ? `${prefix}${initialMessage}` : "";

  let existingContact = null;
  if (contactId) {
    existingContact = await prisma.contact.findUnique({ where: { id: contactId } });
    if (!existingContact) {
      return NextResponse.json({ error: "Contato inexistente." }, { status: 404 });
    }
    phone = existingContact.phone;
  } else {
    existingContact = await prisma.contact.findUnique({ where: { phone } });
    if (!existingContact) {
      const variants = brazilPhoneVariants(phone);
      if (variants.length > 1) {
        existingContact = await prisma.contact.findFirst({
          where: { phone: { in: variants }, isGroup: false },
        });
        if (existingContact) phone = existingContact.phone;
      }
    }
  }

  const targetJid =
    existingContact?.jid ??
    (existingContact?.isGroup ? `${phone}@g.us` : `${phone}@s.whatsapp.net`);

  let sentExternalId: string | null = null;
  if (fullText) {
    try {
      const sent = await waManager.sendMessage(
        number.id,
        phone,
        fullText,
        targetJid
      );
      sentExternalId = sent.externalId;
    } catch (error) {
      return NextResponse.json(
        {
          error:
            error instanceof Error
              ? error.message
              : "Falha ao enviar a mensagem inicial pelo WhatsApp.",
        },
        { status: 502 }
      );
    }
  }

  const contact = existingContact
    ? rawName && !existingContact.name
      ? await prisma.contact.update({ where: { id: existingContact.id }, data: { name: rawName } })
      : existingContact
    : await prisma.contact.create({
        data: {
          phone,
          name: rawName || null,
          jid: `${phone}@s.whatsapp.net`,
          isGroup: false,
        },
      });

  const existingConversation = await prisma.conversation.findFirst({
    where: {
      whatsappNumberId: number.id,
      contactId: contact.id,
      status: { in: ["PENDING", "OPEN"] },
    },
    orderBy: { lastMessageAt: "desc" },
  });

  const now = new Date();
  let conversationId: string;
  let createdNew = false;

  if (existingConversation) {
    conversationId = existingConversation.id;
    await prisma.conversation.update({
      where: { id: conversationId },
      data: {
        lastMessageAt: now,
        ...(existingConversation.status === "PENDING" ? { status: "OPEN", closedAt: null } : {}),
        ...(existingConversation.assignedUserId ? {} : { assignedUserId: session.sub }),
      },
    });
  } else {
    const created = await prisma.conversation.create({
      data: {
        contactId: contact.id,
        whatsappNumberId: number.id,
        sectorId: number.sectorId,
        assignedUserId: session.sub,
        status: "OPEN",
        lastMessageAt: now,
      },
    });
    conversationId = created.id;
    createdNew = true;
  }

  if (fullText) {
    const message = await prisma.message.create({
      data: {
        conversationId,
        direction: "OUTGOING",
        content: fullText,
        externalId: sentExternalId,
        status: "SENT",
        senderName: session.name,
        sentByUserId: session.sub,
        createdAt: now,
      },
    });

    emitRealtime({
      type: "message:new",
      conversationId,
      sectorId: number.sectorId,
      message: {
        id: message.id,
        direction: message.direction,
        content: message.content,
        status: message.status,
        senderName: message.senderName,
        sentByUserId: message.sentByUserId,
        externalId: message.externalId,
        isInternal: false,
        createdAt: message.createdAt.toISOString(),
        conversationStatus: "OPEN",
      },
    });

    void auditLog({
      action: AUDIT_ACTIONS.MENSAGEM_ENVIADA,
      entity: "Conversation",
      entityId: conversationId,
      detail: `enviada a ${contact.name || contact.phone}: ${initialMessage.slice(0, 80)}`,
      session,
      req,
    });
  }

  if (createdNew) {
    void auditLog({
      action: AUDIT_ACTIONS.CONVERSA_CRIADA,
      entity: "Conversation",
      entityId: conversationId,
      detail: `nova conversa ativa com ${contact.name || contact.phone} via ${number.label}`,
      session,
      req,
    });
  }

  emitRealtime({
    type: "conversation:update",
    conversationId,
    sectorId: number.sectorId,
    status: "OPEN",
  });

  const fullConversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      contact: { include: { tags: { include: { tag: true } } } },
      whatsappNumber: true,
      sector: true,
      assignedUser: { select: { name: true } },
      messages: {
        where: { isInternal: false },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          content: true,
          mediaType: true,
          fileName: true,
          direction: true,
          senderName: true,
        },
      },
    },
  });

  if (!fullConversation) {
    return NextResponse.json({ error: "Falha ao carregar conversa criada." }, { status: 500 });
  }

  return NextResponse.json(
    { ...toConversationDTO(fullConversation), unreadCount: 0, reusedExisting: !createdNew },
    { status: createdNew ? 201 : 200 }
  );
}
