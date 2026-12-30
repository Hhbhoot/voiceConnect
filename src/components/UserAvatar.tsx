import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { getInitials } from "@/lib/format";
import { cn } from "@/lib/utils";

export const SIZES = {
  sm: "h-8 w-8 text-xs",
  md: "h-10 w-10 text-sm",
  lg: "h-14 w-14 text-lg",
  xl: "h-20 w-20 text-2xl",
  "2xl": "h-32 w-32 text-4xl short:h-20 short:w-20 short:text-2xl",
};

const COLORS = [
  "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-100",
  "bg-teal-100 text-teal-800 dark:bg-teal-900 dark:text-teal-100",
  "bg-violet-100 text-violet-800 dark:bg-violet-900 dark:text-violet-100",
  "bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100",
  "bg-rose-100 text-rose-800 dark:bg-rose-900 dark:text-rose-100",
  "bg-sky-100 text-sky-800 dark:bg-sky-900 dark:text-sky-100",
  "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-100",
  "bg-orange-100 text-orange-900 dark:bg-orange-900 dark:text-orange-100",
];

// The same name always gets the same colour
export const getColor = (name: string) => {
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
          className={cn("font-semibold", getColor(name))}
          aria-hidden
        >
          {getInitials(name)}
        </AvatarFallback>
      </Avatar>
      {online && (
        <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-card" />
      )}
    </div>
  );
};

export default UserAvatar;
