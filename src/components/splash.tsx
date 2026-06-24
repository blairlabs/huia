import { Brand } from "@/components/brand";
import { Spinner } from "@/components/ui/spinner";

export function Splash() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-6">
      <Brand to="/home" />
      <Spinner className="size-5" />
    </div>
  );
}
