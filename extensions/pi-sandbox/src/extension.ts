
/**
 * Sandbox Extension - OS-level sandboxing for bash commands
 *
 * Uses @anthropic-ai/sandbox-runtime to enforce filesystem and network
 * restrictions on bash commands at the OS level (sandbox-exec on macOS,
 * bubblewrap on Linux).
 *
 * Config files (merged, project takes precedence):
 * - ~/.pi/agent/settings.json under key "sandbox" (global)
 * - <cwd>/.pi/settings.json under key "sandbox" (project-local)
 * - legacy fallback: ~/.pi/agent/sandbox.json and <cwd>/.pi/sandbox.json
 *
 * Example .pi/settings.json:
 * ```json
 * {
 *   "enabled": true,
 *   "network": {
 *     "allowedDomains": ["github.com", "*.github.com"],
 *     "deniedDomains": []
 *   },
 *   "filesystem": {
 *     "denyRead": ["~/.ssh", "~/.aws"],
 *     "allowWrite": [".", "/tmp"],
 *     "denyWrite": [".env"]
 *   }
 * }
 * ```
 *
 * Usage:
 * - `pi -e ./sandbox` - sandbox enabled with default/config settings
 * - `pi -e ./sandbox --no-sandbox` - disable sandboxing
 * - `/sandbox` - show current sandbox configuration
 *
 * Setup:
 * 1. Copy sandbox/ directory to ~/.pi/agent/extensions/
 * 2. Run `npm install` in ~/.pi/agent/extensions/sandbox/
 *
 * Linux also requires: bubblewrap, socat, ripgrep
 */

import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SandboxManager, type SandboxRuntimeConfig } from "@anthropic-ai/sandbox-runtime";
import { SettingsManager, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type BashOperations, createBashTool, getAgentDir } from "@earendil-works/pi-coding-agent";
import { createUiColors } from "@aldoborrero/pi-common";
import { loadNatives } from "@aldoborrero/pi-natives/src/natives.ts";
import { createNativeShellOperations, shutdownNativeShellSessions } from "@aldoborrero/pi-natives/src/shell-ops.ts";
import { once } from "./once.ts";

// Native addon loads once per process; null when unavailable (fallback: local bash).
const natives = await loadNatives();

interface SandboxConfig extends SandboxRuntimeConfig {
	enabled?: boolean;
}

const DEFAULT_CONFIG: SandboxConfig = {
	enabled: false,
	network: {
		allowedDomains: [
			"npmjs.org",
			"*.npmjs.org",
			"registry.npmjs.org",
			"registry.yarnpkg.com",
			"pypi.org",
			"*.pypi.org",
			"github.com",
			"*.github.com",
			"api.github.com",
			"raw.githubusercontent.com",
		],
		deniedDomains: [],
	},
	filesystem: {
		denyRead: ["~/.ssh", "~/.aws", "~/.gnupg"],
		allowWrite: [".", "/tmp"],
		denyWrite: [".env", ".env.*", "*.pem", "*.key"],
	},
};

function normalizeConfig(raw: unknown): Partial<SandboxConfig> {
	if (!raw || typeof raw !== "object") return {};
	return raw as Partial<SandboxConfig>;
}

/**
 * Resolve the native shell backend (persistent brush-core session).
 *
 * Default: **on** when the addon is available (fell back silently to the
 * SDK local shell ops otherwise — pi-natives already surfaces a
 * session-start diagnostic when its addon fails to load).
 *
 * Priority: `PI_SHELL_NATIVE` env override > settings > default-on.
 * Settings under the `nativeShell` key (global + project):
 *
 * ```jsonc
 * // .pi/settings.json or ~/.pi/agent/settings.json
 * { "nativeShell": { "enabled": false } }  // opt out
 * ```
 *
 * Env: `PI_SHELL_NATIVE=1|true|yes` forces on; any other value forces off.
 */
export function resolveNativeShellEnabled(cwd: string): boolean {
	const env = process.env.PI_SHELL_NATIVE;
	if (env !== undefined) return /^(1|true|yes)$/i.test(env);
	try {
		const manager = SettingsManager.create(cwd);
		const read = (settings: Record<string, unknown> | undefined) =>
			(settings?.nativeShell as { enabled?: unknown } | undefined)?.enabled;
		const project = read(manager.getProjectSettings() as Record<string, unknown>);
		if (project !== undefined) return project === true;
		const global = read(manager.getGlobalSettings() as Record<string, unknown>);
		if (global !== undefined) return global === true;
	} catch {
		// settings unavailable — default below applies
	}
	return true;
}

function createBashToolOptions(cwd: string, nativeShellEnabled: boolean): { operations?: BashOperations } | undefined {
	if (nativeShellEnabled && natives?.Shell) {
		return { operations: createNativeShellOperations(natives) };
	}
	// Default (and fallback when the addon is missing): SDK local shell ops.
	return undefined;
}

function readLegacyConfig(path: string): Partial<SandboxConfig> {
	if (!existsSync(path)) return {};
	try {
		return normalizeConfig(JSON.parse(readFileSync(path, "utf-8")));
	} catch (e) {
		console.error(`Warning: Could not parse ${path}: ${e}`);
		return {};
	}
}

function loadConfig(cwd: string): SandboxConfig {
	const projectConfigPath = join(cwd, ".pi", "sandbox.json");
	const globalConfigPath = join(getAgentDir(), "sandbox.json");

	let globalConfig: Partial<SandboxConfig> = {};
	let projectConfig: Partial<SandboxConfig> = {};

	try {
		const manager = SettingsManager.create(cwd);
		const globalSettings = manager.getGlobalSettings() as Record<string, unknown>;
		const projectSettings = manager.getProjectSettings() as Record<string, unknown>;
		globalConfig = normalizeConfig(globalSettings.sandbox);
		projectConfig = normalizeConfig(projectSettings.sandbox);
	} catch {
		// fall through to legacy files only
	}

	if (Object.keys(globalConfig).length === 0) {
		globalConfig = readLegacyConfig(globalConfigPath);
	}
	if (Object.keys(projectConfig).length === 0) {
		projectConfig = readLegacyConfig(projectConfigPath);
	}

	return deepMerge(deepMerge(DEFAULT_CONFIG, globalConfig), projectConfig);
}

function deepMerge(base: SandboxConfig, overrides: Partial<SandboxConfig>): SandboxConfig {
	const result: SandboxConfig = { ...base };

	if (overrides.enabled !== undefined) result.enabled = overrides.enabled;
	if (overrides.network) {
		result.network = { ...base.network, ...overrides.network };
	}
	if (overrides.filesystem) {
		result.filesystem = { ...base.filesystem, ...overrides.filesystem };
	}

	const extOverrides = overrides as {
		ignoreViolations?: Record<string, string[]>;
		enableWeakerNestedSandbox?: boolean;
	};
	const extResult = result as { ignoreViolations?: Record<string, string[]>; enableWeakerNestedSandbox?: boolean };

	if (extOverrides.ignoreViolations) {
		extResult.ignoreViolations = extOverrides.ignoreViolations;
	}
	if (extOverrides.enableWeakerNestedSandbox !== undefined) {
		extResult.enableWeakerNestedSandbox = extOverrides.enableWeakerNestedSandbox;
	}

	return result;
}

function createSandboxedBashOps(): BashOperations {
	return {
		async exec(command, cwd, { onData, signal, timeout }) {
			if (!existsSync(cwd)) {
				throw new Error(`Working directory does not exist: ${cwd}`);
			}

			const wrappedCommand = await wrapSandboxCommand(command);

			return new Promise((resolve, reject) => {
				const child = spawn("bash", ["-c", wrappedCommand], {
					cwd,
					detached: true,
					stdio: ["ignore", "pipe", "pipe"],
				});

				let timedOut = false;
				let timeoutHandle: NodeJS.Timeout | undefined;

				if (timeout !== undefined && timeout > 0) {
					timeoutHandle = setTimeout(() => {
						timedOut = true;
						if (child.pid) {
							try {
								process.kill(-child.pid, "SIGKILL");
							} catch {
								child.kill("SIGKILL");
							}
						}
					}, timeout * 1000);
				}

				child.stdout?.on("data", (chunk) => onData(chunk));
				child.stderr?.on("data", (chunk) => onData(chunk));

				child.on("error", (err) => {
					if (timeoutHandle) clearTimeout(timeoutHandle);
					reject(err);
				});

				const onAbort = () => {
					if (child.pid) {
						try {
							process.kill(-child.pid, "SIGKILL");
						} catch {
							child.kill("SIGKILL");
						}
					}
				};

				signal?.addEventListener("abort", onAbort, { once: true });

				child.on("close", (code) => {
					cleanupSandboxCommand();
					if (timeoutHandle) clearTimeout(timeoutHandle);
					signal?.removeEventListener("abort", onAbort);

					if (signal?.aborted) {
						reject(new Error("aborted"));
					} else if (timedOut) {
						reject(new Error(`timeout:${timeout}`));
					} else {
						resolve({ exitCode: code });
					}
				});
			});
		},
	};
}

export interface BackgroundSandboxState {
	requested: boolean;
	ready: boolean;
	generation: object;
}

const backgroundSandbox = new WeakMap<ExtensionAPI, () => BackgroundSandboxState>();

export function getBackgroundSandboxState(pi: ExtensionAPI): BackgroundSandboxState {
	const read = backgroundSandbox.get(pi);
	if (!read) throw new Error("Background process sandbox policy is unavailable.");
	return read();
}

export function wrapSandboxCommand(command: string): Promise<string> {
	return SandboxManager.wrapWithSandbox(command);
}

export function cleanupSandboxCommand(): void {
	SandboxManager.cleanupAfterCommand();
}

export default function (pi: ExtensionAPI) {
  once(pi, "pi-sandbox", () => {
	pi.registerFlag("no-sandbox", {
		description: "Disable OS-level sandboxing for bash commands",
		type: "boolean",
		default: false,
	});

	let projectCwd = process.cwd();
	let nativeShellEnabled = resolveNativeShellEnabled(projectCwd);
	let cachedBash = createBashTool(projectCwd, createBashToolOptions(projectCwd, nativeShellEnabled));
	let sandboxEnabled = false;
	let sandboxInitialized = false;
	// True once the user actually asked for sandboxing (config enabled:true or
	// /sandbox on). Used to fail CLOSED: if sandboxing was requested but
	// initialization failed, we must not silently run unsandboxed bash.
	let sandboxRequested = false;
	let sandboxGeneration = {};
	backgroundSandbox.set(pi, () => ({
		requested: sandboxRequested,
		ready: sandboxEnabled && sandboxInitialized,
		generation: sandboxGeneration,
	}));
	function setSandboxRequested(requested: boolean, ctx: ExtensionContext) {
		sandboxRequested = requested;
		pi.events.emit("pi-agent-kit:sandbox", { sessionId: ctx.sessionManager.getSessionId(), requested });
	}
	let sandboxFooterState: "on" | "restricted" | "off" | "error" = "off";

	const SANDBOX_FAILURE_MESSAGE =
		"Sandbox was requested but failed to initialize, so bash is blocked to avoid " +
		"running unsandboxed. Run `/sandbox off` to explicitly disable sandboxing, or " +
		"run `/sandbox on` to retry initialization.";

	function updateSandboxStatus(ctx: ExtensionContext, status: "on" | "restricted" | "off" | "error"): void {
		sandboxFooterState = status;
		if (!ctx.hasUI) return;
		if (status === "off") {
			ctx.ui.setStatus("sandbox", undefined);
			return;
		}
		const colors = createUiColors(ctx.ui.theme);
		const text = status === "on"
			? colors.primary("󰒃")
			: status === "restricted"
				? colors.warning("󰒃 restricted")
				: colors.danger("󰒃 error");
		ctx.ui.setStatus("sandbox", text);
	}

	pi.registerTool({
		...cachedBash,
		label: "bash (sandboxed)",
		async execute(id, params, signal, onUpdate, ctx) {
			if (!sandboxEnabled || !sandboxInitialized) {
				// Fail CLOSED: if the user requested sandboxing but it isn't
				// active (initialization failed), refuse rather than silently
				// running unsandboxed bash. This state is sticky until the user
				// explicitly runs `/sandbox off`.
				if (sandboxRequested) {
					updateSandboxStatus(ctx, "error");
					return {
						content: [{ type: "text", text: SANDBOX_FAILURE_MESSAGE }],
						details: undefined as never,
						isError: true,
					};
				}
				return cachedBash.execute(id, params, signal, onUpdate);
			}

			const sandboxedBash = createBashTool(projectCwd, {
				operations: createSandboxedBashOps(),
			});
			return sandboxedBash.execute(id, params, signal, onUpdate);
		},
	});

	pi.on("user_bash", () => {
		if (!sandboxEnabled || !sandboxInitialized) {
			// Fail CLOSED for interactive `!` bash too: if sandboxing was
			// requested but isn't active, block execution instead of falling
			// back to an unsandboxed run.
			if (sandboxRequested) {
				return {
					result: {
						output: SANDBOX_FAILURE_MESSAGE,
						exitCode: 1,
						cancelled: false,
						truncated: false,
					},
				};
			}
			return;
		}
		return { operations: createSandboxedBashOps() };
	});

	pi.on("session_start", async (_event, ctx) => {
		sandboxGeneration = {};
		projectCwd = ctx.cwd;
		nativeShellEnabled = resolveNativeShellEnabled(ctx.cwd);
		if (nativeShellEnabled && !natives?.Shell) {
			// Only notify when the user explicitly asked for it — with the
			// default-on path, pi-natives already surfaces its own
			// session-start diagnostic when the addon fails to load.
			if (process.env.PI_SHELL_NATIVE !== undefined) {
				ctx.ui.notify(
					"nativeShell requested but @oh-my-pi/pi-natives is unavailable — using the standard local bash backend.",
					"warning",
				);
			}
			nativeShellEnabled = false;
		}
		cachedBash = createBashTool(projectCwd, createBashToolOptions(projectCwd, nativeShellEnabled));
		const noSandbox = pi.getFlag("no-sandbox") as boolean;

		if (noSandbox) {
			setSandboxRequested(false, ctx);
			sandboxEnabled = false;
			sandboxInitialized = false;
			updateSandboxStatus(ctx, "off");
			ctx.ui.notify("Sandbox disabled via --no-sandbox", "warning");
			return;
		}

		const config = loadConfig(ctx.cwd);

		if (!config.enabled) {
			setSandboxRequested(false, ctx);
			sandboxEnabled = false;
			sandboxInitialized = false;
			updateSandboxStatus(ctx, "off");
			return;
		}

		// The user asked for sandboxing via config. From here on, any failure
		// must fail CLOSED rather than silently running unsandboxed bash.
		setSandboxRequested(true, ctx);

		const platform = process.platform;
		if (platform !== "darwin" && platform !== "linux") {
			sandboxEnabled = false;
			sandboxInitialized = false;
			updateSandboxStatus(ctx, "restricted");
			ctx.ui.notify(`Sandbox not supported on ${platform}; bash is blocked. Run /sandbox off to allow unsandboxed bash.`, "warning");
			return;
		}

		try {
			const configExt = config as unknown as {
				ignoreViolations?: Record<string, string[]>;
				enableWeakerNestedSandbox?: boolean;
			};

			await SandboxManager.initialize({
				network: config.network,
				filesystem: config.filesystem,
				ignoreViolations: configExt.ignoreViolations,
				enableWeakerNestedSandbox: configExt.enableWeakerNestedSandbox,
			});

			sandboxEnabled = true;
			sandboxInitialized = true;

			updateSandboxStatus(ctx, "on");
			ctx.ui.notify("Sandbox initialized", "info");
		} catch (err) {
			// sandboxRequested stays true: bash fails CLOSED until /sandbox off.
			sandboxEnabled = false;
			sandboxInitialized = false;
			updateSandboxStatus(ctx, "error");
			ctx.ui.notify(
				`Sandbox initialization failed: ${err instanceof Error ? err.message : err}. Bash is blocked; run /sandbox off to allow unsandboxed bash.`,
				"error",
			);
		}
	});

	pi.on("session_shutdown", async () => {
		sandboxGeneration = {};
		const wasInitialized = sandboxInitialized;
		sandboxInitialized = false;
		shutdownNativeShellSessions();
		if (wasInitialized) {
			try {
				await SandboxManager.reset();
			} catch {
				// Ignore cleanup errors
			}
		}
	});

	pi.registerCommand("sandbox", {
		description: "Toggle sandbox or show status (/sandbox, /sandbox on, /sandbox off)",
		getArgumentCompletions: (prefix: string) => {
			const values = ["on", "enable", "off", "disable"];
			const trimmed = prefix.trimStart().toLowerCase();
			if (!trimmed) return values.map((value) => ({ value, label: value }));
			const filtered = values.filter((value) => value.startsWith(trimmed));
			return filtered.length > 0 ? filtered.map((value) => ({ value, label: value })) : null;
		},
		handler: async (args, ctx) => {
			const arg = args.trim().toLowerCase();

			// /sandbox on
			if (arg === "on" || arg === "enable") {
				if (sandboxEnabled && sandboxInitialized) {
					ctx.ui.notify("Sandbox is already enabled", "info");
					return;
				}

				// The user is explicitly requesting sandboxing. Mark it as
				// requested so that if initialization fails, bash fails CLOSED
				// (blocked) instead of running unsandboxed, and stays that way
				// until /sandbox off.
				sandboxGeneration = {};
				setSandboxRequested(true, ctx);

				const platform = process.platform;
				if (platform !== "darwin" && platform !== "linux") {
					updateSandboxStatus(ctx, "restricted");
					ctx.ui.notify(`Sandbox not supported on ${platform}; bash is blocked. Run /sandbox off to allow unsandboxed bash.`, "error");
					return;
				}

				const config = loadConfig(ctx.cwd);
				try {
					const configExt = config as unknown as {
						ignoreViolations?: Record<string, string[]>;
						enableWeakerNestedSandbox?: boolean;
					};

					await SandboxManager.initialize({
						network: config.network,
						filesystem: config.filesystem,
						ignoreViolations: configExt.ignoreViolations,
						enableWeakerNestedSandbox: configExt.enableWeakerNestedSandbox,
					});

					sandboxEnabled = true;
					sandboxInitialized = true;

					updateSandboxStatus(ctx, "on");
					ctx.ui.notify("Sandbox enabled", "info");
				} catch (err) {
					// sandboxRequested stays true: bash fails CLOSED until /sandbox off.
					sandboxEnabled = false;
					sandboxInitialized = false;
					updateSandboxStatus(ctx, "error");
					ctx.ui.notify(
						`Sandbox initialization failed: ${err instanceof Error ? err.message : err}. Bash is blocked; run /sandbox off to allow unsandboxed bash.`,
						"error",
					);
				}
				return;
			}

			// /sandbox off
			if (arg === "off" || arg === "disable") {
				// Note: check sandboxRequested, not just sandboxEnabled. In the
				// fail-closed state (requested but init failed) sandboxEnabled is
				// already false, yet we still need to clear the request so bash
				// stops being blocked. This is the explicit acknowledgement to
				// allow unsandboxed bash.
				if (!sandboxEnabled && !sandboxRequested) {
					ctx.ui.notify("Sandbox is already disabled", "info");
					return;
				}

				sandboxGeneration = {};
				setSandboxRequested(false, ctx);
				sandboxEnabled = false;
				if (sandboxInitialized) {
					try {
						await SandboxManager.reset();
					} catch {
						// Ignore cleanup errors
					}
					sandboxInitialized = false;
				}
				updateSandboxStatus(ctx, "off");
				ctx.ui.notify("Sandbox disabled; unsandboxed bash is now allowed", "info");
				return;
			}

			// /sandbox (no args) — toggle or show status
			if (!arg) {
				const config = loadConfig(ctx.cwd);
				const status = sandboxEnabled
					? "ENABLED"
					: sandboxRequested
						? "FAILED (bash blocked — run /sandbox off to allow unsandboxed bash)"
						: "DISABLED";
				const lines = [
					`Sandbox: ${status}`,
					"",
					"Network:",
					`  Allowed: ${config.network?.allowedDomains?.join(", ") || "(none)"}`,
					`  Denied: ${config.network?.deniedDomains?.join(", ") || "(none)"}`,
					"",
					"Filesystem:",
					`  Deny Read: ${config.filesystem?.denyRead?.join(", ") || "(none)"}`,
					`  Allow Write: ${config.filesystem?.allowWrite?.join(", ") || "(none)"}`,
					`  Deny Write: ${config.filesystem?.denyWrite?.join(", ") || "(none)"}`,
					"",
					`Use /sandbox on or /sandbox off to toggle.`,
				];
				ctx.ui.notify(lines.join("\n"), "info");
				return;
			}

			ctx.ui.notify("Usage: /sandbox [on|off]", "error");
		},
	});

  });
}
