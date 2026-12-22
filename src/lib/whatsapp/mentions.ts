import "server-only";
import { prisma } from "@/lib/prisma";
import type {
  GroupMemberDTO,
  GroupMetaLite,
  GroupParticipantLite,
  OutgoingMentionInput,
} from "./types";
import {
  escapeRegex,
  formatPhoneDisplay,
  isHumanName,
  isLidJid,
  isPhoneJid,
  jidDigits,
  normalizeJid,
  RAW_MENTION_FIND_RE,
} from "./jid";
import { cachedContactLabel, getSelfDigits, recordContactInfo, sessions } from "./state";

const GROUP_META_TTL_MS = 5 * 60 * 1000;

/**
 * Converte mencoes "@Nome" digitadas pelo atendente no formato wire do WhatsApp
 * ("@<digitos_do_jid>") e devolve a lista de JIDs para `contextInfo.mentionedJid`.
 */
export function buildWireMentionText(
  displayText: string,
  mentions: OutgoingMentionInput[]
): { wireText: string; mentionedJids: string[] } {
  if (!displayText || !mentions?.length) {
    return { wireText: displayText, mentionedJids: [] };
  }

  const deduped = new Map<string, { jid: string; displayName: string; digits: string }>();
  for (const m of mentions) {
    if (!m || typeof m.jid !== "string" || typeof m.displayName !== "string") continue;
    const normJid = normalizeJid(m.jid) ?? m.jid.trim();
    const displayName = m.displayName.trim();
    const digits = jidDigits(normJid);
    if (!normJid.includes("@") || !displayName || !digits) continue;
    const key = `${normJid.toLowerCase()}::${displayName.toLowerCase()}`;
    if (!deduped.has(key)) {
      deduped.set(key, { jid: normJid, displayName, digits });
    }
  }

  const sorted = [...deduped.values()].sort(
    (a, b) => b.displayName.length - a.displayName.length
  );

  let wireText = displayText;
  const mentionedSet = new Set<string>();

  for (const item of sorted) {
    const re = new RegExp(
      `(?<![\\w.+-])@${escapeRegex(item.displayName)}(?![\\wÀ-ÿ])`,
      "gi"
    );
    let matched = false;
    wireText = wireText.replace(re, () => {
      matched = true;
      return `@${item.digits}`;
    });
    if (matched) {
      mentionedSet.add(item.jid);
    }
  }

  return { wireText, mentionedJids: [...mentionedSet] };
}

export type ParticipantDirectoryEntry = {
  mentionLabel: string;
  memberName: string;
  phone: string | null;
  phoneJid: string | null;
  lid: string | null;
  primaryJid: string;
  role: "superadmin" | "admin" | "member";
  isSelf: boolean;
};

export type GroupParticipantDirectory = {
  meta: GroupMetaLite | null;
  connected: boolean;
  byDigits: Map<string, ParticipantDirectoryEntry>;
  members: GroupMemberDTO[];
};

export async function getGroupMetadata(
  numberId: string,
  groupJid: string,
  opts?: { force?: boolean }
): Promise<GroupMetaLite | null> {
  const session = sessions.get(numberId);
  if (!session || session.status !== "CONNECTED") return null;

  const cached = session.groupMetaCache.get(groupJid);
  if (!opts?.force && cached && Date.now() - cached.fetchedAt < GROUP_META_TTL_MS) {
    return cached.meta;
  }

  try {
    const raw = (await session.socket.groupMetadata(groupJid)) as unknown as GroupMetaLite;
    if (!raw) return cached?.meta ?? null;

    for (const p of raw.participants ?? []) {
      recordContactInfo(session, {
        id: p.id,
        jid: p.jid,
        lid: p.lid,
        name: p.name,
        notify: p.notify,
        verifiedName: p.verifiedName,
      });
    }

    session.groupMetaCache.set(groupJid, { meta: raw, fetchedAt: Date.now() });
    return raw;
  } catch {
    return cached?.meta ?? null;
  }
}

export function pickRole(
  p: GroupParticipantLite,
  meta: GroupMetaLite
): "superadmin" | "admin" | "member" {
  if (p.admin === "superadmin") return "superadmin";
  const ownerDigits = jidDigits(meta.ownerJid) || jidDigits(meta.owner);
  const pDigits = [jidDigits(p.jid), jidDigits(p.lid), jidDigits(p.id)].filter(Boolean);
  if (ownerDigits && pDigits.includes(ownerDigits)) return "superadmin";
  if (p.admin === "admin") return "admin";
  return "member";
}

export function sortMembers(members: GroupMemberDTO[]): GroupMemberDTO[] {
  const roleRank = { superadmin: 0, admin: 1, member: 2 };
  return [...members].sort((a, b) => {
    if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
    if (roleRank[a.role] !== roleRank[b.role]) return roleRank[a.role] - roleRank[b.role];
    return a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" });
  });
}

export async function buildGroupParticipantDirectory(
  numberId: string,
  groupJid: string,
  conversationId: string | null,
  opts?: { force?: boolean; groupMeta?: GroupMetaLite | null; selfPhoneFallback?: string | null }
): Promise<GroupParticipantDirectory> {
  const session = sessions.get(numberId);
  const connected = Boolean(session && session.status === "CONNECTED");
  const meta =
    opts?.groupMeta !== undefined
      ? opts.groupMeta
      : await getGroupMetadata(numberId, groupJid, { force: opts?.force });
  const { selfPnDigits, selfLidDigits } = await getSelfDigits(numberId, opts?.selfPhoneFallback);

  const byDigits = new Map<string, ParticipantDirectoryEntry>();
  const recentSenderNames = new Map<string, string>();

  if (conversationId) {
    const msgs = await prisma.message.findMany({
      where: { conversationId, senderJid: { not: null }, senderName: { not: null } },
      orderBy: { createdAt: "desc" },
      take: 500,
      select: { senderJid: true, senderName: true },
    });
    for (const m of msgs) {
      const d = jidDigits(m.senderJid);
      if (d && !recentSenderNames.has(d) && isHumanName(m.senderName)) {
        recentSenderNames.set(d, m.senderName!.trim());
      }
    }
  }

  if (meta && (meta.participants?.length ?? 0) > 0) {
    const allJids = new Set<string>();
    const allPhones = new Set<string>();

    for (const p of meta.participants) {
      const idNorm = normalizeJid(p.id) ?? p.id;
      const pJid = isPhoneJid(p.jid) ? normalizeJid(p.jid!) : isPhoneJid(idNorm) ? idNorm : null;
      const pLid = isLidJid(p.lid) ? normalizeJid(p.lid!) : isLidJid(idNorm) ? idNorm : null;
      const lidD = jidDigits(pLid);
      const pnD = jidDigits(pJid) || (lidD ? session?.lidToPn.get(lidD) ?? "" : "");

      if (pJid) allJids.add(pJid);
      if (pLid) allJids.add(pLid);
      if (pnD) {
        allPhones.add(pnD);
        allJids.add(`${pnD}@s.whatsapp.net`);
      }
      if (lidD) allPhones.add(lidD);
    }

    const dbContacts =
      allJids.size > 0 || allPhones.size > 0
        ? await prisma.contact.findMany({
            where: {
              isGroup: false,
              OR: [
                ...(allJids.size > 0 ? [{ jid: { in: [...allJids] } }] : []),
                ...(allPhones.size > 0 ? [{ phone: { in: [...allPhones] } }] : []),
              ],
            },
            select: { jid: true, phone: true, name: true, pushName: true },
          })
        : [];

    const dbByJid = new Map<string, (typeof dbContacts)[number]>();
    const dbByPhone = new Map<string, (typeof dbContacts)[number]>();
    for (const c of dbContacts) {
      if (c.jid) dbByJid.set(normalizeJid(c.jid) ?? c.jid, c);
      if (c.phone) dbByPhone.set(c.phone, c);
    }

    const members: GroupMemberDTO[] = [];
    const seenPrimary = new Set<string>();

    for (const p of meta.participants) {
      const idNorm = normalizeJid(p.id) ?? p.id;
      const rawLid = isLidJid(p.lid) ? normalizeJid(p.lid!) : isLidJid(idNorm) ? idNorm : null;
      const lidDigits = jidDigits(rawLid);
      const mappedPn = lidDigits ? session?.lidToPn.get(lidDigits) ?? null : null;

      let phoneJid = isPhoneJid(p.jid) ? normalizeJid(p.jid!) : isPhoneJid(idNorm) ? idNorm : null;
      const pnDigits = jidDigits(phoneJid) || mappedPn || null;
      if (!phoneJid && pnDigits) {
        phoneJid = `${pnDigits}@s.whatsapp.net`;
      }
      const mappedLid = !rawLid && pnDigits ? session?.pnToLid.get(pnDigits) ?? null : null;
      const lid = rawLid ?? (mappedLid ? `${mappedLid}@lid` : null);
      const finalLidDigits = jidDigits(lid);

      const primaryJid =
        (meta.addressingMode === "lid" ? lid ?? phoneJid : phoneJid ?? lid) ?? idNorm;
      if (seenPrimary.has(primaryJid)) continue;
      seenPrimary.add(primaryJid);

      const digitsKeys = [
        ...new Set([pnDigits, finalLidDigits, jidDigits(idNorm)].filter(Boolean) as string[]),
      ];
      const isSelf = Boolean(
        (selfPnDigits && digitsKeys.includes(selfPnDigits)) ||
          (selfLidDigits && digitsKeys.includes(selfLidDigits))
      );

      const dbHit =
        (phoneJid && dbByJid.get(phoneJid)) ||
        (lid && dbByJid.get(lid)) ||
        (pnDigits && dbByPhone.get(pnDigits)) ||
        (finalLidDigits && dbByPhone.get(finalLidDigits)) ||
        null;

      const dbName =
        (isHumanName(dbHit?.name) ? dbHit!.name!.trim() : null) ||
        (isHumanName(dbHit?.pushName) ? dbHit!.pushName!.trim() : null);

      const cacheName = cachedContactLabel(session, digitsKeys);
      const participantName =
        (isHumanName(p.name) ? p.name!.trim() : null) ||
        (isHumanName(p.verifiedName) ? p.verifiedName!.trim() : null) ||
        (isHumanName(p.notify) ? p.notify!.trim() : null);
      const histName = digitsKeys.map((k) => recentSenderNames.get(k)).find(Boolean) ?? null;

      const resolvedHuman = dbName || cacheName || participantName || histName;
      const memberName =
        resolvedHuman ||
        (pnDigits ? formatPhoneDisplay(pnDigits) : null) ||
        (isSelf ? "Você" : digitsKeys[0] || primaryJid);
      const mentionLabel = isSelf ? "Você" : memberName;
      const role = pickRole(p, meta);

      const entry: ParticipantDirectoryEntry = {
        mentionLabel,
        memberName,
        phone: pnDigits,
        phoneJid,
        lid,
        primaryJid,
        role,
        isSelf,
      };
      for (const k of digitsKeys) {
        byDigits.set(k, entry);
      }

      members.push({
        jid: primaryJid,
        phoneJid,
        lid,
        phone: pnDigits,
        name: memberName,
        role,
        isSelf,
      });
    }

    return { meta, connected, byDigits, members: sortMembers(members) };
  }

  // Fallback quando desconectado ou sem groupMetadata: usa participantes vistos no historico
  const historyMembers: GroupMemberDTO[] = [];
  if (conversationId) {
    const historyRows = await prisma.message.findMany({
      where: { conversationId, senderJid: { not: null } },
      orderBy: { createdAt: "desc" },
      take: 500,
      select: { senderJid: true, senderName: true },
    });

    const uniqueByDigits = new Map<string, { jid: string; name: string | null }>();
    for (const row of historyRows) {
      if (!row.senderJid) continue;
      const d = jidDigits(row.senderJid);
      if (!d) continue;
      const prev = uniqueByDigits.get(d);
      const candidateName = isHumanName(row.senderName) ? row.senderName!.trim() : null;
      if (!prev) {
        uniqueByDigits.set(d, {
          jid: normalizeJid(row.senderJid) ?? row.senderJid,
          name: candidateName,
        });
      } else if (!prev.name && candidateName) {
        prev.name = candidateName;
      }
    }

    const histJids = [...uniqueByDigits.values()].map((v) => v.jid);
    const histDigits = [...uniqueByDigits.keys()];
    const dbContacts =
      histJids.length > 0
        ? await prisma.contact.findMany({
            where: {
              isGroup: false,
              OR: [{ jid: { in: histJids } }, { phone: { in: histDigits } }],
            },
            select: { jid: true, phone: true, name: true, pushName: true },
          })
        : [];

    for (const [d, info] of uniqueByDigits.entries()) {
      const pnD = isPhoneJid(info.jid) ? d : session?.lidToPn.get(d) ?? null;
      const lid = isLidJid(info.jid) ? info.jid : null;
      const phoneJid = isPhoneJid(info.jid) ? info.jid : pnD ? `${pnD}@s.whatsapp.net` : null;
      const isSelf = Boolean(
        (selfPnDigits && (d === selfPnDigits || pnD === selfPnDigits)) ||
          (selfLidDigits && d === selfLidDigits)
      );
      const dbHit = dbContacts.find(
        (c) => c.jid === info.jid || c.phone === d || (pnD && c.phone === pnD)
      );
      const dbName =
        (isHumanName(dbHit?.name) ? dbHit!.name!.trim() : null) ||
        (isHumanName(dbHit?.pushName) ? dbHit!.pushName!.trim() : null);
      const cacheName = cachedContactLabel(session, pnD ? [d, pnD] : [d]);
      const memberName =
        dbName ||
        cacheName ||
        info.name ||
        (pnD ? formatPhoneDisplay(pnD) : null) ||
        (isSelf ? "Você" : d);
      const mentionLabel = isSelf ? "Você" : memberName;

      const entry: ParticipantDirectoryEntry = {
        mentionLabel,
        memberName,
        phone: pnD,
        phoneJid,
        lid,
        primaryJid: info.jid,
        role: "member",
        isSelf,
      };
      byDigits.set(d, entry);
      if (pnD) byDigits.set(pnD, entry);

      historyMembers.push({
        jid: info.jid,
        phoneJid,
        lid,
        phone: pnD,
        name: memberName,
        role: "member",
        isSelf,
      });
    }
  }

  return { meta: null, connected, byDigits, members: sortMembers(historyMembers) };
}

export function replaceMentionTokens(text: string, labels: Map<string, string>): string {
  if (!text || labels.size === 0) return text;
  let resolved = text;
  for (const [digits, label] of labels.entries()) {
    const re = new RegExp(`(?<![\\w.+-])@${digits}(?!\\d)`, "g");
    resolved = resolved.replace(re, () => `@${label}`);
  }
  return resolved;
}

/**
 * Converte mencoes "@176398668947474" (LID ou telefone) no nome do participante/contato
 * (ou "Você" quando for o proprio numero conectado) usando groupMetadata, cache de contatos,
 * banco de contatos e historico do grupo.
 */
export async function resolveTextMentions(
  numberId: string,
  text: string,
  opts?: {
    mentionedJids?: string[];
    groupJid?: string | null;
    conversationId?: string | null;
    groupMeta?: GroupMetaLite | null;
    selfPhoneFallback?: string | null;
  }
): Promise<string> {
  if (!text || !text.includes("@")) return text;

  const jids = opts?.mentionedJids ?? [];
  const rawTokens = new Set<string>();
  for (const m of text.matchAll(RAW_MENTION_FIND_RE)) {
    if (m[1]) rawTokens.add(m[1]);
  }
  if (jids.length === 0 && rawTokens.size === 0) return text;

  const session = sessions.get(numberId);
  const { selfPnDigits, selfLidDigits } = await getSelfDigits(numberId, opts?.selfPhoneFallback);

  const directory = opts?.groupJid
    ? await buildGroupParticipantDirectory(numberId, opts.groupJid, opts.conversationId ?? null, {
        groupMeta: opts.groupMeta,
        selfPhoneFallback: opts.selfPhoneFallback,
      })
    : null;

  const targetMap = new Map<string, string | null>(); // digits -> normJid|null
  for (const jid of jids) {
    const d = jidDigits(jid);
    if (d) targetMap.set(d, normalizeJid(jid) ?? jid);
  }
  for (const d of rawTokens) {
    if (!targetMap.has(d)) targetMap.set(d, null);
  }

  const labels = new Map<string, string>();
  const unresolved: { digits: string; normJid: string | null; pnDigits: string | null }[] = [];

  for (const [digits, normJid] of targetMap.entries()) {
    if ((selfLidDigits && digits === selfLidDigits) || (selfPnDigits && digits === selfPnDigits)) {
      labels.set(digits, "Você");
      continue;
    }

    const dirHit = directory?.byDigits.get(digits);
    if (dirHit) {
      labels.set(digits, dirHit.mentionLabel);
      continue;
    }

    const mappedPn =
      (isPhoneJid(normJid) ? digits : null) ?? session?.lidToPn.get(digits) ?? null;
    unresolved.push({ digits, normJid, pnDigits: mappedPn });
  }

  if (unresolved.length > 0) {
    const queryJids = new Set<string>();
    const queryPhones = new Set<string>();
    for (const u of unresolved) {
      if (u.normJid) queryJids.add(u.normJid);
      queryPhones.add(u.digits);
      if (u.pnDigits) {
        queryPhones.add(u.pnDigits);
        queryJids.add(`${u.pnDigits}@s.whatsapp.net`);
      }
    }

    const [contacts, fallbackMsgs] = await Promise.all([
      prisma.contact.findMany({
        where: {
          isGroup: false,
          OR: [
            ...(queryJids.size > 0 ? [{ jid: { in: [...queryJids] } }] : []),
            { phone: { in: [...queryPhones] } },
          ],
        },
        select: { jid: true, phone: true, name: true, pushName: true },
      }),
      prisma.message.findMany({
        where: {
          senderName: { not: null },
          OR: [...queryPhones].map((d) => ({ senderJid: { contains: d } })),
        },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: { conversationId: true, senderJid: true, senderName: true },
      }),
    ]);

    for (const u of unresolved) {
      const contactHit = contacts.find(
        (c) =>
          (u.normJid && c.jid === u.normJid) ||
          c.phone === u.digits ||
          (u.pnDigits && (c.phone === u.pnDigits || c.jid === `${u.pnDigits}@s.whatsapp.net`))
      );
      const dbLabel =
        (isHumanName(contactHit?.name) ? contactHit!.name!.trim() : null) ||
        (isHumanName(contactHit?.pushName) ? contactHit!.pushName!.trim() : null);
      if (dbLabel) {
        labels.set(u.digits, dbLabel);
        continue;
      }

      const cacheLabel = cachedContactLabel(
        session,
        u.pnDigits ? [u.digits, u.pnDigits] : [u.digits]
      );
      if (cacheLabel) {
        labels.set(u.digits, cacheLabel);
        continue;
      }

      const candidates = fallbackMsgs.filter((m) => {
        const sd = jidDigits(m.senderJid);
        return (sd === u.digits || (u.pnDigits && sd === u.pnDigits)) && isHumanName(m.senderName);
      });
      const sameConvHit = opts?.conversationId
        ? candidates.find((m) => m.conversationId === opts.conversationId)
        : undefined;
      const msgHit = sameConvHit ?? candidates[0];
      if (msgHit?.senderName) {
        labels.set(u.digits, msgHit.senderName.trim());
        continue;
      }

      const pnFromContact =
        contactHit && isPhoneJid(contactHit.jid) ? jidDigits(contactHit.jid) : null;
      const knownPn = u.pnDigits || pnFromContact;
      if (knownPn) {
        labels.set(u.digits, formatPhoneDisplay(knownPn));
      }
    }
  }

  return replaceMentionTokens(text, labels);
}
