import { Brand } from "@/components/brand";
import { Spinner } from "@/components/ui/spinner";

export function Splash() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-6 transition-opacity delay-300 duration-200 ease-out starting:opacity-0">
      <Brand to="/" />
      <Spinner className="size-5" />
    </div>
  );
}
