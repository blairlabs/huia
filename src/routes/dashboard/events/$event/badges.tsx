import { createFileRoute } from "@tanstack/react-router";
import { BadgesPage } from "@/features/badges/badges-page";

export const Route = createFileRoute("/dashboard/events/$event/badges")({
  component: BadgesPage,
});
