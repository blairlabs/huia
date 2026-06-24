import { Brand } from "@/components/brand.tsx";
import { Row } from "@/components/primitives.tsx";
import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils.ts";
import { buttonVariants } from "@/components/ui/button.tsx";

export function Header() {
  return (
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
  );
}
