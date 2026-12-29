import type { LucideIcon } from "lucide-react";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  children?: React.ReactNode; // Action
}

const EmptyState = ({
  icon: Icon,
  title,
  description,
  children,
}: EmptyStateProps) => (
  <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
    <span className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-highlight">
      <Icon className="h-6 w-6" aria-hidden />
    </span>
    <h2 className="font-semibold">{title}</h2>
    {description && (
      <p className="mt-1 max-w-sm text-sm [overflow-wrap:anywhere] text-muted-foreground">
        {description}
      </p>
    )}
    {children && <div className="mt-5">{children}</div>}
  </div>
);

export default EmptyState;
