import { SectionBar, type SectionLink } from "@/components/layout/section-bar";

export function ProfileNavigation({ sections }: { sections: SectionLink[] }) {
  return <SectionBar sections={sections} label="Profile sections" />;
}
