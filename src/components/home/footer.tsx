import { Container, Row } from "@/components/layout";
import { Link } from "@tanstack/react-router";

export function Footer() {
  return (
    <Container
      as="footer"
      className="flex items-center justify-between border-t text-sm text-muted-foreground"
    >
      <span>© {new Date().getFullYear()} Eventful</span>
      <Row gap={4}>
        <Link to="/legal/tos">Terms</Link>
        <Link to="/legal/privacy">Privacy</Link>
      </Row>
    </Container>
  );
}
