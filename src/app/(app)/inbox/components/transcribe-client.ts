"use client";

type QueueJob = {
  id: string;
  src: string;
  audio: Float32Array;
  resolve: (text: string) => void;
  reject: (err: Error) => void;
};

let sharedWorker: Worker | null = null;
let activeJob: QueueJob | null = null;
const queue: QueueJob[] = [];
const memoryCache = new Map<string, string>();
const inFlightBySrc = new Map<string, Promise<string>>();

function getWorker(): Worker {
  if (sharedWorker) return sharedWorker;
  const worker = new Worker(new URL("./transcribe.worker.ts", import.meta.url));
  worker.onmessage = (e: MessageEvent) => {
    const { id, ok, text, error } = (e.data ?? {}) as {
      id?: string;
      ok?: boolean;
      text?: string;
      error?: string;
    };
    const job = activeJob;
    if (!job || (id && job.id !== id)) return;
    activeJob = null;
    inFlightBySrc.delete(job.src);

    if (ok && text) {
      memoryCache.set(job.src, text);
      job.resolve(text);
    } else {
      job.reject(new Error(error || "Não foi possível transcrever este áudio."));
    }
    pumpQueue();
  };
  worker.onerror = () => {
    const job = activeJob;
    activeJob = null;
    if (job) {
      inFlightBySrc.delete(job.src);
      job.reject(new Error("Erro ao inicializar o motor de transcrição."));
    }
    // descarta worker com erro fatal para permitir nova tentativa
    try {
      worker.terminate();
    } catch {
      /* ignora */
    }
    if (sharedWorker === worker) sharedWorker = null;
    pumpQueue();
  };
  sharedWorker = worker;
  return worker;
}

function pumpQueue(): void {
  if (activeJob || queue.length === 0) return;
  const next = queue.shift()!;
  activeJob = next;
  try {
    const worker = getWorker();
    worker.postMessage({ id: next.id, audio: next.audio }, [next.audio.buffer]);
  } catch (err) {
    activeJob = null;
    inFlightBySrc.delete(next.src);
    next.reject(err instanceof Error ? err : new Error("Falha ao enviar áudio para transcrição."));
    pumpQueue();
  }
}

async function decodeToMono16k(audioSrc: string): Promise<Float32Array> {
  const res = await fetch(audioSrc);
  if (!res.ok) throw new Error("Falha ao baixar áudio.");
  const ab = await res.arrayBuffer();
  const decoded = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(ab);
  const ch0 = decoded.getChannelData(0);
  if (decoded.numberOfChannels > 1) {
    const ch1 = decoded.getChannelData(1);
    const mono = new Float32Array(ch0.length);
    for (let i = 0; i < ch0.length; i++) mono[i] = (ch0[i] + ch1[i]) / 2;
    return mono;
  }
  return new Float32Array(ch0);
}

/**
 * Transcreve um áudio usando um único Web Worker compartilhado (singleton)
 * com fila FIFO e cache em memória por URL.
 */
export function transcribeAudio(src: string): Promise<string> {
  const cached = memoryCache.get(src);
  if (cached) return Promise.resolve(cached);

  const pending = inFlightBySrc.get(src);
  if (pending) return pending;

  const promise = (async () => {
    const audio = await decodeToMono16k(src);
    return new Promise<string>((resolve, reject) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      queue.push({ id, src, audio, resolve, reject });
      pumpQueue();
    });
  })();

  inFlightBySrc.set(src, promise);
  promise.catch(() => {
    inFlightBySrc.delete(src);
  });
  return promise;
}
