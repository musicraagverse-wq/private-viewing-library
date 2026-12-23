import TaxonomyPage from "@/components/TaxonomyPage";

export const dynamic = "force-dynamic";

export default function TropesPage() {
  return (
    <TaxonomyPage
      only="tropes"
      title="Tropes"
      blurb="The classic drama formulas — counts are watchable titles only."
    />
  );
}
