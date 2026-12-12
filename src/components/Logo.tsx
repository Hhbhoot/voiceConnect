import { Phone } from "lucide-react";
import { cn } from "@/lib/utils";

const Logo = ({ className }: { className?: string }) => (
  <div className={cn("flex items-center gap-2.5", className)}>
    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
      <Phone className="h-4 w-4" aria-hidden />
    </span>
    <span className="font-semibold tracking-tight">VoiceConnect</span>
  </div>
);

export default Logo;
