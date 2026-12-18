import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import chalk from "chalk";

export async function connectToMcpServer(url, bearerToken, clientName = "amon-cli") {
    const transport = new StreamableHTTPClientTransport(new URL(url), {
        requestInit: {
            headers: { Authorization: `Bearer ${bearerToken}` },
        },
    });

    const client = new Client({ name: clientName, version: "1.0.0" });
    await client.connect(transport);

    const { tools: mcpTools } = await client.listTools();

    // MCP's tool shape ({name, description, inputSchema}) maps almost
    // directly onto your existing function-calling format — inputSchema
    // IS already JSON Schema, same as your `parameters` field.
    const convertedTools = mcpTools.map((t) => ({
        type: "function",
        function: {
            name: t.name,
            description: t.description || "",
            parameters: t.inputSchema,
        },
    }));

    async function callTool(name, args) {
        try {
            const result = await client.callTool({ name, arguments: args });
            // MCP tool results come back as a content array of blocks —
            // flatten any text blocks into a plain string, matching what
            // your existing callTool dispatcher expects to receive back.
            const textParts = (result.content || [])
                .filter((b) => b.type === "text")
                .map((b) => b.text);
            return textParts.length > 0 ? textParts.join("\n") : JSON.stringify(result.content);
        } catch (error) {
            console.log(chalk.yellow(`MCP tool ${name} failed: ${error.message}`));
            return `Error calling ${name}: ${error.message}`;
        }
    }

    return { tools: convertedTools, callTool, toolNames: mcpTools.map((t) => t.name) };
}
