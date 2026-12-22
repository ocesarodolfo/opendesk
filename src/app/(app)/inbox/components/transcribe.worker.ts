"use client";

// ---------------------------------------------------------------------------
// Web Worker da transcricao de audio (whisper-tiny, WASM): a inferencia roda
// AQUI (fora da thread principal) para NAO travar a tela do painel.
// Compartilhado como singleton por aba via transcribe-client.ts.
// ---------------------------------------------------------------------------
import { pipeline, env } from "@xenova/transformers";

env.allowLocalModels = false;
env.remoteHost = "https://huggingface.co/";
env.backends.onnx.wasm.wasmPaths =
  "https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2/dist/";

type AsrOut = { text?: string } | { text?: string }[];

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent) => void) | null;
  postMessage: (m: unknown) => void;
};

let asr: ((audio: Float32Array, opts?: Record<string, unknown>) => Promise<AsrOut>) | null = null;
let loading: Promise<unknown> | null = null;

async function getAsr() {
  if (!asr) {
    if (!loading) {
      loading = pipeline("automatic-speech-recognition", "Xenova/whisper-tiny");
      asr = (await loading) as unknown as NonNullable<typeof asr>;
    } else {
      await loading;
    }
  }
  return asr as NonNullable<typeof asr>;
}

ctx.onmessage = async (e: MessageEvent) => {
  const { id, audio } = (e.data ?? {}) as { id?: string; audio?: Float32Array };
  if (!audio || !id) return;
  try {
    const p = await getAsr();
    const out = (await p(audio, {
      chunk_length_s: 30,
      stride_length_s: 5,
      language: "portuguese",
      task: "transcribe",
    })) as AsrOut;
    const first = (Array.isArray(out) ? out[0] : out) as { text?: string };
    ctx.postMessage({ id, ok: true, text: (first.text ?? "").trim() });
  } catch (err) {
    ctx.postMessage({ id, ok: false, error: String(err) });
  }
};
