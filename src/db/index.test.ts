import { afterEach, expect, it, vi } from "vitest";
import { getDb } from "./index";

afterEach(() => vi.unstubAllEnvs());

it("shares one pool in production, so connections do not pile up", () => {
  vi.stubEnv("NODE_ENV", "production");
  // Never connected to: the pool opens a connection only when a query runs.
  vi.stubEnv("DATABASE_URL", "postgres://nobody@localhost:1/none");
  expect(getDb()).toBe(getDb());
});
