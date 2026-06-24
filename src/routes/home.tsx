import { createFileRoute } from "@tanstack/react-router";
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
  },
  { title: "Custom registration", body: "Collect exactly the attendee details your event needs." },
  { title: "Tickets by email", body: "Every attendee gets a ticket with a QR code for the door." },
  {
    title: "Fast check-in",
    body: "Scan QR codes from any phone and watch attendance update live.",
  },
] satisfies Feature[];

function Home() {
  return (
    <div className="min-h-svh">
      <Header />
      <Container as="main" className="py-0">
        <Hero />
        <Features features={features} />
        <Footer />
      </Container>
    </div>
  );
}
