import path from "node:path";
import fs from "node:fs";
import express from "express";
import { ROOT, config, configProblems, credentialsReady, publicConfig } from "./config.js";
import { createApiRouter } from "./routes.js";
import { checkMailer } from "./mailer.js";
import "./db.js";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

// CORS for the Vite dev server. In production the SPA is served from this same
// origin, so no cross-origin allowance is needed.
app.use((req, res, next) => {
  const origin = req.get("origin");
  if (origin && config.allowedOrigins.includes(origin)) {
    res.set("Access-Control-Allow-Origin", origin);
    res.set("Vary", "Origin");
    res.set("Access-Control-Allow-Headers", "Content-Type, X-Admin-Token");
    // Needed so the session cookie travels from the Vite dev server to the API.
    res.set("Access-Control-Allow-Credentials", "true");
    res.set("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS");
    res.set("Access-Control-Max-Age", "600");
  }
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

app.use((req, res, next) => {
  res.set("X-Content-Type-Options", "nosniff");
  res.set("Referrer-Policy", "strict-origin-when-cross-origin");
  if (req.path.startsWith("/api/")) res.set("Cache-Control", "no-store");
  next();
});

app.use("/api", createApiRouter());

// Serve the built single-file SPA when it exists.
const dist = path.join(ROOT, "dist");
if (fs.existsSync(path.join(dist, "index.html"))) {
  app.use(express.static(dist, { index: false, maxAge: "1h" }));
  app.use((_req, res) => res.sendFile(path.join(dist, "index.html")));
} else {
  app.use((_req, res) =>
    res
      .status(200)
      .type("text/plain")
      .send("BLOXXY payments API is running. Build the frontend with `npm run build` to serve the shop here."),
  );
}

const server = app.listen(config.port, config.host, () => {
  const info = publicConfig();
  console.log(`\n  BLOXXY payments API  →  http://localhost:${config.port}`);
  console.log(`  mode              : ${info.mode}`);
  console.log(`  credentials ready : ${credentialsReady ? "yes" : "no"}`);
  console.log(`  webhook secret    : ${info.webhookConfigured ? "configured" : "not set"}`);
  console.log(`  database          : ${config.dbFile}`);
  checkMailer().then((status) => console.log(`  verification mail : ${status}\n`));
  const problems = configProblems();
  if (problems.length) {
    console.log("\n  Setup needed:");
    for (const p of problems) console.log(`   • ${p}`);
  }
  console.log("");
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
