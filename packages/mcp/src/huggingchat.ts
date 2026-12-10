import { spawn, type ChildProcess } from "node:child_process";

/**
 * HuggingChat (huggingface.co/chat) adds a remote MCP server from a link:
 * `/?mcp=<url>&mcp_name=<name>` opens its Add server form filled in, and the
 * student confirms. It reaches servers from Hugging Face's side, so the door
 * needs a public https address: a Cloudflare quick tunnel gives one with no account.
 */
export const HUGGINGCHAT = "https://huggingface.co/chat/";

export function huggingChatLink(publicUrl: string, key: string, name = "ImStudium"): string {
  const url = `${publicUrl.replace(/\/+$/, "")}/mcp/${key}`;
  return `${HUGGINGCHAT}?mcp=${encodeURIComponent(url)}&mcp_name=${encodeURIComponent(name)}`;
}

/** The https://….trycloudflare.com address cloudflared prints, or null. */
export function tunnelUrlFrom(text: string): string | null {
  return /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(text)?.[0] ?? null;
}

/** Starts `cloudflared tunnel --url` to the door and resolves with its public address. */
export function startQuickTunnel(port: number, timeoutMs = 45_000): Promise<{ url: string; child: ChildProcess }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.IMSTUDIUM_CLOUDFLARED || "cloudflared", ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${port}`], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let seen = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("cloudflared gave no address within 45 s"));
    }, timeoutMs);
    const onData = (d: Buffer) => {
      seen += d.toString();
      const url = tunnelUrlFrom(seen);
      if (url) {
        clearTimeout(timer);
        resolve({ url, child });
      }
    };
    child.stdout!.on("data", onData);
    child.stderr!.on("data", onData);
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(
        (e as NodeJS.ErrnoException).code === "ENOENT"
          ? new Error("cloudflared is not installed. macOS: brew install cloudflared · Windows: winget install Cloudflare.cloudflared · Linux: https://pkg.cloudflare.com. Or run your own tunnel and pass --public-url https://…")
          : e,
      );
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`cloudflared stopped (exit ${code}) before it gave an address`));
    });
  });
}
