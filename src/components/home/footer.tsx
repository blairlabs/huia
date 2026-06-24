import { Row } from "@/components/primitives.tsx";
import { Link } from "@tanstack/react-router";

export function Footer() {
  return (
    <footer className="mx-auto flex max-w-5xl items-center justify-between border-t p-6 text-sm text-muted-foreground">
      <span>© {new Date().getFullYear()} Eventful</span>
      <Row gap={4}>
        <Link to="/legal/tos">Terms</Link>
        <Link to="/legal/privacy">Privacy</Link>
      </Row>
    </footer>
  );
}
