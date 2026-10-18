import { createFileRoute } from "@tanstack/react-router";
import { QrCodeIcon, Rocket01Icon, Ticket01Icon, UserEdit01Icon } from "@hugeicons/core-free-icons";
import { Header } from "@/components/home/header.tsx";
import { Footer } from "@/components/home/footer.tsx";
import { Hero } from "@/components/home/hero.tsx";
import { type Feature, Features } from "@/components/home/features.tsx";
import { Container } from "@/components/layout";

export const Route = createFileRoute("/home")({ component: Home });

const features = [
  {
    title: "Publish in minutes",
    body: "Create an event, write a rich description, and share a friendly link.",
    icon: Rocket01Icon,
    accent: "[--feature-accent:var(--color-rose-500)]",
  },
  {
    title: "Custom registration",
    body: "Collect exactly the participant details your event needs.",
    icon: UserEdit01Icon,
    accent: "[--feature-accent:var(--color-violet-500)]",
  },
  {
    title: "Tickets by email",
    body: "Every participant gets a ticket with a QR code for the door.",
    icon: Ticket01Icon,
    accent: "[--feature-accent:var(--color-amber-500)]",
  },
  {
    title: "Fast check-in",
    body: "Scan QR codes from any phone and watch attendance update live.",
    icon: QrCodeIcon,
    accent: "[--feature-accent:var(--color-teal-500)]",
  },
] satisfies Feature[];

function Home() {
  return (
    <div className="flex min-h-svh flex-col">
      <Header />
      <Container as="main" size="6xl" className="flex-1 py-0">
        <Hero />
        <Features features={features} />
      </Container>
      <Footer />
    </div>
  );
}
