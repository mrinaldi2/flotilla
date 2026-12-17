import { defineConfig, loadEnv } from "vite";
import type { UserConfig } from "vite";

// GitHub Pages serves this project site under /flotilla/. Local dev and the
// optional Cloudflare deploy stay at the origin root unless VITE_BASE is set.
function siteBase(envBase: string | undefined): string {
  const value = (process.env["VITE_BASE"] ?? envBase)?.trim();
  if (!value) {
    return "/";
  }
  return value.endsWith("/") ? value : `${value}/`;
}

export default defineConfig(({ mode }): UserConfig => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  return {
    base: siteBase(env["VITE_BASE"]),
  };
});
