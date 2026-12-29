import { Phone } from "lucide-react";
import { cn } from "@/lib/utils";

export const LogoMark = ({ className }: { className?: string }) => (
  <span
    className={cn(
      "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-purple-600 text-white",
      className,
    )}
  >
    <Phone className="h-5 w-5" aria-hidden />
  </span>
);

const Logo = ({ className }: { className?: string }) => (
  <div className={cn("flex items-center gap-3", className)}>
    <LogoMark />
    <span className="text-lg font-semibold tracking-tight">VoiceConnect</span>
  </div>
);

export default Logo;
