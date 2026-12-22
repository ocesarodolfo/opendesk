export type QuoteMatchMessage = {
  id: string;
  direction: "INCOMING" | "OUTGOING";
  content: string;
  mediaUrl?: string | null;
  mediaType?: string | null;
  fileName?: string | null;
  senderName?: string | null;
  externalId?: string | null;
  quotedSnippet?: string | null;
  quotedSenderName?: string | null;
  quotedMessageId?: string | null;
  quotedExternalId?: string | null;
};

type MediaPlaceholder =
  | { kind: "image" }
  | { kind: "video" }
  | { kind: "audio" }
  | { kind: "sticker" }
  | { kind: "document"; fileName: string | null }
  | { kind: "any" };

function parseMediaPlaceholder(snippet: string): MediaPlaceholder | null {
  const trimmed = snippet.trim();
  const lower = trimmed.toLowerCase();

  if (lower === "[imagem]") return { kind: "image" };
  if (lower === "[video]" || lower === "[vídeo]") return { kind: "video" };
  if (lower === "[audio]" || lower === "[áudio]") return { kind: "audio" };
  if (lower === "[figurinha]") return { kind: "sticker" };
  if (lower === "[documento]") return { kind: "document", fileName: null };
  if (lower.startsWith("[documento:") && trimmed.endsWith("]")) {
    const fileName = trimmed.slice("[documento:".length, -1).trim();
    return { kind: "document", fileName: fileName || null };
  }
  if (lower === "[mensagem]" || lower === "mídia" || lower === "midia") {
    return { kind: "any" };
  }
  return null;
}

function isAuthorMatch(
  candidate: QuoteMatchMessage,
  quotedMsg: QuoteMatchMessage
): boolean {
  const qName = quotedMsg.quotedSenderName?.trim();
  if (!qName) return false;
  if (qName === "Você") return candidate.direction === "OUTGOING";
  if (candidate.senderName) {
    return candidate.senderName.trim().toLowerCase() === qName.toLowerCase();
  }
  return candidate.direction === "INCOMING";
}

function matchesPlaceholder(
  candidate: QuoteMatchMessage,
  placeholder: MediaPlaceholder
): boolean {
  const mt = (candidate.mediaType ?? "").toLowerCase();
  const hasMedia = Boolean(candidate.mediaUrl || mt || candidate.fileName);

  switch (placeholder.kind) {
    case "image":
      return mt.startsWith("image/");
    case "video":
      return mt.startsWith("video/");
    case "audio":
      return mt.startsWith("audio/");
    case "sticker":
      return mt === "image/webp" || mt === "video/webp";
    case "document": {
      const isMediaNonDoc =
        mt.startsWith("image/") || mt.startsWith("video/") || mt.startsWith("audio/");
      if (placeholder.fileName) {
        const target = placeholder.fileName.toLowerCase();
        const actual = (candidate.fileName ?? "").trim().toLowerCase();
        return Boolean(actual) && (actual === target || actual.includes(target));
      }
      return (Boolean(candidate.mediaUrl) && !isMediaNonDoc) || Boolean(candidate.fileName);
    }
    case "any":
      return hasMedia;
  }
}

function normalizeText(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(/\s+/g, " ").trim();
}

function stripAgentPrefix(value: string): string {
  return value.replace(/^\[[^\]\n]{1,80}\]\s*/, "").trim();
}

function normalizeMentions(value: string): string {
  return value
    .replace(/@\+\d{1,3}\s?\(\d{2}\)\s?\d{4,5}-\d{4}/g, "@_")
    .replace(/@\d{10,20}(?!\d)/g, "@_")
    .replace(/@[^\s]+/g, "@_");
}

function matchesTextVariant(candidate: string, snippet: string): boolean {
  if (!candidate || !snippet) return false;
  if (candidate === snippet) return true;
  if (snippet.length >= 6 && (candidate.startsWith(snippet) || candidate.includes(snippet))) {
    return true;
  }
  return false;
}

function matchesTextStrong(
  candidate: QuoteMatchMessage,
  normSnippet: string,
  strippedSnippet: string
): boolean {
  const normContent = normalizeText(candidate.content);
  if (normContent) {
    if (matchesTextVariant(normContent, normSnippet)) return true;
    const strippedContent = stripAgentPrefix(normContent);
    if (strippedSnippet && matchesTextVariant(strippedContent, strippedSnippet)) {
      return true;
    }
  }
  const normFile = normalizeText(candidate.fileName ?? "");
  if (normFile && (normFile === normSnippet || normFile.startsWith(normSnippet))) {
    return true;
  }
  return false;
}

function matchesTextMentionTolerant(
  candidate: QuoteMatchMessage,
  normSnippet: string,
  snippetMentionNorm: string,
  snippetNonMentionLen: number
): boolean {
  if (snippetNonMentionLen < 6) return false;
  const normContent = normalizeText(candidate.content);
  if (!normContent) return false;
  if (!normSnippet.includes("@") && !normContent.includes("@")) return false;

  const contentMentionNorm = normalizeMentions(normContent);
  return (
    contentMentionNorm === snippetMentionNorm ||
    contentMentionNorm.startsWith(snippetMentionNorm)
  );
}

/**
 * Localiza a mensagem original citada por `quotedMsg`.
 * Ordem: ID local exato -> stanzaId (externalId) -> fallback textual/midia para historico antigo.
 */
export function findQuotedMessage<T extends QuoteMatchMessage>(
  messages: T[],
  quotedMsg: T
): T | undefined {
  // Tier 1: ID local exato (respostas enviadas pelo painel ou vinculadas no ingest)
  if (quotedMsg.quotedMessageId) {
    const exact = messages.find(
      (m) => m.id === quotedMsg.quotedMessageId && m.id !== quotedMsg.id
    );
    if (exact) return exact;
  }

  // Tier 2: stanzaId exato do WhatsApp (externalId)
  if (quotedMsg.quotedExternalId) {
    const exactExt = messages.find(
      (m) => m.externalId === quotedMsg.quotedExternalId && m.id !== quotedMsg.id
    );
    if (exactExt) return exactExt;
  }

  // Tier 3: fallback por snippet/tipo para mensagens antigas sem IDs gravados
  const snippet = quotedMsg.quotedSnippet?.trim();
  if (!snippet) return undefined;

  const currentIdx = messages.findIndex((m) => m.id === quotedMsg.id);
  const preceding: number[] = [];
  const following: number[] = [];

  if (currentIdx >= 0) {
    for (let i = currentIdx - 1; i >= 0; i -= 1) preceding.push(i);
    for (let i = currentIdx + 1; i < messages.length; i += 1) following.push(i);
  } else {
    for (let i = messages.length - 1; i >= 0; i -= 1) preceding.push(i);
  }

  const placeholder = parseMediaPlaceholder(snippet);
  if (placeholder) {
    const pickBestMedia = (indices: number[]): T | undefined => {
      let best: { msg: T; score: number } | undefined;
      for (const idx of indices) {
        const m = messages[idx];
        if (m.id === quotedMsg.id) continue;
        if (!matchesPlaceholder(m, placeholder)) continue;

        const authorOk = isAuthorMatch(m, quotedMsg);
        const noCaption = !m.content.trim();
        let score = 0;
        if (authorOk && noCaption) score = 4;
        else if (authorOk) score = 3;
        else if (noCaption) score = 2;
        else score = 1;

        if (placeholder.kind === "image" && (m.mediaType ?? "").toLowerCase() !== "image/webp") {
          score += 0.5;
        }

        if (!best || score > best.score) {
          best = { msg: m, score };
          if (score === 4.5 || (placeholder.kind !== "image" && score === 4)) {
            return m;
          }
        }
      }
      return best?.msg;
    };

    return pickBestMedia(preceding) ?? pickBestMedia(following);
  }

  const normSnippet = normalizeText(snippet);
  const strippedSnippet = stripAgentPrefix(normSnippet);

  const pickFirstMatch = (
    indices: number[],
    predicate: (m: T) => boolean
  ): T | undefined => {
    let fallback: T | undefined;
    for (const idx of indices) {
      const m = messages[idx];
      if (m.id === quotedMsg.id) continue;
      if (!predicate(m)) continue;
      if (isAuthorMatch(m, quotedMsg)) return m;
      if (!fallback) fallback = m;
    }
    return fallback;
  };

  const strongMatch = (m: T) => matchesTextStrong(m, normSnippet, strippedSnippet);
  const strongHit =
    pickFirstMatch(preceding, strongMatch) ?? pickFirstMatch(following, strongMatch);
  if (strongHit) return strongHit;

  const snippetMentionNorm = normalizeMentions(normSnippet);
  const snippetNonMentionLen = snippetMentionNorm.replace(/@_/g, "").trim().length;
  const tolerantMatch = (m: T) =>
    matchesTextMentionTolerant(m, normSnippet, snippetMentionNorm, snippetNonMentionLen);
  return (
    pickFirstMatch(preceding, tolerantMatch) ?? pickFirstMatch(following, tolerantMatch)
  );
}
