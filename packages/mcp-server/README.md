# @flowcyto/mcp-server

STDIO and Streamable HTTP Model Context Protocol (MCP) server (`flowcyto-mcp`) plus origin-hardened localhost `:47831` WebSocket canvas bridge for [FlowCyto](https://github.com/science64/FlowCyto).

## Usage

```bash
flowcyto-mcp --workspace-root /path/to/study
export FLOWCYTO_MCP_TOKEN="replace-with-a-random-secret"
flowcyto-mcp --http --port 47832 --token "$FLOWCYTO_MCP_TOKEN"
```

## License

MIT
