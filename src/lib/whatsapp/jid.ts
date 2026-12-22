export const RAW_MENTION_TEST_RE = /(?<![\w.+-])@\d{10,20}(?!\d)/;
export const RAW_MENTION_FIND_RE = /(?<![\w.+-])@(\d{10,20})(?!\d)/g;

export function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

/** jid sem variantes de device/usuario: "55279...:25@s.whatsapp.net" -> "55279...@s.whatsapp.net" */
export function normalizeJid(jid: string): string | null {
  const [user = "", server = ""] = jid.split("@");
  if (!user || !server) return null;
  return `${user.split(":")[0]}@${server}`;
}

export function jidDigits(jid?: string | null): string {
  if (!jid) return "";
  return digitsOnly(jid.split("@")[0].split(":")[0]);
}

export function isPhoneJid(jid?: string | null): boolean {
  return typeof jid === "string" && jid.endsWith("@s.whatsapp.net");
}

export function isLidJid(jid?: string | null): boolean {
  return typeof jid === "string" && jid.endsWith("@lid");
}

export function formatPhoneDisplay(d: string): string {
  if (d.length === 13) return `+${d.slice(0, 2)} (${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`;
  if (d.length === 12) return `+${d.slice(0, 2)} (${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}`;
  return `+${d}`;
}

export function isHumanName(v?: string | null): boolean {
  const trimmed = v?.trim() ?? "";
  if (!trimmed) return false;
  return !/^\+?\d[\d\s()-]*$/.test(trimmed);
}

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
