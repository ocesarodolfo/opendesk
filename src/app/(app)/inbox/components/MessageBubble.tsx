"use client";

import { Fragment, useRef, useState } from "react";
import { History, Lock } from "lucide-react";
import {
  IconBan,
  IconFile,
  IconTrash,
  IconPlus,
  IconClock,
  IconForward,
  IconSmile,
} from "@/components/icons";
import { AudioBubblePlayer } from "./AudioBubblePlayer";
import { findQuotedMessage } from "./quote-match";

export type AuditEventItem = {
  id: string;
  action: string;
  text: string;
  actorName: string | null;
  createdAt: string;
};

/* =========================================================================
   TIPOS compartilhados da bolha de mensagem
   ========================================================================= */
export type MessageItem = {
  id: string;
  direction: "INCOMING" | "OUTGOING";
  content: string;
  createdAt: string;
  status: string;
  mediaUrl?: string | null;
  mediaType?: string | null;
  fileName?: string | null;
  senderName?: string | null;
  sentByUserId?: string | null;
  quotedSnippet?: string | null;
  quotedSender?: string | null;
  /** nome resolvido do autor da mensagem citada (grupo/participante/contato) */
  quotedSenderName?: string | null;
  /** id local (Message.id) da mensagem citada, quando disponivel */
  quotedMessageId?: string | null;
  /** stanzaId do WhatsApp (externalId da mensagem citada) */
  quotedExternalId?: string | null;
  reaction?: string | null;
  reactionMine?: boolean | null;
  /** envio otimista: bolha temporaria que ainda nao tinha confirmacao do servidor */
  pending?: boolean;
  /** mensagem revogada ("apagar para todos") */
  deleted?: boolean;
  /** mensagem encaminhada (etiqueta "Encaminhada" no topo da bolha) */
  forwarded?: boolean;
  /** id no lado do WhatsApp (necessario p/ apagar p/ todos) */
  externalId?: string | null;
  /** album de midia: imagens enviadas juntas compartilham esta chave */
  groupKey?: string | null;
  /** nota interna da equipe (nao enviada ao WhatsApp) */
  isInternal?: boolean;
  /** transcricao persistida de mensagens de audio */
  transcript?: string | null;
};

/* =========================================================================
   TOKENS visuais — fonte unica de verdade da bolha (claro + escuro).
   As classes `chat-*` sao estilizadas em globals.css (html.dark .*).
   Mudou a cor mudou aqui — nao precisa caçar JSX espalhado.
   ========================================================================= */

// midia sem legenda = bolha com padding minimo (midia colada nos cantos)
const MEDIA_ONLY_CLASS = "overflow-hidden rounded-2xl shadow-sm";
const MEDIA_CARD_CLASS = "rounded-2xl p-2 shadow-sm";
const TEXTUAL_CLASS = "rounded-2xl px-3.5 py-2 shadow-sm";

export const BUBBLE_OUT =
  "chat-bubble-out rounded-tr-sm border-[#9fe6c8] bg-[#d9fdd3] text-slate-900";
export const BUBBLE_IN =
  "chat-bubble-in rounded-tl-sm border-slate-200 bg-white text-slate-900";

// linha de informacao (hora + checks): tons distintos por lado p/ contraste
export const META_OUT = "text-slate-700";
export const META_IN = "text-slate-600";
export const META_FAILED = "font-semibold text-rose-600";

export const QUOTE_BOX = "chat-quote rounded-md border-l-4 border-sky-500 bg-slate-100 px-2 py-1";

export const REACT_CHIP =
  "chat-react-chip flex items-center gap-0.5 rounded-full border border-slate-300 bg-white px-1.5 py-0.5 text-xs shadow-sm hover:bg-slate-50";
// seletor flutuante ACIMA da bolha (rapidos + expandir para mais emojis).
// ancora no lado oposto da borda livre: OUT alinhado a direita (bolha no fim),
// IN a esquerda — evita estourar a area do chat com bolhas curtas
export const REACT_STRIP_OUT = "absolute bottom-full right-1 z-30 mb-1";
export const REACT_STRIP_IN = "absolute bottom-full left-1 z-30 mb-1";
export const REACT_STRIP =
  "chat-react-strip flex items-center gap-0.5 rounded-full border border-slate-300 bg-white px-1.5 py-0.5 shadow-md";
// grade expandida (outros emojis) — popover logo abaixo do seletor,
// alinhada ao mesmo lado do ancora p/ nunca cortar a largura do container
export const REACT_EXTENDED_OUT = "absolute right-0 mt-1";
export const REACT_EXTENDED_IN = "absolute left-0 mt-1";
export const REACT_EXTENDED =
  "chat-react-extended z-30 grid w-72 grid-cols-8 gap-0.5 rounded-lg border border-slate-200 bg-white p-2 shadow-lg";

/* =========================================================================
   BOLHA DE MENSAGEM (midia, texto, citacao, grupo, reacao, info + checks)
   ========================================================================= */

const QUICK_EMOJIS = ["👍", "❤️", "😂", "🙏", "🔥", "🎉", "😢", "😮"];

// bancada completa para "reagir com outro emoji" (curada, sem categorias)
const MORE_EMOJIS = [
  "😀","😅","😂","🤣","😊","😍","🥰","😎",
  "🤔","😴","🤯","😭","😤","😡","🤝","🙌",
  "👏","👍","👎","💪","🌟","✨","⚡",
  "🔥","🎉","🎊","💯","❤️","🧡","💙","💜",
  "🥳","🤗","🤩","😚","😳","🥺","😉","🫶",
  "🤭","🫡","😱","😅","🤙","🤓","😇","🥹",
];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function renderTextWithMentions(
  text: string,
  mentionNames?: string[]
): React.ReactNode {
  if (!text || !text.includes("@")) return text;

  const knownSet = new Set<string>(["Você"]);
  if (mentionNames) {
    for (const raw of mentionNames) {
      const trimmed = raw?.trim();
      if (trimmed) knownSet.add(trimmed);
    }
  }

  const knownSorted = [...knownSet].sort((a, b) => b.length - a.length);
  const branches = [
    `(?:${knownSorted.map(escapeRegex).join("|")})(?![\\wÀ-ÿ])`,
    `\\+\\d{1,3}\\s?\\(\\d{2}\\)\\s?\\d{4,5}-\\d{4}`,
    `\\d{10,20}(?!\\d)`,
  ];
  const re = new RegExp(`(?<![\\w.+-])(@(?:${branches.join("|")}))`, "gi");

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  for (const match of text.matchAll(re)) {
    const idx = match.index ?? 0;
    const token = match[1];
    if (!token) continue;
    if (idx > lastIndex) {
      nodes.push(<Fragment key={`t-${lastIndex}`}>{text.slice(lastIndex, idx)}</Fragment>);
    }
    nodes.push(
      <span key={`m-${idx}`} className="chat-mention rounded px-0.5 font-semibold">
        {token}
      </span>
    );
    lastIndex = idx + token.length;
  }
  if (nodes.length === 0) return text;
  if (lastIndex < text.length) {
    nodes.push(<Fragment key={`t-${lastIndex}`}>{text.slice(lastIndex)}</Fragment>);
  }
  return nodes;
}

export function MessageBubble({
  message,
  mentionNames,
  onReact,
  onOpenImage,
  onDelete,
  onReply,
  onJumpToQuote,
  onSaveTranscript,
}: {
  message: MessageItem;
  mentionNames?: string[];
  onReact?: (message: MessageItem, emoji: string) => void;
  onOpenImage?: (src: string) => void;
  /** "apagar para todos" (so mensagens enviadas com id do WhatsApp) */
  onDelete?: (message: MessageItem) => void;
  /** preencher o composer em modo resposta */
  onReply?: (message: MessageItem) => void;
  /** rolar ate a mensagem citada ao clicar na citacao */
  onJumpToQuote?: (message: MessageItem) => void;
  /** persistir transcricao de audio */
  onSaveTranscript?: (message: MessageItem, transcript: string) => void;
}) {
  if (message.isInternal) {
    return (
      <div className="mb-1.5 flex justify-end">
        <div
          id={`msg-${message.id}`}
          className="chat-bubble-internal max-w-[78%] rounded-2xl rounded-tr-sm border border-amber-300 bg-amber-50 px-3.5 py-2 text-sm text-slate-900 shadow-sm"
        >
          <p className="chat-internal-badge mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-amber-800">
            <Lock className="h-3 w-3 shrink-0" aria-hidden />
            <span>Nota interna</span>
            {message.senderName ? (
              <span className="font-normal">· {message.senderName}</span>
            ) : null}
          </p>
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
          <p className="chat-internal-badge mt-1 flex items-center justify-end gap-1 text-right text-xs text-amber-800">
            {message.pending ? (
              <span title="Salvando">
                <IconClock className="inline h-3.5 w-3.5" />
              </span>
            ) : null}
            {new Date(message.createdAt).toLocaleTimeString("pt-BR", {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </p>
        </div>
      </div>
    );
  }

  const isOut = message.direction === "OUTGOING";
  const isVisualMedia =
    !!message.mediaUrl &&
    !message.deleted &&
    ((message.mediaType?.startsWith("image/") && message.mediaType !== "image/webp") ||
      message.mediaType?.startsWith("video/"));
  const mediaOnly =
    isVisualMedia &&
    !message.content &&
    !message.quotedSnippet &&
    !message.forwarded &&
    !(!isOut && message.senderName);
  const [moreOpen, setMoreOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [reactHover, setReactHover] = useState(false);
  const reactTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // reacoes: SO no hover do botao (com 500ms de graca p/ alcancar a faixa)
  function openReactNow() {
    if (reactTimer.current) clearTimeout(reactTimer.current);
    setReactHover(true);
  }
  function scheduleReactHide() {
    if (reactTimer.current) clearTimeout(reactTimer.current);
    reactTimer.current = setTimeout(() => setReactHover(false), 500);
  }
  const canDelete =
    !!onDelete && isOut && !message.pending && !!message.externalId && !message.deleted;

  let body: React.ReactNode = null;
  if (message.deleted) {
    // apagada para todos: exibicao unica estilo WhatsApp
    body = (
      <p className="flex items-center gap-1.5 text-sm italic text-slate-500">
        <IconBan className="h-4 w-4 shrink-0" /> Mensagem apagada para todos
      </p>
    );
  } else if (message.mediaUrl) {
    const src = `/api/media/${message.mediaUrl}`;
    if (message.mediaType?.startsWith("image/")) {
      const isSticker = message.mediaType === "image/webp";
      body = (
        <img
          src={src}
          alt={message.fileName ?? "imagem"}
          loading="lazy"
          // clique abre o visualizador (zoom + foto em tela cheia)
          onClick={() => onOpenImage?.(src)}
          className={
            isSticker
              ? "h-32 w-32 cursor-zoom-in rounded-md object-contain transition-opacity hover:opacity-90"
              : mediaOnly
                ? "block aspect-[4/3] w-full cursor-zoom-in object-cover transition-opacity hover:opacity-90"
                : "block aspect-[4/3] w-full cursor-zoom-in rounded-lg object-cover transition-opacity hover:opacity-90"
          }
        />
      );
    } else if (message.mediaType?.startsWith("video/")) {
      body = (
        <video
          src={src}
          controls
          className={
            mediaOnly
              ? "block aspect-[4/3] w-full bg-black object-contain"
              : "block aspect-[4/3] w-full rounded-lg bg-black object-contain"
          }
        />
      );
    } else if (message.mediaType?.startsWith("audio/")) {
      body = (
        <AudioBubblePlayer
          src={src}
          initialTranscript={message.transcript}
          onTranscriptReady={(text) => onSaveTranscript?.(message, text)}
        />
      );
    } else {
      body = (
        <a
          href={`${src}?download=1`}
          className="flex items-center gap-2 font-medium text-sky-700 underline"
        >
          <IconFile className="h-4 w-4 shrink-0" />
          <span className="break-all">{message.fileName ?? "Arquivo anexado"}</span>
        </a>
      );
    }
  }
  if (message.content) {
    body = (
      <>
        {body}
        <p
          className={`${message.mediaUrl ? "mt-2" : ""} ${
            isVisualMedia ? "px-1" : ""
          } whitespace-pre-wrap break-words`}
        >
          {renderTextWithMentions(message.content, mentionNames)}
        </p>
      </>
    );
  }
  if (!body) body = <p className="italic text-slate-500">(mensagem sem conteúdo)</p>;

  return (
    <div className={`group mb-1.5 flex ${isOut ? "justify-end" : "justify-start"}`}>
      {/* o limite de largura fica AQUI (containing block com largura definida):
          em um wrapper shrink-to-fit o % não resolve e a bolha estoura/quebra errado */}
      <div
        className={`relative ${
          isVisualMedia
            ? mediaOnly
              ? "w-[260px] max-w-[82%] sm:w-[300px] sm:max-w-[70%]"
              : "w-[272px] max-w-[82%] sm:w-[316px] sm:max-w-[70%]"
            : "min-w-[84px] max-w-[70%]"
        }`}
      >
        {/* menu de acoes: RESPONDER / APAGAR (abre no ⋯ do hover) */}
        {(onReply || canDelete) && !message.deleted ? (
          <div className={`${
            isOut ? ACTIONS_POS_OUT : ACTIONS_POS_IN
          } ${actionsOpen ? "" : "invisible opacity-0"}`}>
            <div className={ACTIONS_MENU}>
              {onReply ? (
                <button
                  onClick={() => {
                    setActionsOpen(false);
                    onReply(message);
                  }}
                  className={ACTIONS_ITEM}
                >
                  ↩ Responder
                </button>
              ) : null}
              {canDelete ? (
                <button
                  onClick={() => {
                    setActionsOpen(false);
                    onDelete?.(message);
                  }}
                  className={ACTIONS_ITEM_DANGER}
                >
                  <IconTrash className="h-3.5 w-3.5 shrink-0" /> Apagar para todos
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
        <div
          id={`msg-${message.id}`}
          className={`border text-sm shadow-sm ${
            mediaOnly ? MEDIA_ONLY_CLASS : isVisualMedia ? MEDIA_CARD_CLASS : TEXTUAL_CLASS
          } ${isOut ? BUBBLE_OUT : BUBBLE_IN}`}
        >
          {/* etiqueta de encaminhada — como o WhatsApp */}
          {message.forwarded ? (
            <p
              className={`mb-1 flex items-center gap-1 text-xs italic text-slate-500 ${
                isVisualMedia && !mediaOnly ? "px-1" : ""
              }`}
            >
              <IconForward className="h-3.5 w-3.5 shrink-0" /> Encaminhada
            </p>
          ) : null}
          {/* grupo: nome do participante que enviou (acima da citacao, igual ao WhatsApp) */}
          {!isOut && message.senderName ? (
            <p
              className={`text-xs font-semibold text-sky-700 ${
                isVisualMedia ? "mb-1.5 px-1" : "mb-1"
              }`}
            >
              {message.senderName}
            </p>
          ) : null}
          {/* resposta citando outra mensagem ("responder" do WhatsApp) */}
          {message.quotedSnippet ? (
            <button
              type="button"
              onClick={() => onJumpToQuote?.(message)}
              title="Ir para a mensagem citada"
              className={`mb-1.5 block w-full cursor-pointer text-left transition hover:brightness-95 ${QUOTE_BOX} ${
                mediaOnly ? "mx-0.5 mt-0.5" : ""
              }`}
            >
              <p className="text-xs font-semibold text-sky-700">
                {message.quotedSenderName ||
                  (message.quotedSender?.length === 12 || message.quotedSender?.length === 13
                    ? formatPhone(message.quotedSender)
                    : null) ||
                  "Mensagem citada"}
              </p>
              <p className="whitespace-pre-wrap break-words text-xs font-medium text-slate-700">
                {renderTextWithMentions(message.quotedSnippet, mentionNames)}
              </p>
            </button>
          ) : null}
          {body}
          <p
            className={`flex items-center justify-end gap-1 text-right text-xs ${
              mediaOnly ? "px-2.5 py-1" : isVisualMedia ? "mt-1 px-1" : "mt-1"
            } ${
              message.status === "FAILED"
                ? META_FAILED
                : isOut
                  ? META_OUT
                  : META_IN
            }`}
          >
            {/* acoes: setinha estilo WhatsApp (aparece no hover do grupo) */}
            {(onReply || canDelete) && !message.deleted ? (
              <button
                onClick={() => setActionsOpen((o) => !o)}
                title="Ações"
                aria-haspopup="menu"
                className={`-mr-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-black/10 ${
                  actionsOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                }`}
              >
                <svg width="14" height="14" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="text-slate-600">
                  <path d="M2.5 4.5 6 8l3.5-3.5" />
                </svg>
              </button>
            ) : null}
            {/* reacoes: botao dedicado — a faixa abre SO no hover dele */}
            {onReact && !message.deleted ? (
              <button
                onMouseEnter={openReactNow}
                onMouseLeave={scheduleReactHide}
                onClick={openReactNow}
                title="Reagir"
                aria-haspopup="menu"
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-black/10 ${
                  reactHover ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                } ${message.reaction ? "mr-0.5" : ""}`}
              >
                <IconSmile className="h-3.5 w-3.5 text-slate-600" />
              </button>
            ) : null}
            {isOut && !message.deleted && message.senderName ? (
              <span
                className="max-w-[140px] truncate font-medium"
                title={`Enviada por ${message.senderName}`}
              >
                {message.senderName} ·
              </span>
            ) : null}
            {message.status === "FAILED" ? "falhou" : ""}
            {new Date(message.createdAt).toLocaleTimeString("pt-BR", {
              hour: "2-digit",
              minute: "2-digit",
            })}
            {/* checks do WhatsApp: ⏱ enviando, 1 visto = enviada,
                2 = entregue, 2 azuis = lida */}
            {isOut && message.status !== "FAILED" ? (
              message.pending ? (
                <span title="Enviando">
                  <IconClock className="inline h-3.5 w-3.5" />
                </span>
              ) : message.status === "READ" ? (
                <span className="font-bold text-sky-600" title="Lida">
                  ✓✓
                </span>
              ) : message.status === "DELIVERED" ? (
                <span className="font-bold" title="Entregue">
                  ✓✓
                </span>
              ) : (
                <span title="Enviada">✓</span>
              )
            ) : null}
          </p>
        </div>
        {/* reacao: EM FLUXO abaixo da bolha (nunca sobrepoe a hora/checks),
            recuada com margem negativa para encostar na bolha */}
        {message.reaction ? (
          <div className="-mt-1.5 ml-1 flex">
            <button
              onClick={() => onReact?.(message, message.reaction ?? "")}
              title="Reação — clique para remover"
              className={REACT_CHIP}
            >
              {message.reaction}
            </button>
          </div>
        ) : null}
        {/* seletor de reacoes: SO no hover proprio (botao emoji), com janela
            de graca p/ chegar a faixa; nada de "qualquer lugar da bolha" */}
        {onReact && !actionsOpen ? (
          <div
            onMouseEnter={openReactNow}
            onMouseLeave={scheduleReactHide}
            className={`${
              isOut ? REACT_STRIP_OUT : REACT_STRIP_IN
            } ${reactHover ? "opacity-100" : "pointer-events-none opacity-0"} transition-opacity`}
          >
            <div className={REACT_STRIP}>
              {QUICK_EMOJIS.map((e) => (
                <button
                  key={e}
                  onClick={() => onReact(message, e)}
                  className="px-0.5 text-sm transition-transform hover:scale-125"
                  title={`Reagir ${e}`}
                >
                  {e}
                </button>
              ))}
              {/* abre a bancada com outros emojis */}
              <button
                onClick={() => setMoreOpen((o) => !o)}
                title="Reagir com outro emoji"
                className={`px-0.5 text-xs font-bold transition-transform hover:scale-110 ${
                  moreOpen ? "text-sky-600" : "text-slate-500"
                }`}
              >
                <IconPlus className="mx-auto h-3.5 w-3.5" />
              </button>
            </div>
            {moreOpen ? (
              <div className={`${REACT_EXTENDED} ${isOut ? REACT_EXTENDED_OUT : REACT_EXTENDED_IN}`}>
                {MORE_EMOJIS.map((e, i) => (
                  <button
                    key={`${e}-${i}`}
                    onClick={() => {
                      onReact(message, e);
                      setMoreOpen(false);
                    }}
                    className="rounded p-0.5 text-base transition-transform hover:scale-125 hover:bg-slate-200"
                    title={`Reagir ${e}`}
                  >
                    {e}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

// menu de acoes (RESPONDER / APAGAR):
// - ancorado no lado da conversa (cada lado abre para DENTRO do painel,
//   nunca estourando a lateral esquerda/direita do scroll container)
export const ACTIONS_POS_OUT = "absolute bottom-full right-1 z-40 mb-1";
export const ACTIONS_POS_IN = "absolute bottom-full left-1 z-40 mb-1";
// o menu tem classes proprias p/ dark (chat-actions-* no globals.css)
export const ACTIONS_MENU =
  "chat-actions-menu flex w-44 flex-col overflow-hidden rounded-lg border border-slate-300 bg-white p-1 shadow-lg";
export const ACTIONS_ITEM =
  "chat-actions-item flex items-center gap-1.5 rounded px-2 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-100";
export const ACTIONS_ITEM_DANGER =
  "chat-actions-item chat-actions-item-danger flex items-center gap-1.5 rounded px-2 py-1.5 text-left text-xs font-medium text-rose-600 hover:bg-rose-50";

function formatPhone(d: string): string {
  if (d.length === 13) return `+${d.slice(0, 2)} (${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`;
  if (d.length === 12) return `+${d.slice(0, 2)} (${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}`;
  return `+${d}`;
}

/* =========================================================================
   ALBUM DE MIDIA: imagens enviadas juntas (mesmo groupKey) viram UMA bolha
   com grade de miniaturas — como a visualizacao de album do WhatsApp.
   Obs: no lado do WhatsApp as imagens saem como mensagens em sequencia
   (Baileys 6.x nao envia album de verdade); o painel junta a exibicao.
   ========================================================================= */

const RANK: Record<string, number> = { SENT: 0, DELIVERED: 1, READ: 2, FAILED: 0 };

function AlbumBubble({
  items,
  mentionNames,
  onOpenImage,
  onDelete,
  onReply,
}: {
  items: MessageItem[];
  mentionNames?: string[];
  onOpenImage?: (src: string) => void;
  onDelete?: (message: MessageItem) => void;
  onReply?: (message: MessageItem) => void;
}) {
  const [menuIdx, setMenuIdx] = useState<number | null>(null);
  const first = items[0];
  const isOut = first.direction === "OUTGOING";
  const caption = items.find((m) => m.content)?.content ?? "";
  const allDeleted = items.every((m) => m.deleted);
  const pending = items.some((m) => m.pending);
  const failed = items.some((m) => m.status === "FAILED");
  const minStatus = items.reduce(
    (acc, m) => Math.min(acc, RANK[m.status] ?? 0),
    Number.POSITIVE_INFINITY
  );
  const status =
    failed && !pending ? "FAILED" : ["SENT", "DELIVERED", "READ"][minStatus] ?? "SENT";

  return (
    <div className={`group mb-1.5 flex ${isOut ? "justify-end" : "justify-start"}`}>
      <div
        className={`relative ${
          allDeleted
            ? "min-w-[84px] max-w-[70%]"
            : "w-[260px] max-w-[82%] sm:w-[300px] sm:max-w-[70%]"
        }`}
      >
        <div className={`border text-sm shadow-sm overflow-hidden rounded-xl ${isOut ? BUBBLE_OUT : BUBBLE_IN}`}>
          {allDeleted ? (
            <p className="flex items-center gap-1.5 px-3 py-2 text-sm italic text-slate-500">
              <IconBan className="h-4 w-4 shrink-0" /> Mensagem apagada para todos
            </p>
          ) : (
            <div className="grid w-full grid-cols-2 gap-0.5">
              {items.map((m, i) => {
                const src = m.mediaUrl ? `/api/media/${m.mediaUrl}` : null;
                const isImg = (m.mediaType ?? "").startsWith("image/");
                if (!isImg || m.deleted || !src) {
                  return (
                    <div key={m.id} className="flex aspect-square items-center justify-center bg-black/5 p-2">
                      {m.deleted ? (
                        <span className="text-xs italic text-slate-500">apagada</span>
                      ) : isImg && !src ? (
                        <span className="inline-flex items-center text-xs text-slate-500" title="Enviando">
                          <IconClock className="h-3.5 w-3.5" />
                        </span>
                      ) : (
                        <span className="break-all text-xs text-slate-600">{m.fileName ?? "arquivo"}</span>
                      )}
                    </div>
                  );
                }
                return (
                  <div key={m.id} className="relative">
                    <img
                      src={src}
                      alt={m.fileName ?? "imagem"}
                      loading="lazy"
                      onClick={() => onOpenImage?.(src)}
                      className="aspect-square w-full cursor-zoom-in object-cover transition-opacity hover:opacity-90"
                    />
                    {/* acoes do item do album no hover do thumb */}
                    {onReply || onDelete ? (
                      <button
                        onClick={() => setMenuIdx(menuIdx === i ? null : i)}
                        title="Ações"
                        className={`absolute left-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-white/85 shadow transition-opacity hover:bg-slate-100 group-hover:opacity-100 ${
                          menuIdx === i ? "opacity-100" : "opacity-0"
                        }`}
                      >
                        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="text-slate-600">
                          <path d="M2.5 4.5 6 8l3.5-3.5" />
                        </svg>
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
          {caption && !allDeleted ? (
            <p className="whitespace-pre-wrap break-words px-3 pt-2 pb-1">
              {renderTextWithMentions(caption, mentionNames)}
            </p>
          ) : null}
          <p
            className={`flex items-center justify-end gap-1 px-3 pb-1.5 ${
              !caption ? "mt-0.5" : ""
            } text-right text-xs ${failed && !pending ? META_FAILED : isOut ? META_OUT : META_IN}`}
          >
            {isOut && !allDeleted && first.senderName ? (
              <span
                className="max-w-[140px] truncate font-medium"
                title={`Enviada por ${first.senderName}`}
              >
                {first.senderName} ·
              </span>
            ) : null}
            {failed && !pending ? "falhou" : ""}
            {new Date(first.createdAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
            {isOut && !failed ? (
              pending ? (
                <span title="Enviando">
                  <IconClock className="inline h-3.5 w-3.5" />
                </span>
              ) : status === "READ" ? (
                <span className="font-bold text-sky-600" title="Lida">✓✓</span>
              ) : status === "DELIVERED" ? (
                <span className="font-bold" title="Entregue">✓✓</span>
              ) : (
                <span title="Enviada">✓</span>
              )
            ) : null}
          </p>
        </div>
        {/* menu do item selecionado do album: ancorado ao ALBUM (não ao thumb,
            que é pequeno e faria o popover sangrar pra fora da grade) */}
        {menuIdx !== null && items[menuIdx] ? (() => {
          const mi = items[menuIdx];
          return (
            <div className={isOut ? ACTIONS_POS_OUT : ACTIONS_POS_IN}>
              <div className={ACTIONS_MENU}>
                {onReply ? (
                  <button
                    onClick={() => {
                      setMenuIdx(null);
                      onReply(mi);
                    }}
                    className={ACTIONS_ITEM}
                  >
                    ↩ Responder
                  </button>
                ) : null}
                {onDelete && isOut && !mi.pending && mi.externalId && !mi.deleted ? (
                  <button
                    onClick={() => {
                      setMenuIdx(null);
                      onDelete(mi);
                    }}
                    className={ACTIONS_ITEM_DANGER}
                  >
                    <IconTrash className="h-3.5 w-3.5 shrink-0" /> Apagar para todos
                  </button>
                ) : null}
              </div>
            </div>
          );
        })() : null}
      </div>
    </div>
  );
}

/* =========================================================================
   SEPARADOR DE DIA (estilo WhatsApp: Hoje / Ontem / dia da semana / data)
   ========================================================================= */
function dayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function formatDayLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((today.getTime() - target.getTime()) / 86400000);

  if (diffDays === 0) return "Hoje";
  if (diffDays === 1) return "Ontem";
  if (diffDays > 1 && diffDays < 7) {
    const weekday = d.toLocaleDateString("pt-BR", { weekday: "long" });
    return weekday.charAt(0).toUpperCase() + weekday.slice(1);
  }
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
}

/* =========================================================================
   LISTA DE MENSAGENS: agrupa em sequencia as mensagens com mesmo groupKey
   e delega cada bloco a MessageBubble ou AlbumBubble
   ========================================================================= */
export function MessageList({
  messages,
  events = [],
  mentionNames,
  onReact,
  onOpenImage,
  onDelete,
  onReply,
  onQuoteNotFound,
  onSaveTranscript,
}: {
  messages: MessageItem[];
  events?: AuditEventItem[];
  mentionNames?: string[];
  onReact?: (message: MessageItem, emoji: string) => void;
  onOpenImage?: (src: string) => void;
  onDelete?: (message: MessageItem) => void;
  onReply?: (message: MessageItem) => void;
  onQuoteNotFound?: () => void;
  onSaveTranscript?: (message: MessageItem, transcript: string) => void;
}) {
  const blocks: MessageItem[][] = [];
  let current: MessageItem[] = [];
  let runningKey: string | null = null;

  for (const m of messages) {
    const hasMedia = !!m.mediaUrl && (m.mediaType ?? "").startsWith("image/");
    const groups = hasMedia && !m.pending && !m.isInternal && !!m.groupKey ? m.groupKey : null;
    if (groups && (current.length === 0 || runningKey === groups)) {
      current.push(m);
      runningKey = groups;
    } else {
      if (current.length) blocks.push(current);
      current = [m];
      runningKey = groups;
    }
  }
  if (current.length) blocks.push(current);

  const blockDomIdByMessageId = new Map<string, string>();
  for (const block of blocks) {
    const anchorId = block[0].id;
    for (const item of block) {
      blockDomIdByMessageId.set(item.id, anchorId);
    }
  }

  function jumpToQuote(quotedMsg: MessageItem) {
    const target = findQuotedMessage(messages, quotedMsg);
    if (!target) {
      onQuoteNotFound?.();
      return;
    }
    const domId = blockDomIdByMessageId.get(target.id) ?? target.id;
    const el = document.getElementById(`msg-${domId}`);
    if (!el) {
      onQuoteNotFound?.();
      return;
    }
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.remove("chat-jump-highlight");
    void el.offsetWidth;
    el.classList.add("chat-jump-highlight");
  }

  type TimelineEntry =
    | { kind: "block"; createdAt: string; block: MessageItem[] }
    | { kind: "event"; createdAt: string; event: AuditEventItem };

  const timeline: TimelineEntry[] = [
    ...blocks.map((block) => ({ kind: "block" as const, createdAt: block[0].createdAt, block })),
    ...events.map((event) => ({ kind: "event" as const, createdAt: event.createdAt, event })),
  ].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  let lastDay = "";

  return (
    <>
      {timeline.map((entry) => {
        const currentDay = dayKey(entry.createdAt);
        const showDateDivider = currentDay !== "" && currentDay !== lastDay;
        if (currentDay) lastDay = currentDay;

        if (entry.kind === "event") {
          const ev = entry.event;
          return (
            <div key={`ev-${ev.id}`} className="space-y-2">
              {showDateDivider && (
                <div className="my-3 flex justify-center">
                  <span className="rounded-lg border border-slate-200 bg-white px-3 py-1 text-[11px] font-medium text-slate-600 shadow-sm">
                    {formatDayLabel(entry.createdAt)}
                  </span>
                </div>
              )}
              <div className="my-2 flex justify-center px-4">
                <span
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-medium text-slate-600 shadow-sm"
                  title={new Date(ev.createdAt).toLocaleString("pt-BR")}
                >
                  <History className="h-3 w-3 shrink-0 text-sky-600" aria-hidden />
                  <span>{ev.text}</span>
                  <span className="text-[10px] text-slate-500">
                    · {new Date(ev.createdAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                  </span>
                </span>
              </div>
            </div>
          );
        }

        const b = entry.block;
        const bubble =
          b.length > 1 ? (
            <div id={`msg-${b[0].id}`}>
              <AlbumBubble
                items={b}
                mentionNames={mentionNames}
                onOpenImage={onOpenImage}
                onDelete={onDelete}
                onReply={onReply}
              />
            </div>
          ) : (
            <MessageBubble
              message={b[0]}
              mentionNames={mentionNames}
              onReact={onReact}
              onOpenImage={onOpenImage}
              onDelete={onDelete}
              onReply={onReply}
              onJumpToQuote={jumpToQuote}
              onSaveTranscript={onSaveTranscript}
            />
          );

        return (
          <div key={b.length > 1 ? `album-${b[0].id}` : b[0].id} className="space-y-2">
            {showDateDivider && (
              <div className="my-3 flex justify-center">
                <span className="rounded-lg border border-slate-200 bg-white px-3 py-1 text-[11px] font-medium text-slate-600 shadow-sm">
                  {formatDayLabel(b[0].createdAt)}
                </span>
              </div>
            )}
            {bubble}
          </div>
        );
      })}
    </>
  );
}
