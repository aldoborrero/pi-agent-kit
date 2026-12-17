/**
 * @aldoborrero/pi-agent-kit — aggregator extension.
 *
 * Pi activates extensions per installed package via its `pi.extensions`
 * manifest; it does not activate npm dependencies automatically. The bundle
 * therefore imports each member package's extension factory and invokes it
 * against the same Pi host.
 *
 * Workflows, the Codex provider and the subagent adapter are the
 * exceptions: the root manifest lists their extension entries in
 * `pi.extensions` and Pi loads them next to this aggregator. The workflow
 * engine's package exports do not expose its entry for import at all.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import registerNatives from "@aldoborrero/pi-natives/src/extension.ts";
import registerBtw from "pi-btw/extensions/btw.ts";
import registerContext from "@aldoborrero/pi-context/src/extension.ts";
import registerDiff from "@aldoborrero/pi-diff/src/extension.ts";
import registerDirenv from "@aldoborrero/pi-direnv/src/extension.ts";
import registerEdit from "@aldoborrero/pi-edit/src/extension.ts";
import registerFooter from "@aldoborrero/pi-footer/src/extension.ts";
import registerLoop from "@aldoborrero/pi-loop/src/extension.ts";
import registerNotify from "@bacnh85/pi-notify/extensions/index.js";
import registerAskUserQuestion from "@juicesharp/rpiv-ask-user-question";
import registerSandbox from "@aldoborrero/pi-sandbox/src/extension.ts";
import registerSuggest from "@aldoborrero/pi-suggest/src/extension.ts";
import registerTuicr from "@aldoborrero/pi-tuicr/src/extension.ts";
import registerUntil from "@aldoborrero/pi-until/src/extension.ts";
import registerVoice from "@earendil-works/pi-voice/index.ts";
import registerWebAccess from "pi-web-access/dist/index.js";
import registerRewind from "pi-rewind-hook/index.ts";
import { once } from "./once.ts";
import registerProcesses from "./processes.ts";

type Factory = (pi: never) => void;

const MEMBERS: Factory[] = [
	registerNatives,
	registerBtw,
	registerContext,
	registerDiff,
	registerDirenv,
	registerEdit,
	registerFooter,
	registerLoop,
	registerNotify,
	registerAskUserQuestion,
	registerSandbox,
	registerSuggest,
	registerTuicr,
	registerUntil,
	registerVoice,
	registerWebAccess,
	registerRewind as Factory,
];

export default async function (pi: ExtensionAPI): Promise<void> {
	let activate = false;
	once(pi, "pi-agent-kit", () => {
		activate = true;
	});
	if (!activate) return;

	for (const register of MEMBERS) {
		(register as (pi: ExtensionAPI) => void)(pi);
	}

	await registerProcesses(pi);
}
