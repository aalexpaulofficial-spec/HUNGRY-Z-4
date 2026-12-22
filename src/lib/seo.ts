import { HUNGRY_SOCIAL_LINKS } from "@/lib/social-links";

/** Brand facts used in page titles, link previews and structured data. HUNGRY Z is a FLAMESONE product. */
export const SITE_URL = "https://www.hungryz.in";
export const FLAMESONE_URL = "https://www.flamesone.com/";
export const PRODUCT_LINE = "HUNGRY Z — A FLAMESONE Product";
const SHARE_IMAGE = `${SITE_URL}/hungryz-flamesone-share.png`;

/** Title, description, link preview and canonical address for one public page. */
export function pageSeo(path: string, title: string, description: string) {
  const url = `${SITE_URL}${path}`;
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { property: "og:url", content: url },
      { property: "og:image", content: SHARE_IMAGE },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: PRODUCT_LINE },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
      { name: "twitter:image", content: SHARE_IMAGE },
    ],
    canonical: { rel: "canonical", href: url },
  };
}

/** Tells search engines that HUNGRY Z is a product owned and published by FLAMESONE. */
export function brandStructuredData(description: string) {
  const company = `${FLAMESONE_URL}#organization`;
  const brand = `${SITE_URL}/#brand`;
  return JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", "@id": company, name: "FLAMESONE", url: FLAMESONE_URL, email: "official@flamesone.com", sameAs: [HUNGRY_SOCIAL_LINKS.youtube], brand: { "@id": brand } },
      { "@type": "Brand", "@id": brand, name: "HUNGRY Z", alternateName: ["HUNGRYZ", "HUNGRY Z by FLAMESONE"], url: `${SITE_URL}/`, logo: `${SITE_URL}/hungryz-splash-logo.webp`, slogan: "Smart campus food ordering" },
      { "@type": "WebSite", "@id": `${SITE_URL}/#website`, name: "HUNGRY Z", alternateName: "HUNGRYZ", url: `${SITE_URL}/`, description, inLanguage: "en", publisher: { "@id": company }, about: { "@id": brand } },
      { "@type": "WebApplication", "@id": `${SITE_URL}/#app`, name: "HUNGRY Z", url: `${SITE_URL}/`, description, applicationCategory: "LifestyleApplication", operatingSystem: "Any", image: SHARE_IMAGE, brand: { "@id": brand }, creator: { "@id": company }, publisher: { "@id": company } },
    ],
  }).replace(/</g, "\\u003c");
}
