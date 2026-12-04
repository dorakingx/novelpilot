// Eval-only Executa: forwards one prompt to Anna reverse sampling and returns the text. Not shipped in the app.
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
const pending = new Map();
const write = (m) => process.stdout.write(JSON.stringify(m) + "\n");
let sampling = false;
const rl = createInterface({ input: process.stdin });
rl.on("line", async (line) => {
  if (!line.trim()) return;
  const m = JSON.parse(line);
  if (!("method" in m) && m.id != null) { const p = pending.get(String(m.id)); if (p) { pending.delete(String(m.id)); m.error ? p.reject(m.error) : p.resolve(m.result); } return; }
  const { id, method, params } = m;
  if (method === "initialize") { sampling = Boolean(params?.capabilities?.sampling); return write({ jsonrpc: "2.0", id, result: { protocolVersion: "2.0", server_info: { name: "novelpilot-eval", version: "0.0.1" }, capabilities: { sampling: {} } } }); }
  if (method === "describe") return write({ jsonrpc: "2.0", id, result: { name: "novelpilot-eval", version: "0.0.1", description: "Eval runner (dev only).", tools: [{ name: "sample", description: "One sampling call.", parameters: [{ name: "system", type: "string", description: "", required: true }, { name: "prompt", type: "string", description: "", required: true }, { name: "max_tokens", type: "integer", description: "", required: true }, { name: "json", type: "boolean", description: "", required: false }, { name: "temperature", type: "number", description: "", required: false }], timeout: 120 }] } });
  if (method === "health") return write({ jsonrpc: "2.0", id, result: { status: "ready" } });
  if (method === "invoke") {
    const a = params.arguments; const inv = params.context?.invoke_id;
    if (!sampling) return write({ jsonrpc: "2.0", id, result: { success: false, error: "sampling not negotiated" } });
    const rid = randomUUID();
    const p = new Promise((resolve, reject) => pending.set(rid, { resolve, reject }));
    write({ jsonrpc: "2.0", id: rid, method: "sampling/createMessage", params: { messages: [{ role: "user", content: { type: "text", text: a.prompt } }], systemPrompt: a.system, maxTokens: a.max_tokens, temperature: a.temperature, includeContext: "none", ...(a.json ? { responseFormat: { type: "json_object" }, onUnsupported: "text" } : {}), context: { invoke_id: inv } } });
    try { const r = await p; write({ jsonrpc: "2.0", id, result: { success: true, data: { text: r.content?.text ?? "", model: r.model, stopReason: r.stopReason, usage: r.usage } } }); }
    catch (e) { write({ jsonrpc: "2.0", id, result: { success: false, error: `${e.code}: ${e.message}` } }); }
  }
});
