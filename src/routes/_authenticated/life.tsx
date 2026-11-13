import { createFileRoute, redirect } from "@tanstack/react-router";

// Big goals now live on the Goals page, beside the weekly ones
export const Route = createFileRoute("/_authenticated/life")({
  beforeLoad: () => {
    throw redirect({ to: "/balance", hash: "big-goals", replace: true });
  },
});
