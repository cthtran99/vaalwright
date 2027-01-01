import type { ServerEvents } from "./server";
import type { UpdateInfo } from "../../ipc/types";

// Local Vaalwright releases are installed explicitly. There is no remote update
// channel, downloader, or installer action attached to this companion.
export class AppUpdater {
  public readonly noAutoUpdatesReason = "not-supported" as const;
  public readonly info: UpdateInfo = { state: "initial" };
  constructor(private server: ServerEvents) {}
  checkAtStartup() {}
}
