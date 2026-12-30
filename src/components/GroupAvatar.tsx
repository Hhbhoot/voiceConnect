import { Users } from "lucide-react";
import { getColor } from "@/components/UserAvatar";
import { cn } from "@/lib/utils";

const GroupAvatar = ({ name }: { name: string }) => (
  <span
    className={cn(
      "flex h-10 w-10 shrink-0 items-center justify-center rounded-full",
      getColor(name),
    )}
    aria-hidden
  >
    <Users className="h-5 w-5" />
  </span>
);

export default GroupAvatar;
