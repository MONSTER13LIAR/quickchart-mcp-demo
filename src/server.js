#!/usr/bin/env node
// An MCP server over the public QuickChart API (https://quickchart.io/documentation/).
// Unofficial demo. No API key is needed for the endpoints used here.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const BASE = process.env.QUICKCHART_BASE_URL || "https://quickchart.io";
const KEY = process.env.QUICKCHART_API_KEY || ""; // optional: paid accounts send their key
const TIMEOUT_MS = 20000;
const MAX_IMAGE_BYTES = 900_000; // images above this come back as a link instead, so a reply never floods the model

const fail = (text) => ({ isError: true, content: [{ type: "text", text }] });

async function call(path, { method = "GET", body, query } = {}) {
  const url = new URL(path, BASE);
  for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method,
      signal: ctl.signal,
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(KEY ? { ...body, key: KEY } : body) : undefined,
    });
    const type = (res.headers.get("content-type") || "").split(";")[0];
    const bytes = Buffer.from(await res.arrayBuffer());
    return { ok: res.ok, status: res.status, type, bytes, error: res.headers.get("x-quickchart-error") || "" };
  } catch (e) {
    return { ok: false, status: 0, type: "", bytes: Buffer.alloc(0), error: e.name === "AbortError" ? "QuickChart did not answer in 20 seconds." : `Could not reach QuickChart: ${e.message}` };
  } finally {
    clearTimeout(timer);
  }
}

// QuickChart answers a bad chart with a 400 and a picture of the error. The model needs the words, not the picture.
function problem(r, what) {
  if (r.status === 0) return fail(r.error);
  if (r.status === 429) return fail("QuickChart's rate limit was reached. Wait a moment and try again, or set QUICKCHART_API_KEY.");
  const detail = r.error || (r.type.startsWith("text") || r.type.includes("json") ? r.bytes.toString("utf8").slice(0, 400) : "");
  return fail(`QuickChart refused the ${what} (HTTP ${r.status}).${detail ? " " + detail : ""} Check the input and try again.`);
}

function picture(r, note) {
  if (r.bytes.length > MAX_IMAGE_BYTES) return { content: [{ type: "text", text: `${note} The image is ${Math.round(r.bytes.length / 1024)} KB, too large to return inline. Use create_chart_link to get a URL instead.` }] };
  if (r.type === "image/svg+xml") return { content: [{ type: "text", text: note }, { type: "text", text: r.bytes.toString("utf8") }] };
  return { content: [{ type: "text", text: note }, { type: "image", data: r.bytes.toString("base64"), mimeType: r.type || "image/png" }] };
}

// A chart is a Chart.js configuration. Models sometimes send it as an object and sometimes as a string; both work.
const chartConfig = z.union([z.record(z.string(), z.any()), z.string().min(2)]).describe(
  'A Chart.js configuration: {"type":"bar","data":{"labels":[...],"datasets":[{"label":"...","data":[...]}]},"options":{...}}. Types include bar, line, pie, doughnut, radar, scatter and more.');
const size = {
  width: z.number().int().min(50).max(3000).default(600).describe("Width in pixels."),
  height: z.number().int().min(50).max(3000).default(400).describe("Height in pixels."),
  backgroundColor: z.string().default("white").describe('Background colour, for example "white", "transparent" or "#0f172a".'),
  version: z.string().optional().describe('Chart.js version, for example "2", "3" or "4". Leave out for the QuickChart default.'),
};

const server = new McpServer({ name: "quickchart-demo", version: "0.1.0" });

server.registerTool("render_chart", {
  title: "Render a chart",
  description: "Draw a chart from a Chart.js configuration and return the picture. Use this when the user should see the chart now. For a link to put in an email, a document or a web page, use create_chart_link.",
  inputSchema: { chart: chartConfig, ...size, format: z.enum(["png", "webp", "svg"]).default("png").describe("Image format.") },
  annotations: { readOnlyHint: true, openWorldHint: true },
}, async ({ chart, width, height, backgroundColor, version, format }) => {
  const r = await call("/chart", { method: "POST", body: { chart, width, height, backgroundColor, format, ...(version ? { version } : {}) } });
  if (!r.ok) return problem(r, "chart");
  return picture(r, `Chart rendered (${width} x ${height}, ${format}).`);
});

server.registerTool("create_chart_link", {
  title: "Create a chart link",
  description: "Save a chart and return a short URL that shows it as an image. Use this when the chart has to live in an email, a document, a chat message or a web page. The link is public: anyone who has it can see the chart.",
  inputSchema: { chart: chartConfig, ...size, format: z.enum(["png", "webp", "svg", "pdf"]).default("png").describe("Format the link serves.") },
  annotations: { readOnlyHint: false, openWorldHint: true },
}, async ({ chart, width, height, backgroundColor, version, format }) => {
  const r = await call("/chart/create", { method: "POST", body: { chart, width, height, backgroundColor, format, ...(version ? { version } : {}) } });
  if (!r.ok) return problem(r, "chart");
  let url = "";
  try { const j = JSON.parse(r.bytes.toString("utf8")); if (j.success) url = j.url; } catch { /* not JSON */ }
  if (!url) return fail("QuickChart answered, but without a link. Try again.");
  return { content: [{ type: "text", text: `Chart link: ${url}\nThe link is public and shows the chart as ${format}.` }] };
});

server.registerTool("make_qr_code", {
  title: "Make a QR code",
  description: "Turn text or a URL into a QR code picture.",
  inputSchema: {
    text: z.string().min(1).max(2000).describe("The text or URL the code should hold."),
    size: z.number().int().min(50).max(1500).default(300).describe("Width and height in pixels."),
    format: z.enum(["png", "svg"]).default("png").describe("Image format."),
    dark: z.string().regex(/^[0-9a-fA-F]{3,8}$/).optional().describe('Colour of the dark squares as hex without "#", for example "000000".'),
    light: z.string().regex(/^[0-9a-fA-F]{3,8}$/).optional().describe('Colour of the light squares as hex without "#", for example "ffffff".'),
  },
  annotations: { readOnlyHint: true, openWorldHint: true },
}, async ({ text, size, format, dark, light }) => {
  const r = await call("/qr", { query: { text, size, format, dark, light } });
  if (!r.ok) return problem(r, "QR code");
  return picture(r, `QR code for "${text.length > 60 ? text.slice(0, 57) + "..." : text}" (${size} px, ${format}).`);
});

server.registerTool("render_diagram", {
  title: "Render a Graphviz diagram",
  description: 'Draw a diagram from Graphviz DOT source, for example "digraph { signup -> trial -> paid }". Good for flows, trees and dependency graphs.',
  inputSchema: {
    graph: z.string().min(3).max(20000).describe("Graphviz DOT source."),
    layout: z.enum(["dot", "neato", "fdp", "twopi", "circo"]).default("dot").describe("Layout engine. dot suits flows and trees."),
    format: z.enum(["svg", "png"]).default("png").describe("Image format."),
  },
  annotations: { readOnlyHint: true, openWorldHint: true },
}, async ({ graph, layout, format }) => {
  const r = await call("/graphviz", { query: { graph, layout, format } });
  if (!r.ok) return problem(r, "diagram");
  return picture(r, `Diagram rendered (${layout}, ${format}).`);
});

server.registerTool("make_word_cloud", {
  title: "Make a word cloud",
  description: "Draw a word cloud from a block of text. Words that appear more often are drawn larger.",
  inputSchema: {
    text: z.string().min(1).max(50000).describe("The text to draw from."),
    width: z.number().int().min(100).max(2000).default(600).describe("Width in pixels."),
    height: z.number().int().min(100).max(2000).default(400).describe("Height in pixels."),
    removeStopwords: z.boolean().default(true).describe("Leave out common words such as the, and, of."),
    maxNumWords: z.number().int().min(5).max(500).default(100).describe("Largest number of words to draw."),
  },
  annotations: { readOnlyHint: true, openWorldHint: true },
}, async ({ text, width, height, removeStopwords, maxNumWords }) => {
  const r = await call("/wordcloud", { method: "POST", body: { text, width, height, removeStopwords, maxNumWords, format: "png" } });
  if (!r.ok) return problem(r, "word cloud");
  return picture(r, `Word cloud rendered (${width} x ${height}).`);
});

await server.connect(new StdioServerTransport());
