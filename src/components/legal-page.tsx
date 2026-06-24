import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Brand } from "@/components/brand";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-2xl px-6 py-12">
      <Brand to="/home" className="mb-10" />
      <Stack gap={4}>
        <Text variant="title">{title}</Text>
        <div className="prose prose-sm prose-zinc max-w-none text-muted-foreground">{children}</div>
        <Link to="/home" className="text-sm underline underline-offset-4">
          Back to home
        </Link>
      </Stack>
    </div>
  );
}
