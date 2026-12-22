"use client";

import { useEffect, useRef, useState } from "react";
import { Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { showToast } from "@/components/toast";

function pickRecorderMime(): string {
  const candidates = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/mp4"];
  for (const mime of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return "";
}

function extForMime(mime: string): string {
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mp4")) return "m4a";
  return "webm";
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = String(seconds % 60).padStart(2, "0");
  return `${m}:${s}`;
}

export function VoiceRecorder({
  onCancel,
  onRecorded,
}: {
  onCancel: () => void;
  onRecorded: (file: File) => void | Promise<void>;
}) {
  const [seconds, setSeconds] = useState(0);
  const [ready, setReady] = useState(false);
  const [sending, setSending] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const actionRef = useRef<"cancel" | "send">("cancel");
  const mimeRef = useRef<string>("");

  function stopTracks() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setInterval> | null = null;

    async function start() {
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === "undefined"
      ) {
        showToast("Seu navegador não suporta gravação de áudio.", "erro");
        onCancel();
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const mime = pickRecorderMime();
        mimeRef.current = mime;
        const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        recorderRef.current = recorder;
        chunksRef.current = [];

        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunksRef.current.push(ev.data);
        };

        recorder.onstop = () => {
          stopTracks();
          if (actionRef.current === "send" && chunksRef.current.length > 0) {
            const finalMime = (recorder.mimeType || mimeRef.current || "audio/webm").split(";")[0];
            const blob = new Blob(chunksRef.current, { type: finalMime });
            const file = new File([blob], `voz-${Date.now()}.${extForMime(finalMime)}`, {
              type: finalMime,
            });
            void onRecorded(file);
          } else {
            onCancel();
          }
        };

        recorder.start(250);
        setReady(true);
        timer = setInterval(() => setSeconds((s) => s + 1), 1000);
      } catch {
        showToast("Permissão de microfone negada ou indisponível.", "erro");
        onCancel();
      }
    }

    void start();

    return () => {
      active = false;
      if (timer) clearInterval(timer);
      const rec = recorderRef.current;
      if (rec && rec.state !== "inactive") {
        actionRef.current = "cancel";
        try {
          rec.stop();
        } catch {
          stopTracks();
        }
      } else {
        stopTracks();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function cancel() {
    actionRef.current = "cancel";
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") rec.stop();
    else {
      stopTracks();
      onCancel();
    }
  }

  function finishAndSend() {
    if (sending) return;
    setSending(true);
    actionRef.current = "send";
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") rec.stop();
    else {
      stopTracks();
      onCancel();
    }
  }

  return (
    <div className="flex items-center gap-2 p-2.5 sm:p-3">
      <div className="chat-voice-bar flex flex-1 items-center justify-between rounded-2xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-rose-600" aria-hidden />
          <span className="font-medium">
            {ready ? "Gravando áudio..." : "Acessando microfone..."}
          </span>
        </div>
        <span className="font-mono text-xs font-semibold tabular-nums">
          {formatTimer(seconds)}
        </span>
      </div>
      <Button
        type="button"
        variant="outline"
        onClick={cancel}
        disabled={sending}
        title="Descartar gravação"
        className="h-11 rounded-2xl px-3"
      >
        <Trash2 className="h-4 w-4 text-rose-600" aria-hidden />
      </Button>
      <Button
        type="button"
        variant="whatsapp"
        onClick={finishAndSend}
        disabled={!ready || sending}
        title="Enviar áudio"
        className="h-11 rounded-2xl px-4 shadow-sm"
      >
        <Send className="h-4 w-4" aria-hidden />
        <span className="hidden sm:inline">{sending ? "Enviando..." : "Enviar"}</span>
      </Button>
    </div>
  );
}
