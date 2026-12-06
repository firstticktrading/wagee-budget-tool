import { createHash, randomBytes } from "node:crypto";

/**
 * Rules for signing in. Nothing here touches the database or the request, so
 * the numbers can be read, and tested, in one place.
 */

/** A Sign-in Link is good for fifteen minutes, and for one use. */
export const SIGN_IN_LINK_TTL_MS = 15 * 60 * 1000;

/** A Session lasts thirty days from sign-in. It is not extended by use. */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** No more than this many Sign-in Links per person in the window below. */
export const SIGN_IN_LINK_LIMIT = 5;
export const SIGN_IN_LINK_LIMIT_WINDOW_MS = 15 * 60 * 1000;

export const SESSION_COOKIE = "session";

/** 256 bits from the system's random source, URL-safe. */
export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Only this hash is stored. The token is already 256 random bits, so a plain
 * SHA-256 is enough: there is nothing to brute-force.
 */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}
