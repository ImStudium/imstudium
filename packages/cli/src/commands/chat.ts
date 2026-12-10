import type { Command } from "commander";
import { resolveMcpLaunch } from "../setup.js";
import { act, getSdk } from "../runtime.js";

/**
 * `imstudium chat`: ask about the semester in the terminal, with the model
 * running at the student's university (GWDG, KI:connect.nrw, any OpenAI-
 * compatible endpoint) or on this computer (Ollama), and the tools here.
 * The MCP server runs the chat (`imstudium-mcp --chat`), as it runs the HTTP door.
 */
export function registerChat(program: Command): void {
  program
    .command("chat")
    .description("Ask about your semester with your university's AI (GWDG, KI:connect.nrw) or a local model; pages stay with them or on this computer")
    .argument("[question...]", "One question; without it the chat stays open")
    .option("--provider <id>", "gwdg (default), kiconnect, ollama, or any name with --base-url")
    .option("--model <id>", "The model to use (each provider has a default)")
    .option("--base-url <url>", "An OpenAI-compatible endpoint: Open WebUI, HAWKI, your own")
    .option("--set-key", "Save the provider's API key (0600) and stop")
    .action(
      act(async (question: string[], opts: { provider?: string; model?: string; baseUrl?: string; setKey?: boolean }) => {
        const { spawn } = await import("node:child_process");
        const launch = resolveMcpLaunch();
        const args = [...launch.args, "--chat"];
        if (opts.provider) args.push("--provider", opts.provider);
        if (opts.model) args.push("--model", opts.model);
        if (opts.baseUrl) args.push("--base-url", opts.baseUrl);
        if (opts.setKey) args.push("--set-key");
        args.push(...question);
        const sdk = await getSdk();
        const child = spawn(launch.command, args, {
          stdio: "inherit",
          env: { ...process.env, IMSTUDIUM_WORKSPACE: process.env.IMSTUDIUM_WORKSPACE || sdk.workspacePath },
        });
        const code = await new Promise<number>((resolve) => child.on("exit", (c) => resolve(c ?? 0)));
        if (code) process.exitCode = code;
      }),
    );
}
