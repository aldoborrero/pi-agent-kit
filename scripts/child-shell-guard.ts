import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

// A child cannot assume its own settings match the parent's live /sandbox state.
export default function (pi: ExtensionAPI) {
	pi.on("tool_call", (event) => {
		if (event.toolName === "bash" || event.toolName === "process") {
			return { block: true, reason: "The parent requested sandboxing. Return shell commands to the parent for sandboxed execution." };
		}
	});
}
