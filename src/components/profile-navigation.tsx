export function ProfileNavigation({
  sections,
}: {
  sections: { id: string; label: string }[];
}) {
  return (
    <nav
      aria-label="Profile sections"
      className="flex flex-wrap gap-2 border-b border-border pb-3"
    >
      {sections.map(({ id, label }) => (
        <a
          key={id}
          href={`#${id}`}
          className="inline-flex min-h-11 items-center rounded-lg border border-input bg-card px-4 text-sm font-medium hover:bg-accent"
        >
          {label}
        </a>
      ))}
    </nav>
  );
}
