import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"}; try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

/**
 * Headers every answer carries: no guessing file types, no full addresses passed to other
 * sites, and no showing DayFlow inside a frame on someone else's page (so a hidden copy
 * can't be used to trick taps). The editor's own preview is left alone, as it runs in a frame.
 */
// Lovable's hosting adds a small inline script that hides its badge inside frames; this is
// its exact fingerprint, so it runs and nothing else inline does
const LOVABLE_BADGE = "'sha256-rMtRCeJ4Yk5jpztC+/jaFtDclFbMT/8S0iypUz9686Q='";

/**
 * What a page may load and talk to. Scripts: DayFlow's own files and the inline ones the
 * server marked with this request's one-time nonce. Connections: DayFlow, its database,
 * the weather and exchange-rate services, and Lovable's sign-in. Nothing may frame it.
 */
function contentPolicy(nonce: string, https: boolean): string {
  const db = (() => {
    try {
      return new URL(String(import.meta.env["VITE_SUPABASE_URL"])).host;
    } catch {
      return "*.supabase.co";
    }
  })();
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' ${LOVABLE_BADGE}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src 'self' https://${db} wss://${db} https://api.open-meteo.com https://api.frankfurter.app https://oauth.lovable.app`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "media-src 'self' data: blob:",
    "frame-src 'self' https://oauth.lovable.app",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
    ...(https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

const newNonce = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));

/** Local development and the editor's preview, which runs in a frame and isn't locked down. */
function isPreview(request: Request): boolean {
  const host = new URL(request.url).hostname;
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host.startsWith("id-preview--") ||
    host.endsWith(".lovableproject.com")
  );
}

function withSecurityHeaders(request: Request, response: Response, nonce?: string): Response {
  const preview = isPreview(request);
  try {
    const out = new Response(response.body, response);
    out.headers.set("X-Content-Type-Options", "nosniff");
    out.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    if (!preview) {
      // once a browser has seen DayFlow over HTTPS it never tries plain HTTP for a year
      if (new URL(request.url).protocol === "https:")
        out.headers.set("Strict-Transport-Security", "max-age=31536000");
      out.headers.set("X-Frame-Options", "SAMEORIGIN");
      const html = (out.headers.get("content-type") ?? "").includes("text/html");
      out.headers.set(
        "Content-Security-Policy",
        html && nonce
          ? contentPolicy(nonce, new URL(request.url).protocol === "https:")
          : "frame-ancestors 'self'",
      );
    }
    return out;
  } catch {
    // some answers (such as a protocol switch) can't be rebuilt: send them as they are
    return response;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const handler = await getServerEntry();
      // a fresh one-time value for each page; the router puts it on the page's own scripts
      // (the editor's preview gets no content policy, so no nonce either)
      let nonce = request.method === "GET" && !isPreview(request) ? newNonce() : undefined;
      let forward = request;
      if (nonce) {
        try {
          const headers = new Headers(request.headers);
          headers.set("x-dayflow-nonce", nonce);
          forward = new Request(request, { headers });
        } catch {
          // a runtime that can't copy the request still serves the page, with the basic policy
          nonce = undefined;
        }
      }
      const response = await handler.fetch(forward, env, ctx);
      return withSecurityHeaders(request, await normalizeCatastrophicSsrResponse(response), nonce);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
