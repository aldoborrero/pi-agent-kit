/**
 * tuicr Extension
 *
 * Registers a `tuicr` tool that the LLM can call to launch the tuicr TUI
 * for interactive code review. Suspends the pi TUI and runs tuicr full-screen
 * with terminal access. Captures exported instructions via --stdout.
 */

import { execSync, spawnSync } from "node:child_process";
import { closeSync, openSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "@sinclair/typebox";
import { once } from "./once.ts";

export default function (pi: ExtensionAPI) {
  once(pi, "pi-tuicr", () => {
	pi.registerTool({
		name: "tuicr",
		label: "tuicr",
		description:
			"Launch an interactive code review that takes over the user's terminal. Only when the user asks for one.",
		promptGuidelines: [
			"Use tuicr only when the user asks to review changes; never launch it on your own after finishing work",
			"The user's exported review instructions are returned as the tool result",
		],
		parameters: Type.Object({
			directory: Type.Optional(
				Type.String({ description: "Git repo path (default: cwd)" }),
			),
			revisions: Type.Optional(
				Type.String({ description: "Commit range (e.g. HEAD~3..HEAD)" }),
			),
		}),

		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			// Check tuicr is installed
			try {
				execSync("command -v tuicr", { stdio: "ignore" });
			} catch {
				return {
					content: [
						{
							type: "text",
							text: "tuicr is not installed. Install via: nix run github:agavra/tuicr",
						},
					],
				};
			}

			const targetDir = params.directory || ctx.cwd;

			// Check it's a git repo
			try {
				execSync("git rev-parse --git-dir", {
					cwd: targetDir,
					stdio: "ignore",
				});
			} catch {
				return {
					content: [{
						type: "text",
						text: `Not a git repository: ${targetDir}`,
					}],
				};
			}

			// RPC clients (e.g. an editor through ACP) have no terminal to hand to tuicr.
			if (!ctx.hasUI || ctx.mode !== "tui") {
				return {
					content: [{
						type: "text",
						text: "tuicr needs pi's terminal UI, which this session doesn't have. Ask the user to review the changes another way.",
					}],
				};
			}

			// Build tuicr args
			const tuicrArgs: string[] = ["--stdout"];
			if (params.revisions) {
				tuicrArgs.push("-r", params.revisions);
			}

			// --stdout writes export to stdout; redirect to file so TUI uses stderr
			const outputFile = join(tmpdir(), `tuicr-${Date.now()}.md`);

			// Run tuicr with full terminal access
			try {
				let cancelled = false;
				let exitStatus: number | null = null;
				try {
					await ctx.ui.custom<number | null>((tui, _theme, _kb, done) => {
						tui.stop();
						process.stdout.write("\x1b[2J\x1b[H");

						const fd = openSync(outputFile, "w");
						try {
							const result = spawnSync("tuicr", tuicrArgs, {
								stdio: ["inherit", fd, "inherit"],
								env: process.env,
								cwd: targetDir,
							});
							tui.start();
							tui.requestRender(true);
							exitStatus = result.status;
							done(result.status);
						} finally {
							closeSync(fd);
						}

						return { render: () => [], invalidate: () => {} };
					});
				} catch {
					// ui.custom throws when the user cancels
					cancelled = true;
				}

				// A non-zero or null exit status also signals a user cancel
				if (cancelled || exitStatus !== 0) {
					return {
						content: [
							{
								type: "text",
								text: "Review cancelled by user.",
							},
						],
					};
				}

				// Read captured instructions, stripping terminal escape sequences
				const ansiRegex =
					/(?:\x1b\].*?(?:\x1b\\|\x07)|\x1b[\[()#;?]*[0-9;]*[A-Za-z@`\^\[\]{}|~=><]|\x9b[0-9;]*[A-Za-z@`\^\[\]{}|~=><])/g;
				let instructions = "";
				try {
					instructions = readFileSync(outputFile, "utf-8").replace(ansiRegex, "").trim();
				} catch {}

				if (instructions) {
					return {
						content: [
							{
								type: "text",
								text: `Review completed:\n${instructions}`,
							},
						],
					};
				}

				return {
					content: [
						{
							type: "text",
							text: "Review completed. No instructions were exported. The user may paste instructions.",
						},
					],
				};
			} finally {
				try {
					rmSync(outputFile, { force: true });
				} catch {}
			}
		},
	});

  });
}
