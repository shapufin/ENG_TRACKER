/**
 * Dev-only local Chromium PDF/PNG renderer implementing Gotenberg 8's HTTP
 * contract (/health, /forms/chromium/convert/url, /forms/chromium/screenshot/url)
 * so local Windows development and E2E tests work without Docker.
 *
 * Usage: node scripts/dev_pdf_renderer.mjs [--port 3000]
 */
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { chromium } = require(
  path.resolve(__dirname, "../frontend/node_modules/playwright"),
);

const PORT = Number(process.env.PDF_RENDERER_PORT || 3000);
const MAX_QUEUE = Number(process.env.PDF_RENDERER_MAX_QUEUE || 6);

let browserPromise = null;
let activeCount = 0;

async function getBrowser() {
  if (!browserPromise) {
    browserPromise = chromium.launch({ headless: true }).catch((err) => {
      browserPromise = null;
      throw err;
    });
  }
  return browserPromise;
}

/** Parse a multipart/form-data body using Web API Request/FormData (Node 20+). */
async function parseMultipart(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  const webReq = new Request("http://localhost/", {
    method: "POST",
    headers: { "content-type": req.headers["content-type"] || "" },
    body,
  });
  const form = await webReq.formData();
  const fields = {};
  const files = {};
  for (const [k, v] of form.entries()) {
    if (typeof v === "string") {
      fields[k] = v;
    } else {
      files[k] = Buffer.from(await v.arrayBuffer()).toString("utf8");
    }
  }
  return { fields, files };
}

async function renderUrl(kind, { fields, files }) {
  const url = fields.url;
  if (!url) {
    const err = new Error("Missing url field");
    err.status = 400;
    throw err;
  }
  const browser = await getBrowser();
  const context = await browser.newContext({
    viewport: { width: 1240, height: 1754 },
  });
  const page = await context.newPage();
  const consoleErrors = [];
  const badStatuses = [];

  if (fields.failOnConsoleExceptions === "true") {
    page.on("pageerror", (e) => consoleErrors.push(e.message));
  }
  page.on("response", (res) => {
    if (res.status() >= 499) {
      badStatuses.push(`${res.status()} ${res.url()}`);
    }
  });

  try {
    await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });
    if (fields.waitForExpression) {
      await page.waitForFunction(fields.waitForExpression, null, {
        timeout: 30000,
      });
    }
    if (consoleErrors.length > 0) {
      const err = new Error(`Console exception: ${consoleErrors[0]}`);
      err.status = 500;
      throw err;
    }
    if (badStatuses.length > 0) {
      const err = new Error(`Upstream HTTP error: ${badStatuses[0]}`);
      err.status = 500;
      throw err;
    }
    if (fields.emulatedMediaType) {
      await page.emulateMedia({ media: fields.emulatedMediaType });
    }
    if (kind === "screenshot") {
      return await page.screenshot({
        type: fields.format === "jpeg" ? "jpeg" : "png",
        fullPage: true,
      });
    }
    const footerTemplate = files["footer.html"] || "<span></span>";
    const hasFooter = Boolean(files["footer.html"]);
    return await page.pdf({
      format: "A4",
      printBackground: fields.printBackground !== "false",
      preferCSSPageSize: fields.preferCssPageSize === "true",
      displayHeaderFooter: hasFooter,
      headerTemplate: "<span></span>",
      footerTemplate,
      margin: hasFooter
        ? { top: "14mm", right: "12mm", bottom: "16mm", left: "12mm" }
        : undefined,
    });
  } finally {
    await context.close();
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    try {
      await getBrowser();
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          status: "up",
          details: { chromium: { status: "up" } },
        }),
      );
    } catch (err) {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "down", error: err.message }));
    }
    return;
  }

  const isConvert =
    req.method === "POST" && req.url === "/forms/chromium/convert/url";
  const isShot =
    req.method === "POST" && req.url === "/forms/chromium/screenshot/url";
  if (!isConvert && !isShot) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }

  if (activeCount >= MAX_QUEUE) {
    res.writeHead(429, { "Retry-After": "5" });
    res.end("Renderer queue full");
    return;
  }

  activeCount += 1;
  try {
    const parsed = await parseMultipart(req);
    const buf = await renderUrl(isShot ? "screenshot" : "pdf", parsed);
    res.writeHead(200, {
      "Content-Type": isShot ? "image/png" : "application/pdf",
      "Content-Length": buf.length,
    });
    res.end(buf);
  } catch (err) {
    res.writeHead(err.status || 500, { "Content-Type": "text/plain" });
    res.end(err.message || "Render failed");
  } finally {
    activeCount -= 1;
  }
});

async function shutdown() {
  server.close();
  if (browserPromise) {
    const browser = await browserPromise.catch(() => null);
    if (browser) await browser.close();
  }
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Dev PDF renderer listening on http://127.0.0.1:${PORT}`);
});
