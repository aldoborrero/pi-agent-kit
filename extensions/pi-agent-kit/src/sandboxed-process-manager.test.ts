import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { SandboxedProcessManager } from "./sandboxed-process-manager.ts";

const cwd = resolve(import.meta.dir);
const execTest = process.platform === "win32" ? test.skip : test;

async function waitForExit(manager: SandboxedProcessManager, id: string) {
	for (let i = 0; i < 80; i++) {
		if (manager.get(id)?.status === "exited") return;
		await delay(25);
	}
	throw new Error(`Process ${id} did not exit`);
}

execTest("wrapped jobs preserve stdin and logs, but old jobs cannot accept input under a new sandbox policy", async () => {
	let state = { requested: false, ready: false, generation: {} };
	const manager = new SandboxedProcessManager({
		read: () => state,
		wrap: async (command) => `printf 'wrapped\\n'; ${command}`,
	}, () => undefined);
	const command = `IFS= read -r line; printf 'received: %s\\n' "$line"`;
	try {
		const plain = await manager.start("plain", command, cwd);
		state = { requested: true, ready: true, generation: {} };
		expect(() => manager.writeToStdin(plain.id, "no\n")).toThrow("stdin is blocked");
		expect(manager.get(plain.id)?.status).toBe("running");

		const wrapped = await manager.start("wrapped", command, cwd);
		expect(wrapped.command).toBe(command);
		expect(manager.writeToStdin(wrapped.id, "yes\n", { end: true })).toEqual({ ok: true });
		await waitForExit(manager, wrapped.id);
		expect(manager.getOutput(wrapped.id)?.stdout).toEqual(["wrapped", "received: yes"]);
		await manager.kill(plain.id);
	} finally {
		manager.cleanup();
	}
});

test("refuses launches when the sandbox is unavailable, wrapping fails, or policy changes mid-launch", async () => {
	let state = { requested: true, ready: false, generation: {} };
	let wrap = async (_command: string): Promise<string> => { throw new Error("wrapper failed"); };
	const manager = new SandboxedProcessManager({ read: () => state, wrap: (command) => wrap(command) }, () => undefined);
	try {
		await expect(manager.start("test", "exit 0", cwd)).rejects.toThrow("launch refused");
		state = { ...state, ready: true };
		await expect(manager.start("test", "exit 0", cwd)).rejects.toThrow("wrapper failed");
		wrap = async (command) => {
			state = { requested: false, ready: false, generation: {} };
			return command;
		};
		await expect(manager.start("test", "exit 0", cwd)).rejects.toThrow("Sandbox changed");
		expect(manager.list()).toEqual([]);
	} finally {
		manager.cleanup();
	}
});
