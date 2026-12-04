/** Header for a Settings tab: a short note on the left, the tab's actions on the right. */
export function PageHeader({ title, description, children }: { title: string; description?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-4 pb-2">
      <div className="min-w-0">
        {/* Settings pages: the Settings tab bar above already names the page. */}
        <h2 className="sr-only">{title}</h2>
        {description && <p className="max-w-2xl text-[13px] text-muted-foreground">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}
