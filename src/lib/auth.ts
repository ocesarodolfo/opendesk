import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";

export const SESSION_COOKIE = "atende_session";
const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12h
const AUTH_CACHE_TTL_MS = 30 * 1000; // 30s

export type SessionPayload = {
  sub: string; // userId
  name: string;
  role: "ADMIN" | "AGENT";
};

type CachedAuthUser = {
  active: boolean;
  role: "ADMIN" | "AGENT";
  name: string;
  expiresAt: number;
};

const globalForAuth = globalThis as unknown as {
  __auth_user_cache?: Map<string, CachedAuthUser>;
};

function getAuthCache(): Map<string, CachedAuthUser> {
  if (!globalForAuth.__auth_user_cache) {
    globalForAuth.__auth_user_cache = new Map();
  }
  return globalForAuth.__auth_user_cache;
}

export function invalidateUserAuthCache(userId: string): void {
  getAuthCache().delete(userId);
}

function getSecret(): Uint8Array {
  const raw = process.env.JWT_SECRET ?? "";
  if (raw.length < 32 && process.env.NODE_ENV !== "development") {
    throw new Error("JWT_SECRET precisa ter ao menos 32 caracteres (ver .env)");
  }
  return new TextEncoder().encode(raw || "dev-secret-insecure-change-me-please-32c");
}

// ------------------------------------------------------------------ senha
export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 12);
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

// ------------------------------------------------------------------ jwt
export async function createSession(payload: SessionPayload): Promise<void> {
  const token = await new SignJWT({ name: payload.name, role: payload.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(getSecret());

  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

// Cookie JWT resulta em problema de type import: usamos namespace explicito
export async function getSession(): Promise<SessionPayload | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getSecret());
    if (!payload.sub) return null;

    const cache = getAuthCache();
    const now = Date.now();
    let cached = cache.get(payload.sub);

    if (!cached || cached.expiresAt <= now) {
      const dbUser = await prisma.user.findUnique({
        where: { id: payload.sub },
        select: { active: true, role: true, name: true },
      });
      if (!dbUser) {
        cache.delete(payload.sub);
        return null;
      }
      cached = {
        active: dbUser.active,
        role: dbUser.role === "ADMIN" ? "ADMIN" : "AGENT",
        name: dbUser.name,
        expiresAt: now + AUTH_CACHE_TTL_MS,
      };
      cache.set(payload.sub, cached);
    }

    if (!cached.active) return null;

    return {
      sub: payload.sub,
      name: cached.name,
      role: cached.role,
    };
  } catch {
    return null;
  }
}

export async function clearSession(): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
}

// Uso em Server Components: redireciona se nao autenticado
export async function requireSession(): Promise<SessionPayload> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}
