"use client";

import { useEffect, useState } from "react";
import { Toaster, toast } from "sonner";

/* =========================================================================
   ALERTAS FLUTUANTES (toasts via Sonner) — substituem o alert() nativo.
   Uso: showToast("mensagem", "info" | "sucesso" | "erro") + <ToastHost />
   ========================================================================= */

type ToastKind = "info" | "sucesso" | "erro";

/** Dispara um toast em qualquer lugar da janela (cliente). */
export function showToast(text: string, kind: ToastKind = "info") {
  if (kind === "sucesso") {
    toast.success(text);
    return;
  }
  if (kind === "erro") {
    toast.error(text);
    return;
  }
  toast.info(text);
}

/** Pino no layout (uma vez por página) — sincroniza o tema com html.dark. */
export function ToastHost() {
  const [theme, setTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    const sync = () => {
      setTheme(document.documentElement.classList.contains("dark") ? "dark" : "light");
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, []);

  return (
    <Toaster
      theme={theme}
      position="bottom-right"
      richColors
      closeButton
      duration={4500}
      toastOptions={{
        className: "font-sans text-sm shadow-lg",
      }}
    />
  );
}
