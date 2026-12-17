import { spawn } from "node:child_process";
import type { BackgroundSandboxState } from "@aldoborrero/pi-sandbox/src/extension.ts";
import { ProcessManager, type ProcessInfo } from "@aliou/pi-processes/src/manager/index.ts";
import { START_EXIT_GRACE_MS } from "@aliou/pi-processes/src/manager/limits.ts";

interface ProcessSandbox {
	read(): BackgroundSandboxState;
	wrap(command: string): Promise<string>;
	cleanup?(): void;
}

/** Own the spawn boundary for both the model tool and the extension event bus. */
export class SandboxedProcessManager extends ProcessManager {
	private readonly generations = new Map<string, object>();
	private closed = false;

	constructor(private readonly sandbox: ProcessSandbox, shellPath: () => string | undefined) {
		super({ getConfiguredShellPath: shellPath });
		this.onEvent((event) => {
			if (event.type === "process_ended") this.generations.delete(event.info.id);
		});
	}

	override async start(
		name: string,
		command: string,
		cwd: string,
		env?: NodeJS.ProcessEnv,
		onSpawn?: (process: ProcessInfo) => void,
	): Promise<ProcessInfo> {
		if (this.closed) throw new Error("Background process manager is shutting down.");
		const state = this.sandbox.read();
		if (!state.requested) return super.start(name, command, cwd, env, onSpawn);
		if (!state.ready) throw new Error("Sandbox was requested but is unavailable; background launch refused.");

		const wrapped = await this.sandbox.wrap(command);
		const current = this.sandbox.read();
		if (this.closed || !current.ready || current.generation !== state.generation) {
			this.sandbox.cleanup?.();
			throw new Error("Sandbox changed while preparing the background command; try again.");
		}

		// Run the sandbox wrapper without login or environment-provided startup scripts.
		const launchEnv = { ...(env ?? process.env) };
		delete launchEnv.BASH_ENV;
		delete launchEnv.ENV;
		const child = (() => {
			try {
				return spawn("bash", ["-c", wrapped], {
					cwd,
					env: launchEnv,
					stdio: ["pipe", "pipe", "pipe"],
					detached: true,
				});
			} catch (error) {
				this.sandbox.cleanup?.();
				throw error;
			}
		})();
		child.once("close", () => this.sandbox.cleanup?.());
		let info: ProcessInfo;
		try {
			info = super.adopt(name, command, cwd, child);
		} catch (error) {
			child.on("error", () => {});
			if (child.pid) {
				try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
			}
			throw error;
		}
		this.generations.set(info.id, state.generation);
		onSpawn?.(info);

		// Match upstream start(): allow immediate failures to settle before reporting.
		await new Promise<void>((resolve) => {
			const unsubscribe = this.onEvent((event) => {
				if (event.type === "process_ended" && event.info.id === info.id) finish();
			});
			const timer = setTimeout(finish, START_EXIT_GRACE_MS);
			timer.unref?.();
			function finish() {
				clearTimeout(timer);
				unsubscribe();
				resolve();
			}
		});
		return this.get(info.id) ?? info;
	}

	override adopt(...args: Parameters<ProcessManager["adopt"]>): ProcessInfo {
		if (this.closed) throw new Error("Background process manager is shutting down.");
		if (this.sandbox.read().requested) {
			throw new Error("Cannot adopt an externally launched process while sandboxing is requested.");
		}
		return super.adopt(...args);
	}

	override writeToStdin(...args: Parameters<ProcessManager["writeToStdin"]>): ReturnType<ProcessManager["writeToStdin"]> {
		const state = this.sandbox.read();
		if (this.closed || (state.requested && (!state.ready || this.generations.get(args[0]) !== state.generation))) {
			throw new Error("This process was not launched under the active sandbox; stdin is blocked.");
		}
		return super.writeToStdin(...args);
	}

	override cleanup(): void {
		this.closed = true;
		this.generations.clear();
		super.cleanup();
	}
}
