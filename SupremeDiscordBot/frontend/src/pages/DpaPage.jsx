// frontend/src/pages/DpaPage.jsx
// Публичната страница с договора за обработване на лични данни (3.25.1, ТС5). Текстът е копие на
// legal/DPA.md (data/dpaText.js); Terms §8 и §17, EULA §9.1 и Политиката сочат тук.
import Seo from "../components/Seo";
import { DPA_MD } from "../data/dpaText";
import { DPA_HEAD } from "../data/dpaHead";
import { parseLegal, inlineLegal } from "../lib/legalMarkdown";

const BLOCKS = parseLegal(DPA_MD);
const TITLE = BLOCKS.find((b) => b.type === "h1").text;

function Inline({ text }) {
  return inlineLegal(text).map((t, i) => {
    if (t.type === "strong") return <strong key={i} className="text-cs-text">{t.value}</strong>;
    if (t.type === "code") return <code key={i} className="bg-cs-panel px-1 rounded text-xs">{t.value}</code>;
    return t.value;
  });
}

function Block({ block }) {
  if (block.type === "h2") return <h2 className="text-base font-semibold text-cs-text mt-10 mb-3 pb-1 border-b border-white/5">{block.text}</h2>;
  if (block.type === "h3") return <h3 className="text-sm font-semibold text-cs-text mt-6 mb-2">{block.text}</h3>;
  if (block.type === "hr") return <hr className="border-white/10 my-8" />;
  if (block.type === "ul") return <ul className="list-disc pl-5 space-y-1">{block.items.map((item, i) => <li key={i}><Inline text={item} /></li>)}</ul>;
  if (block.type === "table") {
    return (
      <div className="overflow-x-auto">
        <table className="w-full min-w-[52rem] text-xs border-collapse [overflow-wrap:break-word]">
          <thead><tr className="border-b border-white/10">{block.head.map((c, i) => <th key={i} className="text-left py-2 pr-4 font-medium text-cs-text min-w-[9rem]"><Inline text={c} /></th>)}</tr></thead>
          <tbody>{block.rows.map((r, i) => <tr key={i} className="border-b border-white/5 align-top">{r.map((c, j) => <td key={j} className="py-2 pr-4"><Inline text={c} /></td>)}</tr>)}</tbody>
        </table>
      </div>
    );
  }
  return <p><Inline text={block.text} /></p>;
}

export default function DpaPage() {
  return (
    <div className="min-h-screen bg-cs-bg text-cs-text" role="main" id="main-content">
      <Seo {...DPA_HEAD} />
      <div className="max-w-4xl mx-auto px-6 py-16">
        <div className="mb-2">
          <a href="/" className="text-sm text-cs-muted hover:text-cs-text transition-colors">← Back to home</a>
        </div>
        <h1 className="text-3xl font-bold text-cs-text mb-8 mt-4">{TITLE}</h1>
        <div className="text-sm text-cs-muted leading-relaxed space-y-3 [overflow-wrap:anywhere]">
          {BLOCKS.filter((b) => b.type !== "h1").map((b, i) => <Block key={i} block={b} />)}
        </div>
      </div>
    </div>
  );
}
