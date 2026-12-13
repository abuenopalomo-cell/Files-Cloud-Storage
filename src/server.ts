import Fastify from "fastify";

export function buildServer() {
  const app = Fastify({ logger: true, bodyLimit: 1024 * 1024 });

  app.get("/health", async () => ({
    status: "ok",
    service: "files-cloud-storage",
    milestone: "0.1-foundation",
  }));

  return app;
}

const isDirectRun = process.argv[1] !== undefined &&
  import.meta.url === new URL(`file://${process.argv[1]}`).href;

if (isDirectRun) {
  const app = buildServer();
  const host = process.env.HOST ?? "127.0.0.1";
  const port = Number(process.env.PORT ?? "8787");

  app.listen({ host, port }).catch((error: unknown) => {
    app.log.error(error);
    process.exitCode = 1;
  });
}
