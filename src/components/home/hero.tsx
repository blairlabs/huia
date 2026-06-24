import { Row, Stack } from "@/components/primitives.tsx";
import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils.ts";
import { buttonVariants } from "@/components/ui/button.tsx";

export function Hero() {
  return (
    <Stack gap={6} className="py-20 text-center">
      <h1 className="mx-auto max-w-3xl text-4xl font-semibold tracking-tight sm:text-5xl">
        Run your events from one place.
      </h1>
      <p className="mx-auto max-w-xl text-lg text-muted-foreground">
        Eventful brings publishing, registration, ticketing, and check-in together — so your event
        has a single source of truth.
      </p>
      <Row gap={3} className="justify-center">
        <Link to="/signup" className={cn(buttonVariants({ size: "lg" }))}>
          Create your organisation
        </Link>
        <Link to="/login" className={cn(buttonVariants({ variant: "outline", size: "lg" }))}>
          Log in
        </Link>
      </Row>
    </Stack>
  );
}
