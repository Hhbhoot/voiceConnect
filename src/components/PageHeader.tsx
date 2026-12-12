interface PageHeaderProps {
  title: string;
  description?: string;
  children?: React.ReactNode; // Actions on the right
}

const PageHeader = ({ title, description, children }: PageHeaderProps) => (
  <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b bg-card px-4 sm:px-6">
    <div className="flex min-w-0 items-baseline gap-3">
      <h1 className="text-lg font-semibold">{title}</h1>
      {description && (
        <p className="truncate text-sm text-muted-foreground">{description}</p>
      )}
    </div>
    {children}
  </header>
);

export default PageHeader;
