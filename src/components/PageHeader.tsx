import { cn } from "@/lib/utils";

interface PageHeaderProps {
  title: string;
  description?: string;
  children?: React.ReactNode; // Actions on the right
  className?: string;
}

const PageHeader = ({
  title,
  description,
  children,
  className,
}: PageHeaderProps) => (
  <header
    className={cn(
      "flex h-16 shrink-0 items-center justify-between gap-4 border-b bg-card px-4 tight:h-auto tight:min-h-16 tight:flex-wrap tight:gap-y-0 tight:py-2 sm:px-6",
      className,
    )}
  >
    <div className="flex min-w-0 items-baseline gap-3">
      <h1 className="truncate text-xl font-semibold tracking-tight">{title}</h1>
      {description && (
        <p className="truncate text-sm text-muted-foreground">{description}</p>
      )}
    </div>
    {children}
  </header>
);

export default PageHeader;
