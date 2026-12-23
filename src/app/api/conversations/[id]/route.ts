import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { toConversationDTO } from "@/lib/dto";
import { emitRealtime } from "@/lib/realtime";
import { canChangeSector, canViewConversation, getSectorScope } from "@/lib/scope";
import { auditLog, AUDIT_ACTIONS } from "@/lib/audit";
import { waManager } from "@/lib/whatsapp/manager";

// include compartilhado (a chamada inline em findUnique reprovava no tsc 5.9)
const conversationInclude = {
  contact: { include: { tags: { include: { tag: true } } } },
  whatsappNumber: true,
  sector: true,
  assignedUser: { select: { name: true } },
} as const;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Nao autenticado" }, { status: 401 });

  const { id } = await params;
  const conversation = await prisma.conversation.findUnique({
    where: { id },
    include: conversationInclude,
  });
  if (!conversation) return NextResponse.json({ error: "Conversa inexistente." }, { status: 404 });

  // escopo por setor: fora do escopo nao abre detalhe/mensagens
  const scope = await getSectorScope(session);
  if (!canViewConversation(scope, conversation.sectorId)) {
    return NextResponse.json({ error: "Sem permissao para esta conversa." }, { status: 403 });
  }

  const sp = req.nextUrl.searchParams;
  const limit = Math.min(Math.max(Number(sp.get("limit") ?? 100) || 100, 10), 200);
  const before = sp.get("before")?.trim() || null;

  let cursorId: string | undefined;
  if (before) {
    const cursorRow = await prisma.message.findFirst({
      where: { id: before, conversationId: id },
      select: { id: true },
    });
    if (!cursorRow) {
      return NextResponse.json({ messages: [], hasMore: false, nextCursor: null });
    }
    cursorId = cursorRow.id;
  }

  const rawRowsPromise = prisma.message.findMany({
    where: { conversationId: id },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
    take: limit + 1,
  });

  const auditLogsPromise = before
    ? Promise.resolve([])
    : prisma.auditLog.findMany({
        where: {
          entity: "Conversation",
          entityId: id,
          action: {
            in: [
              AUDIT_ACTIONS.CONVERSA_STATUS,
              AUDIT_ACTIONS.CONVERSA_ATRIBUICAO,
              AUDIT_ACTIONS.CONVERSA_SETOR,
            ],
          },
        },
        orderBy: { createdAt: "asc" },
        take: 200,
      });

  const [rawRows, auditLogs] = await Promise.all([rawRowsPromise, auditLogsPromise]);

  const hasMore = rawRows.length > limit;
  const messages = rawRows.slice(0, limit).reverse();

  const rawMapped = messages.map((m) => ({
    id: m.id,
    direction: m.direction,
    content: m.content,
    status: m.status,
    mediaUrl: m.mediaUrl,
    mediaType: m.mediaType,
    fileName: m.fileName,
    senderName: m.senderName,
    sentByUserId: m.sentByUserId,
    quotedSnippet: m.quotedSnippet,
    quotedSender: m.quotedSender,
    quotedSenderName: m.quotedSenderName,
    quotedMessageId: m.quotedMessageId,
    quotedExternalId: m.quotedExternalId,
    forwarded: m.forwarded,
    reaction: m.reaction,
    reactionMine: m.reactionMine,
    deleted: m.deleted,
    groupKey: m.groupKey,
    externalId: m.externalId,
    isInternal: m.isInternal,
    transcript: m.transcript,
    createdAt: m.createdAt.toISOString(),
  }));

  const finalMessages = conversation.contact.isGroup
    ? await waManager.resolveStoredGroupMentions(
        conversation.whatsappNumberId,
        conversation.contact.jid ?? `${conversation.contact.phone.replace(/\D/g, "")}@g.us`,
        id,
        rawMapped,
        conversation.whatsappNumber.phone
      )
    : rawMapped;

  const nextCursor = hasMore && finalMessages.length > 0 ? finalMessages[0].id : null;

  if (before) {
    return NextResponse.json({
      messages: finalMessages,
      hasMore,
      nextCursor,
    });
  }

  // resolve nomes de usuarios e setores citados no metadata da auditoria
  const userIds = new Set<string>();
  const sectorIds = new Set<string>();
  const parsedLogs = auditLogs.map((log) => {
    let meta: { antes?: string | null; depois?: string | null } = {};
    if (log.metadata) {
      try {
        meta = JSON.parse(log.metadata) as { antes?: string | null; depois?: string | null };
      } catch {
        /* ignora metadata invalido */
      }
    }
    if (log.action === AUDIT_ACTIONS.CONVERSA_ATRIBUICAO && meta.depois) userIds.add(meta.depois);
    if (log.action === AUDIT_ACTIONS.CONVERSA_SETOR && meta.depois) sectorIds.add(meta.depois);
    return { log, meta };
  });

  const [users, sectors] = await Promise.all([
    userIds.size > 0
      ? prisma.user.findMany({ where: { id: { in: [...userIds] } }, select: { id: true, name: true } })
      : Promise.resolve([]),
    sectorIds.size > 0
      ? prisma.sector.findMany({ where: { id: { in: [...sectorIds] } }, select: { id: true, name: true } })
      : Promise.resolve([]),
  ]);
  const userMap = new Map(users.map((u) => [u.id, u.name]));
  const sectorMap = new Map(sectors.map((s) => [s.id, s.name]));

  const events = parsedLogs.map(({ log, meta }) => {
    const actor = log.actorName || "Sistema";
    let text = `${actor} atualizou a conversa`;
    if (log.action === AUDIT_ACTIONS.CONVERSA_STATUS) {
      if (meta.depois === "CLOSED") text = `${actor} encerrou o chat`;
      else if (meta.depois === "OPEN" && meta.antes === "CLOSED") text = `${actor} reabriu o chat`;
      else if (meta.depois === "OPEN") text = `${actor} iniciou o atendimento`;
      else if (meta.depois === "PENDING") text = `${actor} colocou o chat como pendente`;
    } else if (log.action === AUDIT_ACTIONS.CONVERSA_ATRIBUICAO) {
      const targetName = meta.depois ? userMap.get(meta.depois) ?? "outro atendente" : null;
      text = targetName ? `${actor} atribuiu o chat para ${targetName}` : `${actor} removeu o atendente`;
    } else if (log.action === AUDIT_ACTIONS.CONVERSA_SETOR) {
      const sectorName = meta.depois ? sectorMap.get(meta.depois) ?? "outro setor" : null;
      text = sectorName ? `${actor} moveu o chat para o setor ${sectorName}` : `${actor} removeu o setor`;
    }
    return {
      id: log.id,
      action: log.action,
      text,
      actorName: log.actorName,
      createdAt: log.createdAt.toISOString(),
    };
  });

  return NextResponse.json({
    conversation: toConversationDTO(conversation),
    messages: finalMessages,
    events,
    hasMore,
    nextCursor,
  });
}

// atualizacao de status (iniciar atendimento/encerrar) e atribuicao de agente
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Nao autenticado" }, { status: 401 });

  const { id } = await params;
  const body = await req.json().catch(() => ({}));

  const existing = await prisma.conversation.findUnique({
    where: { id },
    select: { sectorId: true, status: true, assignedUserId: true },
  });
  if (!existing) return NextResponse.json({ error: "Conversa inexistente." }, { status: 404 });

  const scope = await getSectorScope(session);
  if (!canViewConversation(scope, existing.sectorId)) {
    return NextResponse.json({ error: "Sem permissao para esta conversa." }, { status: 403 });
  }

  const data: {
    status?: string;
    assignedUserId?: string | null;
    sectorId?: string | null;
  } = {};

  if (typeof body.status === "string" && ["PENDING", "OPEN", "CLOSED"].includes(body.status)) {
    data.status = body.status;
  }
  if (body.assignedUserId === null || typeof body.assignedUserId === "string") {
    data.assignedUserId = body.assignedUserId;
  }
  if (body.sectorId === null || typeof body.sectorId === "string") {
    if (!canChangeSector(session)) {
      return NextResponse.json(
        { error: "Apenas administradores movem conversa de setor." },
        { status: 403 }
      );
    }
    data.sectorId = body.sectorId;
  }
  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "Nada para atualizar." }, { status: 400 });
  }

  const updated = await prisma.conversation.update({
    where: { id },
    data: {
      ...data,
      // quem inicia o atendimento assume automaticamente a conversa
      ...(data.status === "OPEN" && !data.assignedUserId ? { assignedUserId: session.sub } : {}),
      // relatorios: quando fechou / voltou a ficar aberta
      ...(data.status === "CLOSED" ? { closedAt: new Date() } : {}),
      ...(data.status === "OPEN" || data.status === "PENDING" ? { closedAt: null } : {}),
    },
    include: conversationInclude,
  });

  // auditoria: registra o que efetivamente mudou (aguarda antes do retorno p/ aparecer no chat)
  if (data.status && data.status !== existing.status) {
    await auditLog({
      action: AUDIT_ACTIONS.CONVERSA_STATUS,
      entity: "Conversation",
      entityId: id,
      detail: `status ${existing.status} -> ${data.status}`,
      session,
      req,
      metadata: { antes: existing.status, depois: data.status },
    });
  }
  if (data.sectorId !== undefined && data.sectorId !== existing.sectorId) {
    await auditLog({
      action: AUDIT_ACTIONS.CONVERSA_SETOR,
      entity: "Conversation",
      entityId: id,
      detail: `setor ${existing.sectorId ?? "-"} -> ${data.sectorId ?? "-"}`,
      session,
      req,
      metadata: { antes: existing.sectorId, depois: data.sectorId },
    });
  }
  if (
    data.assignedUserId !== undefined &&
    data.assignedUserId !== existing.assignedUserId
  ) {
    await auditLog({
      action: AUDIT_ACTIONS.CONVERSA_ATRIBUICAO,
      entity: "Conversation",
      entityId: id,
      detail: `atendente ${existing.assignedUserId ?? "-"} -> ${data.assignedUserId ?? "-"}`,
      session,
      req,
      metadata: { antes: existing.assignedUserId, depois: data.assignedUserId },
    });
  }

  emitRealtime({
    type: "conversation:update",
    conversationId: id,
    sectorId: updated.sectorId,
    status: updated.status,
  });
  return NextResponse.json(toConversationDTO(updated));
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Nao autenticado" }, { status: 401 });
  if (session.role !== "ADMIN") {
    return NextResponse.json({ error: "Apenas administradores excluem conversas." }, { status: 403 });
  }

  const { id } = await params;
  const existing = await prisma.conversation.findUnique({
    where: { id },
    select: {
      id: true,
      sectorId: true,
      status: true,
      contact: { select: { name: true, phone: true } },
    },
  });
  if (!existing) return NextResponse.json({ error: "Conversa inexistente." }, { status: 404 });

  const scope = await getSectorScope(session);
  if (!canViewConversation(scope, existing.sectorId)) {
    return NextResponse.json({ error: "Sem permissao para esta conversa." }, { status: 403 });
  }

  await prisma.conversation.delete({ where: { id } });

  emitRealtime({
    type: "conversation:update",
    conversationId: id,
    sectorId: existing.sectorId,
  });

  void auditLog({
    action: AUDIT_ACTIONS.CONVERSA_EXCLUIDA,
    entity: "Conversation",
    entityId: id,
    detail: `conversa excluida: ${existing.contact.name ?? existing.contact.phone} (${existing.status})`,
    session,
    req,
    metadata: { status: existing.status, sectorId: existing.sectorId },
  });

  return NextResponse.json({ ok: true });
}
