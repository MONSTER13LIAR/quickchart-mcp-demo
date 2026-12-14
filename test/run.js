// Connects to the server the way an MCP client does, lists the tools and calls each one against the live API.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";

const client = new Client({ name: "demo-test", version: "0.1.0" });
await client.connect(new StdioClientTransport({ command: "node", args: ["src/server.js"] }));

const { tools } = await client.listTools();
console.log("tools:", tools.map((t) => t.name).join(", "));
assert.deepEqual(tools.map((t) => t.name).sort(), ["create_chart_link", "make_qr_code", "make_word_cloud", "render_chart", "render_diagram"]);
for (const t of tools) assert.ok(t.description && t.inputSchema?.properties, `${t.name} has a description and a schema`);

const chart = { type: "bar", data: { labels: ["Mon", "Tue", "Wed", "Thu", "Fri"], datasets: [{ label: "Signups", data: [12, 19, 8, 24, 17] }] } };
const save = (name, item) => { if (item?.type === "image") writeFileSync(`examples/${name}`, Buffer.from(item.data, "base64")); };
const image = (r) => r.content.find((c) => c.type === "image");

let r = await client.callTool({ name: "render_chart", arguments: { chart } });
assert.ok(!r.isError && image(r)?.mimeType === "image/png"); save("chart.png", image(r));
console.log("render_chart:", r.content[0].text, `${Buffer.from(image(r).data, "base64").length} bytes`);

r = await client.callTool({ name: "render_chart", arguments: { chart: JSON.stringify(chart), width: 400, height: 250 } });
assert.ok(!r.isError && image(r), "a chart sent as a string also works");
console.log("render_chart (string config):", r.content[0].text);

r = await client.callTool({ name: "create_chart_link", arguments: { chart } });
assert.ok(!r.isError && /https:\/\/quickchart\.io\/chart\/render\//.test(r.content[0].text));
console.log("create_chart_link:", r.content[0].text.split("\n")[0]);

r = await client.callTool({ name: "make_qr_code", arguments: { text: "https://quickchart.io" } });
assert.ok(!r.isError && image(r)); save("qr.png", image(r));
console.log("make_qr_code:", r.content[0].text);

r = await client.callTool({ name: "render_diagram", arguments: { graph: "digraph { signup -> trial -> paid; trial -> churned }" } });
assert.ok(!r.isError && image(r)); save("diagram.png", image(r));
console.log("render_diagram:", r.content[0].text);

r = await client.callTool({ name: "make_word_cloud", arguments: { text: "charts charts charts api api tools images reports dashboards charts email" } });
assert.ok(!r.isError && image(r)); save("wordcloud.png", image(r));
console.log("make_word_cloud:", r.content[0].text);

// A broken chart must come back as words the model can act on, not as a crash or a picture of an error.
r = await client.callTool({ name: "render_chart", arguments: { chart: "{{ not a chart" } });
assert.ok(r.isError && r.content[0].type === "text");
console.log("broken chart ->", r.content[0].text);

// Input outside the schema is refused before any request is made.
r = await client.callTool({ name: "make_qr_code", arguments: { text: "" } }).catch((e) => ({ isError: true, content: [{ type: "text", text: e.message }] }));
assert.ok(r.isError);
console.log("empty QR text ->", r.content[0].text.replace(/\s+/g, " ").slice(0, 120));

await client.close();
console.log("all checks passed");
