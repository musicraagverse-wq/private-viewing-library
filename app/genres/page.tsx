import TaxonomyPage from "@/components/TaxonomyPage";

export const dynamic = "force-dynamic";

export default function GenresPage() {
  return (
    <TaxonomyPage
      only="genres"
      title="Genres"
      blurb="Browse by genre — counts are watchable titles only."
    />
  );
}
