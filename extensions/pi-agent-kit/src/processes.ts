import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { cleanupSandboxCommand, getBackgroundSandboxState, wrapSandboxCommand } from "@aldoborrero/pi-sandbox/src/extension.ts";
import { bindProjectConfig } from "@aliou/pi-utils-settings";
import registerLogs from "@aliou/pi-processes/extensions/processes-logs/index.ts";
import registerDock from "@aliou/pi-processes/extensions/processes-dock/index.ts";
import { registerClearCommand } from "@aliou/pi-processes/extensions/processes/commands/clear.ts";
import { registerKillCommand } from "@aliou/pi-processes/extensions/processes/commands/kill.ts";
import { registerOverviewCommand } from "@aliou/pi-processes/extensions/processes/commands/overview.ts";
import { configLoader, drainImportMessages, loadProcessConfig } from "@aliou/pi-processes/extensions/processes/config/index.ts";
import { registerCommandHandlers } from "@aliou/pi-processes/extensions/processes/handlers/commands.ts";
import { registerNotificationDelivery } from "@aliou/pi-processes/extensions/processes/handlers/notifications.ts";
import { registerRequestHandlers } from "@aliou/pi-processes/extensions/processes/handlers/requests.ts";
import { registerLogSubscriptions } from "@aliou/pi-processes/extensions/processes/handlers/subscriptions.ts";
import { registerBackgroundBlocker } from "@aliou/pi-processes/extensions/processes/hooks/background-blocker.ts";
import { registerCleanupHook } from "@aliou/pi-processes/extensions/processes/hooks/cleanup.ts";
import { registerEventBridge } from "@aliou/pi-processes/extensions/processes/hooks/event-bridge.ts";
import { registerStoppedNoticeHook } from "@aliou/pi-processes/extensions/processes/hooks/stopped-notice.ts";
import { registerProcessMessageRenderers } from "@aliou/pi-processes/extensions/processes/message-renderer.ts";
import { createNotificationRegistry, createNotificationService } from "@aliou/pi-processes/extensions/processes/notifications/service.ts";
import { registerProcessSettings } from "@aliou/pi-processes/extensions/processes/settings/index.ts";
import { registerProcessTool } from "@aliou/pi-processes/extensions/processes/tools/index.ts";
import { SandboxedProcessManager } from "./sandboxed-process-manager.ts";

// Composition of @aliou/pi-processes 0.14.0 (MIT). Its upstream core entry
// constructs its own manager with no injection point. Keep this in sync with
// that entry when upgrading, or use the upstream entry once it accepts a manager.
export default async function registerProcesses(pi: ExtensionAPI): Promise<void> {
	if (process.platform === "win32") {
		pi.on("session_start", (_event, ctx) => {
			if (ctx.hasUI) ctx.ui.notify("pi-processes is not available on Windows.", "warning");
		});
		return;
	}

	await loadProcessConfig();
	bindProjectConfig(pi, configLoader);
	const config = () => configLoader.getConfig();
	const manager = new SandboxedProcessManager({
		read: () => getBackgroundSandboxState(pi),
		wrap: wrapSandboxCommand,
		cleanup: cleanupSandboxCommand,
	}, () => config().execution.shellPath);
	const notifications = createNotificationRegistry();
	const service = createNotificationService({
		events: pi.events,
		manager,
		registry: notifications,
		getProcess: (id) => manager.get(id),
	});

	const overlays = new Set<{ dispose(): void }>();
	registerCleanupHook(pi, {
		manager,
		notifications,
		notificationService: service,
		disposers: [
			registerEventBridge(pi.events, manager),
			registerRequestHandlers(pi.events, manager, config, (id) => service.getWakeConditions(id)),
			registerCommandHandlers(pi.events, manager, notifications),
			registerLogSubscriptions(pi.events, manager),
			registerNotificationDelivery(pi.events, pi),
		],
		disposeOverlays() {
			for (const overlay of [...overlays]) overlay.dispose();
			overlays.clear();
		},
	});

	registerBackgroundBlocker(pi, () => config().interception.blockBackgroundCommands);
	registerStoppedNoticeHook(pi);
	registerProcessMessageRenderers(pi);
	registerProcessTool(pi, manager, notifications, config().toolExposure);
	registerProcessSettings(pi);
	registerOverviewCommand(pi, {
		events: pi.events,
		registerOverlay(overlay) {
			overlays.add(overlay);
			return () => overlays.delete(overlay);
		},
	});
	registerKillCommand(pi);
	registerClearCommand(pi);
	registerLogs(pi);
	registerDock(pi);

	pi.on("session_start", (_event, ctx) => {
		const messages = [...drainImportMessages(), ...configLoader.drainMessages()];
		if (ctx.hasUI && messages.length) ctx.ui.notify(`[processes]\n${messages.join("\n")}`, "info");
	});
}
