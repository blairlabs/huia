import { Container, Row } from "@/components/layout";
import { Link } from "@tanstack/react-router";

export function Footer() {
  return (
    <footer className="w-full border-t">
      <Container
        size="6xl"
        className="flex items-center justify-between text-sm text-muted-foreground"
      >
        <span>© 2026 Lectern</span>
        <Row gap={4}>
          <Link className="transition-colors hover:text-foreground" to="/legal/tos">
            Terms
          </Link>
          <Link className="transition-colors hover:text-foreground" to="/legal/privacy">
            Privacy
          </Link>
        </Row>
      </Container>
    </footer>
  );
}
