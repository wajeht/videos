import path from "node:path";

import { serveStatic } from "@hono/bun";
import { Hono } from "hono";
import { compress } from "hono/compress";
import { csrf } from "hono/csrf";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import { trimTrailingSlash } from "hono/trailing-slash";

import { createApiRouter } from "./api.js";
import type { AppContext } from "./context.js";
import { createMediaRouter } from "./media/media.routes.js";
import { createMiddleware } from "./middleware.js";

export const servicePrefixes = ["/api", "/media", "/covers", "/hls", "/healthz"];

function isServicePath(requestPath: string): boolean {
  return servicePrefixes.some(
    (prefix) => requestPath === prefix || requestPath.startsWith(`${prefix}/`),
  );
}

export function createApp(
  context: AppContext,
  clientDirectory = path.join(import.meta.dir, "../dist/client"),
) {
  const app = new Hono();
  const middleware = createMiddleware(context.logger, context.configuration.app.env);

  app.use("*", trimTrailingSlash());
  app.use("*", csrf());
  app.use("*", requestId());
  app.use("*", middleware.requestLogger);
  app.use("*", compress());
  app.use(
    "*",
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:"],
        mediaSrc: ["'self'", "blob:"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
      },
    }),
  );
  app.use("/api/*", middleware.apiCache);

  const routedApp = app
    .get("/healthz", (c) => c.json({ status: "ok" }))
    .route("/api", createApiRouter(context))
    .route("/", createMediaRouter(context));

  if (context.configuration.app.env === "production") {
    routedApp.use("/manifest.webmanifest", async (c, next) => {
      c.header("Cache-Control", "no-cache");
      await next();
    });
    routedApp.use("/assets/*", async (c, next) => {
      c.header("Cache-Control", "public, max-age=31536000, immutable");
      await next();
    });
    routedApp.use("/assets/*", serveStatic({ root: clientDirectory }));
    routedApp.use("*", (c, next) => {
      if (isServicePath(c.req.path)) return next();
      if (c.req.path === "/" || c.req.path === "/index.html") {
        c.header("Cache-Control", "no-cache");
      }
      return serveStatic({ root: clientDirectory })(c, next);
    });
    routedApp.get("*", async (c, next) => {
      if (isServicePath(c.req.path) || path.extname(c.req.path)) return next();
      c.header("Cache-Control", "no-cache");
      return serveStatic({ root: clientDirectory, path: "index.html" })(c, next);
    });
  }

  routedApp.notFound(middleware.notFound);
  routedApp.onError(middleware.onError);
  return routedApp;
}

export type AppType = ReturnType<typeof createApp>;
