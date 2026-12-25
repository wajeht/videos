import { createApp, servicePrefixes, type AppType } from "./app.js";
import { createContext, type AppContext } from "./context.js";
import { logCause } from "./logger.js";

export interface DevelopmentClient {
  client: Bun.HTMLBundle;
  publicFiles: Record<string, Bun.BunFile>;
}

export interface ServerInfo {
  server: Bun.Server<undefined>;
  context: AppContext;
  stopMonitoring: () => void;
  startupTasks: Promise<void>;
}

async function runStartupTasks(context: AppContext): Promise<void> {
  try {
    const scan = await context.scanner.scanLibrary();
    if (scan.status === "failed")
      context.logger.warn("Using the previous library after startup scan failed", {
        error: scan.error,
      });
  } catch (error) {
    context.logger.error("Startup library scan failed", { error: logCause(error) });
  }

  try {
    await context.conversions.recoverConversions();
  } catch (error) {
    context.logger.error("Conversion recovery failed", { error: logCause(error) });
  }
}

function scheduleStartupTasks(context: AppContext): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(() => {
      void runStartupTasks(context).then(
        () => resolve(),
        () => resolve(),
      );
    });
  });
}

/** Lets Bun bundle the client on request, and leaves the service paths to the application. */
function developmentOptions(app: AppType, { client, publicFiles }: DevelopmentClient) {
  const handleRequest = (request: Request, server: Bun.Server<undefined>) =>
    app.fetch(request, server);
  const serviceRoutes = Object.fromEntries(
    servicePrefixes.flatMap((prefix) => [
      [prefix, handleRequest],
      [`${prefix}/*`, handleRequest],
    ]),
  );
  return {
    development: { hmr: true },
    routes: { ...publicFiles, ...serviceRoutes, "/*": client },
  };
}

export function startServer(context: AppContext, development?: DevelopmentClient): ServerInfo {
  const app = createApp(context);
  const server = Bun.serve({
    ...(development && developmentOptions(app, development)),
    fetch: app.fetch,
    hostname: context.configuration.app.host,
    port: context.configuration.app.port,
    // Library scans and paused video streams stay quiet for longer than any finite timeout.
    idleTimeout: 0,
  });
  context.logger.info("Server listening", {
    host: context.configuration.app.host,
    port: context.configuration.app.port,
  });

  let stopMonitoring = () => {};
  try {
    stopMonitoring = context.scanner.startMonitoring();
  } catch (error) {
    context.logger.warn("Library monitoring unavailable", { error: logCause(error) });
  }

  const startupTasks = scheduleStartupTasks(context);
  return { server, context, stopMonitoring, startupTasks };
}

export async function stopServer(info: ServerInfo): Promise<void> {
  info.stopMonitoring();
  await info.server.stop();
  await info.startupTasks;
  info.context.database.close();
}

export async function runApplication(development?: DevelopmentClient): Promise<void> {
  process.title = "videos";
  const context = await createContext();
  const info = startServer(context, development);
  let stopping = false;
  const stopApplication = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    context.logger.info("Shutting down", { signal });
    const timeout = setTimeout(() => process.exit(1), 10_000);
    timeout.unref();
    try {
      await stopServer(info);
      clearTimeout(timeout);
      process.exit(0);
    } catch (error) {
      context.logger.error("Graceful shutdown failed", { error: logCause(error) });
      process.exit(1);
    }
  };

  for (const signal of ["SIGINT", "SIGTERM", "SIGQUIT"] as const) {
    process.on(signal, () => void stopApplication(signal));
  }
  process.on("uncaughtException", (error) => {
    context.logger.error("Uncaught exception", { error });
    process.exit(1);
  });
  process.on("unhandledRejection", (error) => {
    context.logger.error("Unhandled rejection", { error: logCause(error) });
    process.exit(1);
  });
}

if (import.meta.main) void runApplication();
