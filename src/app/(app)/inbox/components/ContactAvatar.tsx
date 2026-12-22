"use client";

import { Users } from "lucide-react";

const AVATAR_TONES = [
  "bg-sky-600 text-white",
  "bg-emerald-600 text-white",
  "bg-indigo-600 text-white",
  "bg-teal-600 text-white",
  "bg-amber-600 text-white",
  "bg-rose-600 text-white",
];

export function ContactAvatar({
  name,
  isGroup,
  size = "md",
}: {
  name: string;
  isGroup?: boolean;
  size?: "sm" | "md";
}) {
  const clean = (name || "?").trim();
  let hash = 0;
  for (let i = 0; i < clean.length; i += 1) hash = (hash * 31 + clean.charCodeAt(i)) | 0;
  const tone = AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
  const parts = clean.split(/\s+/).filter(Boolean);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
      : clean.slice(0, 2).toUpperCase();
  const dim = size === "sm" ? "h-9 w-9 text-xs" : "h-10 w-10 text-xs";

  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-full font-semibold shadow-sm ${dim} ${tone}`}
      aria-hidden
    >
      {isGroup ? <Users className="h-4 w-4" /> : initials}
    </span>
  );
}
