import { BriefPageClient } from "@/components/BriefPageClient";

export default async function BriefPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <BriefPageClient slug={slug} />;
}
