"use client";

import { useEffect, useRef, useState } from "react";
import { IconDownload, IconX } from "@/components/icons";

/**
 * Visualizador de imagem em tela cheia (quando a foto da bolha fica pequena).
 * Zoom: roda do mouse ou botoes +/−; arraste p/ navegar; duplo clique/Esc
 * reseta/fecha. Fundo escuro para dar contraste na foto.
 */
export function ImageViewer({ src, onClose }: { src: string; onClose: () => void }) {
  const [scale, setScale] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const zoomBy = (factor: number) => setScale((s) => Math.min(8, Math.max(1, s * factor)));
  const reset = () => {
    setScale(1);
    setPos({ x: 0, y: 0 });
  };

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? 1.2 : 1 / 1.2);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "+" || e.key === "=") zoomBy(1.25);
      else if (e.key === "-") zoomBy(1 / 1.25);
      else if (e.key === "0") reset();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    return () => {
      el.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose]);

  useEffect(() => {
    setScale(1);
    setPos({ x: 0, y: 0 });
  }, [src]);

  return (
    <div
      ref={wrapRef}
      onClick={onClose}
      onPointerDown={(e) => {
        drag.current = { x: e.clientX, y: e.clientY, ox: pos.x, oy: pos.y };
        try {
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        } catch {
          /* pointer capture opcional */
        }
      }}
      onPointerMove={(e) => {
        if (!drag.current || scale === 1) return;
        setPos({
          x: drag.current.ox + (e.clientX - drag.current.x),
          y: drag.current.oy + (e.clientY - drag.current.y),
        });
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      className="viewer-backdrop fixed inset-0 z-[100] flex cursor-zoom-out items-center justify-center bg-black/90 backdrop-blur-sm"
    >
      <figure
        className="viewer-frame pointer-events-auto m-auto flex max-h-full max-w-full items-center justify-center p-4"
        style={{ animationDelay: "0.02s" }}
      >
        <img
          src={src}
          alt="imagem ampliada"
          draggable={false}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={reset}
          className="max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-2rem)] select-none rounded-md object-contain shadow-2xl shadow-black/60"
          style={{
            transform: `translate(${pos.x}px, ${pos.y}px) scale(${scale})`,
            cursor: scale > 1 ? "grab" : "zoom-in",
          }}
        />
      </figure>

      <button
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        onPointerDown={(e) => e.stopPropagation()}
        title="Fechar (Esc)"
        className="viewer-btn absolute right-4 top-4 flex h-10 w-10 items-center justify-center text-xl leading-none"
      >
        <IconX className="h-5 w-5" />
      </button>

      <div
        className="viewer-btn absolute bottom-5 left-1/2 flex -translate-x-1/2 divide-x divide-white/10"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          onClick={() => zoomBy(1 / 1.25)}
          disabled={scale <= 1}
          title="Diminuir zoom"
          className="h-11 w-11 text-lg leading-none transition-opacity disabled:opacity-30"
        >
          −
        </button>
        <button
          onClick={reset}
          title="Resetar zoom (0)"
          className="h-11 w-16 text-xs font-semibold tabular-nums"
        >
          {Math.round(scale * 100)}%
        </button>
        <button
          onClick={() => zoomBy(1.25)}
          disabled={scale >= 8}
          title="Aumentar zoom"
          className="h-11 w-11 text-lg leading-none transition-opacity disabled:opacity-30"
        >
          +
        </button>
        <a
          href={`${src}?download=1`}
          title="Baixar imagem"
          className="flex h-11 w-11 items-center justify-center text-lg leading-none"
        >
          <IconDownload className="h-5 w-5" />
        </a>
      </div>

      <p className="viewer-btn absolute bottom-5 left-4 hidden px-3 py-1.5 text-xs md:block">
        roda = zoom · arraste = mover · duplo clique = reset
      </p>
    </div>
  );
}
