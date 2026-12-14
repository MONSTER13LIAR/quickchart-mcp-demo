# QuickChart MCP server (unofficial demo)

A small [Model Context Protocol](https://modelcontextprotocol.io) server over the public [QuickChart](https://quickchart.io) API. It lets an AI assistant such as Claude, ChatGPT or Cursor draw charts, QR codes, diagrams and word clouds by itself.

This is an unofficial demo built by [Superwired](https://superwired.monster13liar.xyz). It is not made or endorsed by QuickChart. It uses only the open endpoints, so it runs without an API key.

## Tools

| Tool | What it does | QuickChart endpoint |
|---|---|---|
| `render_chart` | Draws a chart from a Chart.js configuration and returns the picture | `POST /chart` |
| `create_chart_link` | Saves a chart and returns a short public URL for emails, documents and pages | `POST /chart/create` |
| `make_qr_code` | Turns text or a URL into a QR code | `GET /qr` |
| `render_diagram` | Draws a Graphviz diagram from DOT source | `GET /graphviz` |
| `make_word_cloud` | Draws a word cloud from text | `POST /wordcloud` |

![Chart drawn through the server](examples/chart.png)

## Run it

Needs Node 20 or newer.

```
git clone https://github.com/MONSTER13LIAR/quickchart-mcp-demo
cd quickchart-mcp-demo
npm install
npm test
```

`npm test` starts the server, connects a real MCP client to it, lists the tools and calls each one against the live API. The pictures in `examples/` are what that run produced.

To use it in Claude Desktop, add this to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "quickchart": { "command": "node", "args": ["/full/path/to/quickchart-mcp-demo/src/server.js"] }
  }
}
```

Then ask: "Chart last week's signups: Mon 12, Tue 19, Wed 8, Thu 24, Fri 17."

Paid QuickChart accounts can set `QUICKCHART_API_KEY`, and it is sent with each request.

## What is handled

- A chart can arrive as a JSON object or as a string. Models send both.
- QuickChart answers a broken chart with a picture of the error. The server reads the error text and returns it as words, so the model can fix its own input.
- Every input has a range and a plain description, and input outside the range is refused before any request is made.
- Requests time out after 20 seconds, and a rate limit is reported as a rate limit.
- Images above about 900 KB are not sent inline. The model is told to make a link.

## What a production version would add

- A hosted server with sign-in, so users connect with one URL and never paste a key.
- The account features: saved chart templates, short links tied to the account, usage.
- Tests in each client that customers use, kept passing as the clients change.

MIT licence.
