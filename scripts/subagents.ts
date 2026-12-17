import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import registerSubagents from "pi-subagents";
import { registerRequiredChildExtensions } from "pi-subagents/required-child-extensions";

// Native foreground children don't inherit the parent's bash override. Require
// the guard at launch, including for detached children and nested delegation.
export function registerShellGuard(pi: ExtensionAPI) {
	let guard: ReturnType<typeof registerRequiredChildExtensions> | undefined;
	const unsubscribe = pi.events.on("pi-agent-kit:sandbox", (payload) => {
		const { sessionId, requested } = payload as { sessionId: string; requested: boolean };
		guard?.dispose();
		guard = requested ? registerRequiredChildExtensions({
			sessionId,
			extensions: [{ id: "pi-kit-shell-guard", path: fileURLToPath(new URL("./child-shell-guard.ts", import.meta.url)) }],
			requireForAllRunners: true,
		}) : undefined;
	});
	pi.on("session_shutdown", () => {
		unsubscribe();
		guard?.dispose();
	});
}

export default function (pi: ExtensionAPI) {
	registerShellGuard(pi);
	registerSubagents(pi);
}
