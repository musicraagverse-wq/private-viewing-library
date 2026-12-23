import TaxonomyPage from "@/components/TaxonomyPage";

export const dynamic = "force-dynamic";

export default function PlatformsPage() {
  return (
    <TaxonomyPage
      only="platforms"
      title="Platforms"
      blurb="The app each drama originally comes from — counts are watchable titles only."
    />
  );
}
