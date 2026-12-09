import type { Command } from "commander";
import { ImstudiumError, instanceUrls, parseSkipKinds } from "@imstudium/sdk";
import { act, getSdk, output } from "../runtime.js";
import { table } from "../kit/format.js";

const KEYS = ["instance", "base-url", "workspace", "skip"] as const;


export function registerConfig(program: Command): void {
  const config = program.command("config").description("Show or change ~/.config/imstudium/config.json");

  config
    .command("show")
    .description("Effective configuration (file + environment + flags)")
    .action(
      act(async () => {
        const sdk = await getSdk();
        const c = sdk.config;
        const aliases = Object.entries(c.courseAliases ?? {});
        output(c, [
          ...table(
            [
              ["instance", c.instanceOrigin],
              ["base-url", c.baseUrl],
              ["workspace", sdk.workspacePath],
              ["skip", c.skip?.length ? c.skip.join(",") : "none"],
              ["semester", c.semesterId ?? "calendar-current"],
              ["oauth client", c.oauth?.clientId ?? "—"],
              ["shortcuts", aliases.length ? aliases.map(([k, v]) => `${k} → ${v}`).join(", ") : "—"],
            ],
          ),
        ].join("\n"));
      }),
    );

  config
    .command("set <key> <value>")
    .description(`Set a key: ${KEYS.join(" | ")}`)
    .action(
      act(async (key: string, value: string) => {
        const sdk = await getSdk();
        if (key === "base-url" || key === "instance") {
          const urls = instanceUrls(value);
          await sdk.saveConfig(urls);
          output({ ok: true, key, value: urls.instanceOrigin, ...urls }, `Set instance = ${urls.instanceOrigin} (API ${urls.baseUrl}) — sign in there: imstudium login`);
          return;
        } else if (key === "workspace") {
          await sdk.saveConfig({ workspacePath: value });
        } else if (key === "skip") {
          const { kinds, unknown } = parseSkipKinds(value);
          if (unknown.length) throw new ImstudiumError(`Unknown skip kind: ${unknown.join(", ")}`, "BAD_ARGS", undefined, "Choose from: video, audio, media (both) or none");
          await sdk.saveConfig({ skip: kinds });
          output({ ok: true, key, value: kinds.join(",") || "none" }, kinds.length ? `Every sync now leaves ${kinds.join(" and ")} files on Stud.IP (override once: sync --skip none)` : "Every sync downloads all file kinds again");
          return;
        } else {
          throw new ImstudiumError(`Unknown key: ${key}`, "BAD_ARGS", undefined, `Valid keys: ${KEYS.join(", ")}`);
        }
        output({ ok: true, key, value }, `Set ${key} = ${value}`);
      }),
    );
}
