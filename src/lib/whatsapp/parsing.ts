import { downloadMediaMessage, normalizeMessageContent } from "@whiskeysockets/baileys";
import type { IncomingMedia, IncomingMessage, QuotedInfo } from "./types";
import { digitsOnly } from "./jid";

/** messageTimestamp (segundos ou bigint) -> ms */
export function messageTimestampMs(msg: { messageTimestamp?: unknown }): number {
  const ts = msg.messageTimestamp as number | bigint | { toNumber?: () => number } | undefined;
  if (typeof ts === "number" && ts > 0) return ts * 1000;
  if (typeof ts === "bigint") return Number(ts) * 1000;
  if (
    typeof ts === "object" &&
    ts !== null &&
    typeof (ts as { toNumber?: unknown }).toNumber === "function"
  ) {
    return (ts as { toNumber: () => number }).toNumber() * 1000;
  }
  return Date.now();
}

export function unwrapMessageContent(
  raw: unknown
): NonNullable<IncomingMessage["message"]> | null {
  if (!raw || typeof raw !== "object") return null;
  const normalized = normalizeMessageContent(raw as never) as IncomingMessage["message"] | undefined;
  return (normalized ?? (raw as IncomingMessage["message"])) ?? null;
}

export function unwrapMessage(
  msg: IncomingMessage
): NonNullable<IncomingMessage["message"]> | null {
  return unwrapMessageContent(msg.message);
}

export function extractText(msg: IncomingMessage): string {
  const m = unwrapMessage(msg);
  if (!m) return "";
  return (
    m.conversation ??
    m.extendedTextMessage?.text ??
    m.imageMessage?.caption ??
    m.videoMessage?.caption ??
    m.documentMessage?.caption ??
    ""
  );
}

export function extractMentionedJidsFromContent(content: unknown): string[] {
  const m = unwrapMessageContent(content);
  if (!m) return [];
  const cis = [
    m.extendedTextMessage?.contextInfo,
    m.imageMessage?.contextInfo,
    m.videoMessage?.contextInfo,
    m.documentMessage?.contextInfo,
    m.audioMessage?.contextInfo,
  ];
  const out = new Set<string>();
  for (const ci of cis) {
    const list = (ci as { mentionedJid?: unknown } | null | undefined)?.mentionedJid;
    if (Array.isArray(list)) {
      for (const jid of list) {
        if (typeof jid === "string" && jid.includes("@")) out.add(jid);
      }
    }
  }
  return [...out];
}

export function extractMentionedJids(msg: IncomingMessage): string[] {
  return extractMentionedJidsFromContent(msg.message);
}

/** Rotulo curto quando a mensagem citada e midia sem legenda. */
export function quotedMediaLabel(m: NonNullable<IncomingMessage["message"]>): string {
  const extra = m as { stickerMessage?: unknown; ptvMessage?: unknown };
  if (m.imageMessage) return "[Imagem]";
  if (m.videoMessage || extra.ptvMessage) return "[Video]";
  if (m.audioMessage) return "[Audio]";
  if (extra.stickerMessage) return "[Figurinha]";
  if (m.documentMessage) {
    return m.documentMessage.fileName
      ? `[Documento: ${m.documentMessage.fileName}]`
      : "[Documento]";
  }
  return "[Mensagem]";
}

/**
 * Mensagem encaminhada: contextInfo.isForwarded / forwardingScore > 0 em
 * qualquer corpo (o WhatsApp marca com a etiqueta "Encaminhada").
 */
export function detectForwarded(msg: IncomingMessage): boolean {
  const m = unwrapMessage(msg);
  if (!m) return false;
  const cis = [
    m.extendedTextMessage?.contextInfo,
    m.imageMessage?.contextInfo,
    m.videoMessage?.contextInfo,
    m.documentMessage?.contextInfo,
    m.audioMessage?.contextInfo,
  ] as unknown[];
  return cis.some((ci) => {
    const c = ci as { isForwarded?: boolean; forwardingScore?: number } | null | undefined;
    return c?.isForwarded === true || (c?.forwardingScore ?? 0) > 0;
  });
}

/**
 * Extrai a mensagem citada (reply) de qualquer tipo que carregue contextInfo.
 * Devolve trecho curto para exibir na bolha + telefone real de quem falou.
 */
export function extractQuote(msg: IncomingMessage): QuotedInfo | null {
  const m = unwrapMessage(msg);
  if (!m) return null;
  const mExtra = m as {
    stickerMessage?: { contextInfo?: unknown };
    ptvMessage?: { contextInfo?: unknown };
  };
  const ci = (m.extendedTextMessage?.contextInfo ??
    m.imageMessage?.contextInfo ??
    m.videoMessage?.contextInfo ??
    m.documentMessage?.contextInfo ??
    m.audioMessage?.contextInfo ??
    mExtra.stickerMessage?.contextInfo ??
    mExtra.ptvMessage?.contextInfo) as
    | {
        stanzaId?: string | null;
        quotedMessage?: Record<string, unknown>;
        participantPn?: string | null;
        participant?: string | null;
      }
    | null
    | undefined;
  const stanzaId =
    typeof ci?.stanzaId === "string" && ci.stanzaId.trim() ? ci.stanzaId.trim() : null;
  const quoted = unwrapMessageContent(ci?.quotedMessage);
  if (!quoted && !stanzaId) return null;

  let snippet = "";
  let quotedMentionedJids: string[] = [];
  if (quoted) {
    const q = quoted as {
      conversation?: string;
      extendedTextMessage?: { text?: string };
      imageMessage?: { caption?: string };
      videoMessage?: { caption?: string };
      documentMessage?: { caption?: string };
    };
    const rawSnippet =
      q.conversation?.trim() ||
      q.extendedTextMessage?.text?.trim() ||
      q.imageMessage?.caption?.trim() ||
      q.videoMessage?.caption?.trim() ||
      q.documentMessage?.caption?.trim() ||
      quotedMediaLabel(q as never);
    snippet = rawSnippet.slice(0, 200);
    quotedMentionedJids = extractMentionedJidsFromContent(quoted);
  }

  // autor da mensagem citada: PN real primeiro (era LID: o participant costuma
  // ser "@lid"); corta o device (":25") antes dos digitos
  const pnJid = ci?.participantPn || "";
  const anyJid = pnJid || ci?.participant || "";
  const senderDigits = anyJid ? digitsOnly(anyJid.split("@")[0].split(":")[0]) : "";
  return {
    snippet,
    stanzaId,
    sender: senderDigits || null,
    senderJidDigits: senderDigits || null,
    quotedMentionedJids,
  };
}

/**
 * Numero real (PN) do remetente, quando o WhatsApp o informa junto do LID.
 * Ordem: remoteJidAlt > participantPn > senderPn (o WhatsApp usa fontes
 * diferentes por rota de entrega).
 */
export function resolvePhone(msg: IncomingMessage, jid: string, isGroup: boolean): string {
  if (isGroup) {
    // contato do inbox e o proprio grupo (@g.us continua sem "lid")
    return digitsOnly(jid.split("@")[0]);
  }
  const key = msg.key;
  if (!jid.endsWith("@lid")) {
    return digitsOnly(jid.split("@")[0].split(":")[0]);
  }
  const candidates = [key.remoteJidAlt, key.participantPn, key.senderPn];
  for (const cand of candidates) {
    if (typeof cand === "string" && cand.endsWith("@s.whatsapp.net")) {
      const digits = digitsOnly(cand.split("@")[0]);
      if (digits) return digits;
    }
  }
  return digitsOnly(jid.split("@")[0]);
}

/**
 * Baixa a midia da mensagem (quando existir). Retorna null se nao houver
 * midia ou se o download falhar (a mensagem segue como texto).
 */
export async function downloadMessageMedia(msg: unknown): Promise<Buffer | null> {
  try {
    const out = await downloadMediaMessage(
      msg as Parameters<typeof downloadMediaMessage>[0],
      "buffer",
      {}
    );
    return Buffer.isBuffer(out) ? out : null;
  } catch (error) {
    console.error("[whatsapp] falha ao baixar midia:", error);
    return null;
  }
}

export function extractMedia(msg: IncomingMessage): IncomingMedia | null {
  const m = unwrapMessage(msg);
  if (!m) return null;
  if (m.imageMessage?.mimetype) {
    return { mime: m.imageMessage.mimetype, caption: m.imageMessage.caption ?? "", fileName: "" };
  }
  if (m.videoMessage?.mimetype) {
    return { mime: m.videoMessage.mimetype, caption: m.videoMessage.caption ?? "", fileName: "" };
  }
  if (m.audioMessage?.mimetype) {
    return { mime: m.audioMessage.mimetype, caption: "", fileName: "" };
  }
  if (m.documentMessage?.mimetype) {
    return {
      mime: m.documentMessage.mimetype,
      caption: m.documentMessage.caption ?? "",
      fileName: m.documentMessage.fileName ?? "",
    };
  }
  return null;
}
