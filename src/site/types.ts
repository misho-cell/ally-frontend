/** One page of the designer's site, as gen.py splits it out of the design file. */
export interface SitePage {
  readonly lang: string;
  readonly title: string;
  /** Font links and every style block, put into <head> while the page is shown. */
  readonly head: string;
  readonly body: string;
  /** The design's own scripts, run in order once the markup is in place. */
  readonly scripts: readonly string[];
}

export type SitePageName = "home" | "homeEn" | "auth" | "authEn";
