"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Bell,
  BellOff,
  ChevronUp,
  Monitor,
  Moon,
  Sun,
  User,
  type LucideIcon,
} from "lucide-react";
import {
  getMute,
  setMute,
  getSound,
  setSound,
  SOUND_OPTIONS,
  type SoundName,
} from "@/components/notif-sound";
import PushToggle from "@/components/push-toggle";

type Theme = "light" | "dark" | "system";

const THEME_OPTIONS: { value: Theme; label: string; Icon: LucideIcon }[] = [
  { value: "light", label: "Claro", Icon: Sun },
  { value: "dark", label: "Escuro", Icon: Moon },
  { value: "system", label: "Sistema", Icon: Monitor },
];

function initials(name: string) {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? "").join("") || "?";
}

export default function UserMenu({ name, role }: { name: string; role: string }) {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>("system");
  const [muted, setMutedLocal] = useState(false);
  const [sound, _setSound] = useState<SoundName>("classico");
  const boxRef = useRef<HTMLDivElement>(null);

  // fecha ao clicar fora ou apertar Esc
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // tema e preferencias de notificacao
  useEffect(() => {
    setTheme((localStorage.getItem("atende_theme") as Theme) || "system");
    setMutedLocal(getMute());
    _setSound(getSound());
  }, []);

  useEffect(() => {
    const apply = () => {
      const dark =
        theme === "dark" ||
        (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
      document.documentElement.classList.toggle("dark", dark);
    };
    apply();
    if (theme === "system" && window.matchMedia) {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      mq.addEventListener("change", apply);
      return () => mq.removeEventListener("change", apply);
    }
  }, [theme]);

  function changeTheme(next: Theme) {
    setTheme(next);
    localStorage.setItem("atende_theme", next);
  }

  return (
    <div className="relative flex min-w-0 flex-1 items-center" ref={boxRef}>
      {/* botão do usuário */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-slate-100"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sky-600 text-xs font-bold text-white shadow-sm">
          {initials(name)}
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-sm font-medium text-slate-900">{name}</span>
          <span className="block truncate text-[11px] text-slate-500">
            {role === "ADMIN" ? "Administrador" : "Atendente"}
          </span>
        </span>
        <ChevronUp
          className={`h-4 w-4 shrink-0 text-slate-500 transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden
        />
      </button>

      {/* dropdown (abre acima com largura confortável) */}
      {open && (
        <div
          role="menu"
          className="absolute bottom-full left-0 z-50 mb-2 w-60 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl animate-in fade-in-0 zoom-in-95 duration-150"
        >
          {/* cabeçalho do usuário */}
          <div className="border-b border-slate-100 bg-slate-50 px-3 py-2.5">
            <p className="truncate text-xs font-semibold text-slate-900">{name}</p>
            <p className="truncate text-[11px] text-slate-500">
              {role === "ADMIN" ? "Administrador" : "Atendente"}
            </p>
          </div>

          {/* tema em controle segmentado */}
          <div className="p-3">
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Tema
            </p>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
              {THEME_OPTIONS.map((o) => {
                const active = theme === o.value;
                const Icon = o.Icon;
                return (
                  <button
                    key={o.value}
                    type="button"
                    role="menuitem"
                    onClick={() => changeTheme(o.value)}
                    className={`flex flex-col items-center justify-center gap-1 rounded-md px-1.5 py-1.5 text-[11px] font-medium transition-all ${
                      active
                        ? "bg-white font-semibold text-sky-700 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden />
                    <span>{o.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* notificações e som */}
          <div className="border-t border-slate-100 p-3">
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Notificações
            </p>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const next = !muted;
                setMutedLocal(next);
                setMute(next);
              }}
              className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900"
              title={muted ? "Ativar aviso sonoro" : "Silenciar aviso sonoro"}
            >
              <span className="flex items-center gap-2">
                {muted ? (
                  <BellOff className="h-4 w-4 text-slate-500" aria-hidden />
                ) : (
                  <Bell className="h-4 w-4 text-emerald-600" aria-hidden />
                )}
                <span>{muted ? "Som silenciado" : "Som ativo"}</span>
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  muted ? "bg-slate-100 text-slate-500" : "bg-emerald-100 text-emerald-700"
                }`}
              >
                {muted ? "Off" : "On"}
              </span>
            </button>

            {!muted ? (
              <div className="mt-1.5 grid grid-cols-2 gap-1">
                {SOUND_OPTIONS.map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      _setSound(o.value);
                      setSound(o.value);
                    }}
                    className={`truncate rounded-md px-2 py-1 text-left text-[11px] transition-colors ${
                      sound === o.value
                        ? "bg-sky-50 font-semibold text-sky-700"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            ) : null}

            <div className="mt-1">
              <PushToggle />
            </div>
          </div>

          {/* link do perfil */}
          <div className="border-t border-slate-100 p-1.5">
            <Link
              href="/conta"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900"
            >
              <User className="h-4 w-4 text-slate-500" aria-hidden />
              <span>Meu perfil e senha</span>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
