import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  // Не индексираме админ зоната, API-то и динамичните резултати от търсене
  // (за да няма „тънки"/дублирани страници в индекса; а всяко търсене влиза и в
  // отчета „какво не намират хората“ — ботове не бива да го пълнят).
  const disallow = ["/admin", "/api", "/tarsene"];
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow },
      // Същите правила, но поименно — за да е ясно, че каним и търсачките, и AI
      // асистентите. Имената са от документацията на всеки доставчик (12.2026).
      {
        userAgent: [
          // Търсачки
          "Googlebot",
          "Bingbot",
          "Applebot",
          "DuckDuckBot",
          "YandexBot",
          // Търсенето в AI асистентите — тези решават дали сайтът се цитира
          "OAI-SearchBot",
          "ChatGPT-User",
          "Claude-SearchBot",
          "Claude-User",
          "PerplexityBot",
          "Perplexity-User",
          "DuckAssistBot",
          "MistralAI-User",
          "YouBot",
          "Amazonbot",
          "Meta-ExternalAgent",
          // Обучение на модели — съдържанието е публично и искаме да ни познават
          "GPTBot",
          "ClaudeBot",
          "Google-Extended",
          "Applebot-Extended",
          "cohere-ai",
          "Bytespider",
          "CCBot",
        ],
        allow: "/",
        disallow,
      },
    ],
    sitemap: `${SITE.url}/sitemap.xml`,
  };
}
