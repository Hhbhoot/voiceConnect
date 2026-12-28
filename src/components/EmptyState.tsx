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
    <Icon className="mb-4 h-8 w-8 text-muted-foreground" aria-hidden />
    <h2 className="font-medium">{title}</h2>
    {description && (
      <p className="mt-1 max-w-sm text-sm [overflow-wrap:anywhere] text-muted-foreground">
        {description}
      </p>
    )}
    {children && <div className="mt-5">{children}</div>}
  </div>
);

export default EmptyState;
