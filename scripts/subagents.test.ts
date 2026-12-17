import { expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerRequiredChildExtensions } from "pi-subagents/required-child-extensions";
import registerChildGuard from "./child-shell-guard.ts";
import { registerShellGuard } from "./subagents.ts";

test("child shell guard refuses unsandboxed command tools but allows inspection", () => {
	let call!: (event: { toolName: string }) => { block: boolean } | undefined;
	registerChildGuard({
		on(name, handler) {
			if (name === "tool_call") call = handler as typeof call;
		},
	} as ExtensionAPI);
	for (const toolName of ["bash", "process"]) expect(call({ toolName })?.block).toBe(true);
	expect(call({ toolName: "read" })).toBeUndefined();
});

test("sandbox guard follows the requesting session through toggles and shutdown", () => {
	let update!: (data: { sessionId: string; requested: boolean }) => void;
	let shutdown!: () => void;
	let subscribed = true;
	registerShellGuard({
		events: {
			on(name: string, handler: typeof update) {
				expect(name).toBe("pi-agent-kit:sandbox");
				update = handler;
				return () => { subscribed = false; };
			},
		},
		on(name: string, handler: typeof shutdown) {
			if (name === "session_shutdown") shutdown = handler;
		},
	} as unknown as ExtensionAPI);
	const sessionId = crypto.randomUUID();
	// The upstream API only allows one required-extension registration per session.
	const probe = (id: string) => registerRequiredChildExtensions({
		sessionId: id,
		extensions: [{ id: "test", path: import.meta.path }],
	}).dispose();
	try {
		update({ sessionId, requested: true });
		expect(() => probe(sessionId)).toThrow("already registered");
		probe(crypto.randomUUID());
		update({ sessionId, requested: false });
		probe(sessionId);
		update({ sessionId, requested: true });
	} finally {
		shutdown();
	}
	expect(subscribed).toBe(false);
	probe(sessionId);
});
