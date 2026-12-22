import type makeWASocket from "@whiskeysockets/baileys";

export type NumberStatus = "DISCONNECTED" | "CONNECTING" | "CONNECTED";

export type IncomingMessage = {
  key: {
    remoteJid?: string | null;
    remoteJidAlt?: string | null;
    fromMe?: boolean;
    id?: string | null;
    // em grupos (@g.us): jid do participante que enviou a mensagem
    participant?: string | null;
    // numero real (p/lid) vindo da wire do WhatsApp (nova era LID)
    senderPn?: string | null;
    participantPn?: string | null;
  };
  message?:
    | {
        conversation?: string;
        extendedTextMessage?: { text?: string; contextInfo?: unknown };
        imageMessage?: { mimetype?: string; caption?: string; contextInfo?: unknown };
        videoMessage?: { mimetype?: string; caption?: string; contextInfo?: unknown };
        audioMessage?: { mimetype?: string; contextInfo?: unknown };
        documentMessage?: {
          mimetype?: string;
          caption?: string;
          fileName?: string;
          contextInfo?: unknown;
        };
        // reacoes chegam como protocolMessage (type 3) com a chave da message original
        protocolMessage?: {
          type?: number;
          key?: { remoteJid?: string | null; id?: string | null; participant?: string | null };
          text?: string;
          timestampMs?: string | number | { toNumber?: () => number };
        };
      }
    | null;
  messageTimestamp?: unknown;
  pushName?: string | null;
};

// mensagem citada (reply do WhatsApp) reduzida para exibicao
export type QuotedInfo = {
  snippet: string;
  // id (stanzaId) da mensagem original no WhatsApp
  stanzaId: string | null;
  // digitos do autor da mensagem citada (PN quando o WhatsApp informa;
  // senao LID). Pode nao ser formatavel como telefone — exibido no UI
  sender: string | null;
  // digitos normalizados do jid do autor (p/ casar com mensagens anteriores
  // da mesma conversa e resolver o nome de quem falou)
  senderJidDigits: string | null;
  // jids mencionados dentro da propria mensagem citada
  quotedMentionedJids: string[];
};

export type IncomingMedia = { mime: string; caption: string; fileName: string };

export type GroupMemberDTO = {
  jid: string;
  phoneJid: string | null;
  lid: string | null;
  phone: string | null;
  name: string;
  role: "superadmin" | "admin" | "member";
  isSelf: boolean;
};

export type GroupInfoDTO = {
  subject: string | null;
  description: string | null;
  size: number;
  addressingMode: "lid" | "pn" | null;
  connected: boolean;
  fallbackFromHistory: boolean;
  members: GroupMemberDTO[];
};

export type OutgoingMentionInput = {
  jid: string;
  displayName: string;
};

export type QuotedSendInput = {
  externalId: string;
  fromMe: boolean;
  participant?: string | null;
  text?: string | null;
};

export type GroupParticipantLite = {
  id: string;
  jid?: string;
  lid?: string;
  admin?: "admin" | "superadmin" | null;
  name?: string;
  notify?: string;
  verifiedName?: string;
};

export type GroupMetaLite = {
  id: string;
  addressingMode?: "lid" | "pn";
  subject?: string;
  desc?: string;
  owner?: string;
  ownerJid?: string;
  size?: number;
  participants: GroupParticipantLite[];
};

export type CachedWaContact = {
  name?: string;
  notify?: string;
  verifiedName?: string;
  jid?: string;
  lid?: string;
};

export type ManagedSession = {
  socket: ReturnType<typeof makeWASocket>;
  status: NumberStatus;
  qr: string | null;
  // identidade do PROPRIO numero da sessao (para descartar sync de
  // mensagens enviadas pelo celular, que chegam com remoteJid = nos mesmos)
  selfPnDigits?: string | null;
  selfLidDigits?: string | null;
  groupMetaCache: Map<string, { meta: GroupMetaLite; fetchedAt: number }>;
  contactCache: Map<string, CachedWaContact>;
  lidToPn: Map<string, string>;
  pnToLid: Map<string, string>;
  reconnectTimer?: ReturnType<typeof setTimeout>;
  stopping?: boolean;
};
