import { Users } from "lucide-react";
import { SIZES, getColor } from "@/components/UserAvatar";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

interface GroupAvatarProps {
  group: { name: string; avatar?: string };
  size?: keyof typeof SIZES;
}

const GroupAvatar = ({ group, size = "md" }: GroupAvatarProps) => (
  // A new key when the photo changes: Radix keeps the old load state
  <Avatar key={group.avatar ?? "none"} className={SIZES[size]}>
    {group.avatar && (
      <AvatarImage src={group.avatar} alt="" className="object-cover" />
    )}
    <AvatarFallback className={getColor(group.name)} aria-hidden>
      <Users className={cn(size === "md" ? "h-5 w-5" : "h-2/5 w-2/5")} />
    </AvatarFallback>
  </Avatar>
);

export default GroupAvatar;
