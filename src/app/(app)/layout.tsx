import "../globals.css";
import InstallPrompt from "@/components/InstallPrompt";
import BuildTag from "@/components/BuildTag";
import SwUpdater from "@/components/SwUpdater";
import LocaleHtml from "@/components/LocaleHtml";
import PastDueBanner from "@/components/PastDueBanner";
import CheckoutReturn from "@/components/CheckoutReturn";
import PushHeartbeat from "@/components/PushHeartbeat";
import PushRouter from "@/components/PushRouter";
import ThemeColor from "@/components/ThemeColor";

/**
 * Misho, 21 Dec: the admin console and the legal pages keep the app's styles
 * and its chrome. The site's own pages (/ and /login) live outside this group
 * so that the app's global classes (.card, .step, .btn-primary…) never reach
 * the designer's markup, which uses the same names for other things.
 */
export default function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      <LocaleHtml />
      <ThemeColor />
      <PastDueBanner />
      <CheckoutReturn />
      <PushHeartbeat />
      <PushRouter />
      {children}
      <InstallPrompt />
      <BuildTag />
      <SwUpdater />
    </>
  );
}
