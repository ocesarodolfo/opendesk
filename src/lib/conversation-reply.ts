import "server-only";
import { prisma } from "@/lib/prisma";
import { auditLog, AUDIT_ACTIONS, type AuditSession } from "@/lib/audit";
import { emitRealtime } from "@/lib/realtime";

type ReplyConversationContext = {
  id: string;
  status: string;
  assignedUserId: string | null;
  sectorId: string | null;
};

/**
 * Atualiza a conversa apos resposta do atendente:
 * - atualiza `lastMessageAt`;
 * - se estiver `PENDING`, inicia o atendimento (`OPEN`) e limpa `closedAt`;
 * - se estiver sem atendente (`assignedUserId === null`), vincula ao atendente atual;
 * - registra auditoria e emite `conversation:update` quando status ou atribuicao mudarem.
 */
export async function syncConversationOnAgentReply(params: {
  conversation: ReplyConversationContext;
  messageCreatedAt: Date;
  session: NonNullable<AuditSession>;
  req?: { headers: Headers } | null;
}): Promise<string> {
  const { conversation, messageCreatedAt, session, req } = params;
  const nextStatus = conversation.status === "PENDING" ? "OPEN" : conversation.status;
  const nextAssignedUserId = conversation.assignedUserId ?? session.sub;
  const statusChanged = nextStatus !== conversation.status;
  const assignedChanged = nextAssignedUserId !== conversation.assignedUserId;

  await prisma.conversation.update({
    where: { id: conversation.id },
    data: {
      lastMessageAt: messageCreatedAt,
      ...(statusChanged ? { status: nextStatus, closedAt: null } : {}),
      ...(assignedChanged ? { assignedUserId: nextAssignedUserId } : {}),
    },
  });

  if (statusChanged) {
    await auditLog({
      action: AUDIT_ACTIONS.CONVERSA_STATUS,
      entity: "Conversation",
      entityId: conversation.id,
      detail: `status ${conversation.status} -> ${nextStatus}`,
      session,
      req,
      metadata: { antes: conversation.status, depois: nextStatus },
    });
  }

  if (assignedChanged) {
    await auditLog({
      action: AUDIT_ACTIONS.CONVERSA_ATRIBUICAO,
      entity: "Conversation",
      entityId: conversation.id,
      detail: `atendente ${conversation.assignedUserId ?? "-"} -> ${nextAssignedUserId}`,
      session,
      req,
      metadata: { antes: conversation.assignedUserId, depois: nextAssignedUserId },
    });
  }

  if (statusChanged || assignedChanged) {
    emitRealtime({
      type: "conversation:update",
      conversationId: conversation.id,
      sectorId: conversation.sectorId,
      status: nextStatus,
    });
  }

  return nextStatus;
}
