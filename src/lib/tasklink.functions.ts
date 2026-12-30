// Cross-app tasks ("App tasks"): server functions the pages call. Same file in every app.
import { createServerFn } from "@tanstack/react-start";
import type { TaskLinkConfig } from "./tasklink";

type Auth = { initData: string; space: string };

export const getAppTasks = createServerFn({ method: "POST" })
  .inputValidator((d: Auth) => d)
  .handler(async ({ data }) => {
    const { listAppTasks } = await import("./tasklink.server");
    return listAppTasks(String(data.space), String(data.initData ?? ""));
  });

export const startAppTaskFn = createServerFn({ method: "POST" })
  .inputValidator((d: Auth & { id: string }) => d)
  .handler(async ({ data }) => {
    const { startAppTask } = await import("./tasklink.server");
    return startAppTask(String(data.space), String(data.initData ?? ""), String(data.id));
  });

export const claimAppTaskFn = createServerFn({ method: "POST" })
  .inputValidator((d: Auth & { id: string }) => d)
  .handler(async ({ data }) => {
    const { claimAppTask } = await import("./tasklink.server");
    return claimAppTask(String(data.space), String(data.initData ?? ""), String(data.id));
  });

export const adminGetTaskLink = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; passcode?: string }) => d)
  .handler(async ({ data }) => {
    const { adminTaskLink } = await import("./tasklink.server");
    return adminTaskLink(String(data.initData ?? ""), String(data.passcode ?? ""));
  });

export const adminSaveTaskLinkFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; passcode?: string; config: TaskLinkConfig }) => d)
  .handler(async ({ data }) => {
    const { adminSaveTaskLink } = await import("./tasklink.server");
    return adminSaveTaskLink(String(data.initData ?? ""), data.config, String(data.passcode ?? ""));
  });

export const adminAppGoalsFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; passcode?: string; name: string; url: string }) => d)
  .handler(async ({ data }) => {
    const { adminAppGoals } = await import("./tasklink.server");
    return adminAppGoals(String(data.initData ?? ""), { name: String(data.name ?? ""), url: String(data.url ?? "") }, String(data.passcode ?? ""));
  });
