import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { getInitials } from "@/lib/format";
import { cn } from "@/lib/utils";

const SIZES = {
  sm: "h-8 w-8 text-xs",
  md: "h-10 w-10 text-sm",
  lg: "h-14 w-14 text-lg",
  xl: "h-28 w-28 text-4xl",
};

// All readable with white text
const COLORS = [
  "bg-blue-700",
  "bg-teal-700",
  "bg-violet-700",
  "bg-amber-800",
  "bg-rose-700",
  "bg-cyan-800",
  "bg-emerald-800",
  "bg-slate-600",
];

// The same person always gets the same colour
const getColor = (name: string) => {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return COLORS[hash % COLORS.length];
};

// New accounts get a random cartoon from this service: show initials instead
const isPlaceholder = (url?: string) =>
  !url || url.startsWith("https://api.dicebear.com/");

interface UserAvatarProps {
  user?: { username?: string; avatar?: string } | null;
  size?: keyof typeof SIZES;
  online?: boolean;
  className?: string;
}

const UserAvatar = ({
  user,
  size = "md",
  online,
  className,
}: UserAvatarProps) => {
  const name = user?.username ?? "";

  return (
    <div className={cn("relative shrink-0", className)}>
      {/* A new key when the photo changes: Radix keeps the old load state */}
      <Avatar key={user?.avatar || "none"} className={SIZES[size]}>
        {!isPlaceholder(user?.avatar) && (
          <AvatarImage src={user?.avatar} alt="" className="object-cover" />
        )}
        <AvatarFallback
          className={cn("font-medium text-white", getColor(name))}
          aria-hidden
        >
          {getInitials(name)}
        </AvatarFallback>
      </Avatar>
      {online && (
        <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-success ring-2 ring-card" />
      )}
    </div>
  );
};

export default UserAvatar;
