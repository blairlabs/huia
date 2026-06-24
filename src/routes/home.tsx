import { Link, createFileRoute } from "@tanstack/react-router";
import { buttonVariants } from "@/components/ui/button";
import { Brand } from "@/components/brand";
import { Row, Stack } from "@/components/primitives";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/home")({ component: Home });

const features = [
  ["Publish in minutes", "Create an event, write a rich description, and share a friendly link."],
  ["Custom registration", "Collect exactly the attendee details your event needs."],
  ["Tickets by email", "Every attendee gets a ticket with a QR code for the door."],
  ["Fast check-in", "Scan QR codes from any phone and watch attendance update live."],
];

function Home() {
  return (
    <div className="min-h-svh">
      <header className="mx-auto flex max-w-5xl items-center justify-between p-6">
        <Brand to="/home" />
        <Row gap={2}>
          <Link to="/login" className={cn(buttonVariants({ variant: "ghost" }))}>
            Log in
          </Link>
          <Link to="/signup" className={cn(buttonVariants())}>
            Get started
          </Link>
        </Row>
      </header>

      <main className="mx-auto max-w-5xl px-6">
        <Stack gap={6} className="py-20 text-center">
          <h1 className="mx-auto max-w-3xl text-4xl font-semibold tracking-tight sm:text-5xl">
            Run your events from one place.
          </h1>
          <p className="mx-auto max-w-xl text-lg text-muted-foreground">
            Eventful brings publishing, registration, ticketing, and check-in together — so your
            event has a single source of truth.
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

        <div className="grid gap-6 pb-24 sm:grid-cols-2">
          {features.map(([title, body]) => (
            <Stack key={title} gap={1} className="rounded-xl border p-6">
              <h3 className="font-medium">{title}</h3>
              <p className="text-sm text-muted-foreground">{body}</p>
            </Stack>
          ))}
        </div>
      </main>

      <footer className="mx-auto flex max-w-5xl items-center justify-between border-t p-6 text-sm text-muted-foreground">
        <span>© {new Date().getFullYear()} Eventful</span>
        <Row gap={4}>
          <Link to="/legal/tos">Terms</Link>
          <Link to="/legal/privacy">Privacy</Link>
        </Row>
      </footer>
    </div>
  );
}
