import SitePageView from "@/components/SitePageView";

/** Misho, 21 Dec: netai.guru is the designer's one-page site. Georgian unless ?lang=en. */
export default async function Home({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { lang } = await searchParams;
  return <SitePageView name={lang === "en" ? "homeEn" : "home"} />;
}
