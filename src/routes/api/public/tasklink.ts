import { createFileRoute } from "@tanstack/react-router";

/**
 * "Check progress" address for App tasks. Your other apps call it, signed with
 * TASKLINK_SECRET (the same secret in every app), to ask how far a Telegram player got.
 */
export const Route = createFileRoute("/api/public/tasklink")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleTaskLinkRequest } = await import("@/lib/tasklink.server");
        return handleTaskLinkRequest(request);
      },
    },
  },
});
