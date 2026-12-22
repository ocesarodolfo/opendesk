import "server-only";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import type { CachedWaContact, ManagedSession } from "./types";
import { digitsOnly, isHumanName, isLidJid, isPhoneJid, jidDigits, normalizeJid } from "./jid";

// Mantem as sessoes fora do ciclo de hot-reload em desenvolvimento
const globalForWa = globalThis as unknown as {
  __wa_sessions?: Map<string, ManagedSession>;
};

export const sessions: Map<string, ManagedSession> =
  globalForWa.__wa_sessions ?? new Map();
globalForWa.__wa_sessions = sessions;

export function sessionsDir(): string {
  return path.resolve(process.cwd(), process.env.SESSIONS_DIR ?? "./sessions");
}

export function sessionPath(numberId: string): string {
  return path.join(sessionsDir(), numberId);
}

export function recordContactInfo(
  session: ManagedSession | undefined,
  info: {
    id?: string | null;
    jid?: string | null;
    lid?: string | null;
    name?: string | null;
    notify?: string | null;
    verifiedName?: string | null;
  }
): void {
  if (!session) return;
  const pnJid = isPhoneJid(info.jid)
    ? normalizeJid(info.jid!)
    : isPhoneJid(info.id)
      ? normalizeJid(info.id!)
      : null;
  const lidJid = isLidJid(info.lid)
    ? normalizeJid(info.lid!)
    : isLidJid(info.id)
      ? normalizeJid(info.id!)
      : null;

  const pnDigits = jidDigits(pnJid);
  const lidDigits = jidDigits(lidJid);

  if (lidDigits && pnDigits) {
    session.lidToPn.set(lidDigits, pnDigits);
    session.pnToLid.set(pnDigits, lidDigits);
  }

  const keys = [pnDigits, lidDigits].filter(Boolean);
  if (keys.length === 0) return;

  for (const key of keys) {
    const prev = session.contactCache.get(key) ?? {};
    const next: CachedWaContact = {
      name: isHumanName(info.name) ? info.name!.trim() : prev.name,
      notify: isHumanName(info.notify) ? info.notify!.trim() : prev.notify,
      verifiedName: isHumanName(info.verifiedName) ? info.verifiedName!.trim() : prev.verifiedName,
      jid: pnJid ?? prev.jid,
      lid: lidJid ?? prev.lid,
    };
    session.contactCache.set(key, next);
  }
}

export function cachedContactLabel(
  session: ManagedSession | undefined,
  digitsList: string[]
): string | null {
  if (!session) return null;
  for (const d of digitsList) {
    const c = session.contactCache.get(d);
    const label = c?.name || c?.verifiedName || c?.notify;
    if (isHumanName(label)) return label!.trim();
  }
  return null;
}

/**
 * Identidade do PROPRIO numero da sessao, a partir de creds.me:
 * `me.id`/`me.jid` = telefone real (@s.whatsapp.net) e `me.lid` = LID.
 * Necessario para NAO criar conversa consigo mesmo: quando o atendente manda
 * mensagem pelo celular, o sync offline repassa a copia com remoteJid = o
 * LID do proprio numero (stanza `category=peer` sem `recipient`).
 */
export function syncSelfIdentity(session: ManagedSession): void {
  const creds = (
    session.socket as unknown as {
      authState?: { creds?: { me?: { id?: string; jid?: string; lid?: string } | null } };
    }
  ).authState?.creds;
  const me = creds?.me ?? null;
  const pnJid = me?.jid
    ? me.jid
    : me?.id?.endsWith("@s.whatsapp.net")
      ? me.id
      : null;
  session.selfPnDigits = pnJid ? digitsOnly(pnJid.split("@")[0].split(":")[0]) : null;
  // me.lid pode vir com o device junto ("196...:25@lid") — fatia o device,
  // senao o filtro de self-chat nao casa com o remoteJid (sem device)
  const lidJid = me?.lid ?? (me?.id?.endsWith("@lid") ? me.id : null);
  session.selfLidDigits = lidJid ? digitsOnly(lidJid.split("@")[0].split(":")[0]) : null;
}

export async function getSelfDigits(
  numberId: string,
  selfPhoneFallback?: string | null
): Promise<{ selfPnDigits: string | null; selfLidDigits: string | null }> {
  const session = sessions.get(numberId);
  let selfPnDigits = session?.selfPnDigits ?? null;
  const selfLidDigits = session?.selfLidDigits ?? null;

  if (!selfPnDigits) {
    const rawFallback = selfPhoneFallback ? digitsOnly(selfPhoneFallback) : "";
    if (rawFallback) {
      selfPnDigits = rawFallback;
    } else {
      const num = await prisma.whatsAppNumber
        .findUnique({ where: { id: numberId }, select: { phone: true } })
        .catch(() => null);
      selfPnDigits = num?.phone ? digitsOnly(num.phone) : null;
    }
  }
  return { selfPnDigits, selfLidDigits };
}
