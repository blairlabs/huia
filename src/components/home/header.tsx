import { Brand } from "@/components/brand.tsx";
import { Container, Row } from "@/components/layout";
import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils.ts";
import { buttonVariants } from "@/components/ui/button.tsx";

export function Header() {
  return (
    <Container as="header" size="6xl" className="flex items-center justify-between">
      <Brand to="/home" />
      <Row gap={2}>
        <Link to="/login" className={cn(buttonVariants({ variant: "ghost" }))}>
          Log in
        </Link>
        <Link to="/signup" className={cn(buttonVariants())}>
          Get started
        </Link>
      </Row>
    </Container>
  );
}
