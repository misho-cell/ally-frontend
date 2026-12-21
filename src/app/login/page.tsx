import SitePageView from "@/components/SitePageView";

/**
 * Misho, 21 Dec: sign-up and sign-in, as the designer drew them. The steps the
 * server decides (a new number, an invitation, a code refused) are answered by
 * the site bridge from the same /auth routes this page always used.
 */
export default async function Login({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { lang } = await searchParams;
  return <SitePageView name={lang === "en" ? "authEn" : "auth"} />;
}
