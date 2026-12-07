// Info-bulles aux couleurs du thème, pour toute la page : les attributs `title` natifs (gris, lents, sans mise en forme) sont repris au survol
// et au clavier. Le texte passe en `data-tip` pour que le navigateur n'affiche pas aussi la sienne ; un bouton sans texte garde son nom accessible.
import { MousePointerClick } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { splitAction } from "../lib/tip";

interface Tip { text: string; x: number; y: number; large: boolean }   // x, y: the mouse (or, from the keyboard, the right edge of the element)

const DELAY_MS = 150, OFFSET = 14, MARGIN = 8;   // OFFSET: from the mouse pointer, right and below

/** Convention: on a multi-line tip the first line is a short heading (bold), the rest is the explanation (muted); a one-line tip stays plain */
function splitTip(text: string): [string, string] {
  const i = text.indexOf("\n");
  return i < 0 ? ["", text] : [text.slice(0, i), text.slice(i + 1)];
}

/** Light markup inside a tip: **text** in bold, `text` as code (settings, commands, file names), ![](url) as a small icon (service logos), [[ok:text]] in a state colour (ok, warn, bad, info, off). `data-tip-large` on the element: a bigger bubble that widens to its longest line, for a tip people read */
const TONE_TEXT: Record<string, string> = { ok: "text-ok", warn: "text-warn", bad: "text-bad", info: "text-link", off: "text-dim" };
const rich = (text: string) => {
  const seen = new Map<string, number>();   // stable keys from the content (a repeated part gets a counter), not from the position
  const keyOf = (part: string) => { const n = seen.get(part) ?? 0; seen.set(part, n + 1); return `${part}#${n}`; };
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|!\[\]\([^)]+\)|\[\[\w+:[^\]]+\]\])/).map((part) => {
    const key = keyOf(part), tone = /^\[\[(\w+):([^\]]+)\]\]$/.exec(part);
    if (tone) return <b key={key} className={TONE_TEXT[tone[1]] ?? ""}>{tone[2]}</b>;
    if (part.startsWith("![](")) return <img key={key} src={part.slice(4, -1)} alt="" aria-hidden className="mr-1 inline h-4 w-4 object-contain align-text-bottom" />;
    if (part.startsWith("**")) return <b key={key} className="text-txt">{part.slice(2, -2)}</b>;
    if (part.startsWith("`")) return <code key={key} className="rounded bg-bg2 px-1 font-mono text-[11px] font-semibold text-txt">{part.slice(1, -1)}</code>;
    return part;
  });
};

/** Lines with tab characters are table rows: their cells line up in columns from one line to the next (logo, mark, name, explanation) */
function body(text: string): React.ReactNode {
  const out: React.ReactNode[] = [], rows: string[][] = [];
  const flush = () => {
    if (!rows.length) return;
    const cols = Math.max(...rows.map((r) => r.length));
    out.push(<span key={`t${out.length}`} className="mt-1 grid items-baseline gap-x-2.5 gap-y-1" style={{ gridTemplateColumns: `repeat(${cols - 1}, auto) minmax(0, 1fr)` }}>
      {rows.flatMap((r, i) => Array.from({ length: cols }, (_, c) => <span key={`${i}-${c}`} className={i > 0 ? "border-t border-line/40 pt-1" : ""}>{rich(r[c] ?? "")}</span>))}
    </span>);
    rows.length = 0;
  };
  for (const line of text.split("\n")) {
    if (line.includes("\t")) { rows.push(line.split("\t")); continue; }
    flush();
    out.push(<span key={`l${out.length}`} className={line ? "block" : "block h-2"}>{rich(line)}</span>);
  }
  flush();
  return out;
}

/** Where the bubble goes: right of and below the mouse; on the left of it, or above, when the window has no room there */
function placeTip(x: number, y: number, w: number, h: number): { left: number; top: number } {
  let left = x + OFFSET, top = y + OFFSET;
  if (left + w > innerWidth - MARGIN) left = x - OFFSET - w;
  if (top + h > innerHeight - MARGIN) top = y - OFFSET - h;
  return { left: Math.max(MARGIN, left), top: Math.max(MARGIN, top) };
}

export function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const target = useRef<Element | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const mouse = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const hide = () => { clearTimeout(timer.current); target.current = null; setTip(null); };
    const take = (el: Element) => {  // `title` -> `data-tip`
      const t = el.getAttribute("title");
      if (t) {
        el.setAttribute("data-tip", t);
        el.removeAttribute("title");
        if (!el.getAttribute("aria-label") && !el.textContent?.trim()) el.setAttribute("aria-label", t.split("\n")[0]);
      }
    };
    const show = (e: Event) => {
      mouse.current = e instanceof MouseEvent ? { x: e.clientX, y: e.clientY } : null;
      const t = e.target instanceof Element ? e.target.closest("[title], [data-tip]") : null;
      if (!t || t === target.current) return;
      take(t);
      const text = t.getAttribute("data-tip");
      if (!text) return;
      hide();
      target.current = t;
      timer.current = setTimeout(() => {
        const r = t.getBoundingClientRect(), m = mouse.current ?? { x: r.right, y: r.top + r.height / 2 };   // the keyboard: right of the element
        setTip({ text, x: m.x, y: m.y, large: (t as HTMLElement).dataset.tipLarge !== undefined });
      }, DELAY_MS);
    };
    const moved = (e: MouseEvent) => { mouse.current = { x: e.clientX, y: e.clientY }; };   // where the mouse rests when the delay ends
    const out = (e: Event) => { if (target.current && (!(e instanceof MouseEvent) || !target.current.contains(e.relatedTarget as Node | null))) hide(); };
    const opts = { capture: true } as const;
    addEventListener("mouseover", show, opts);
    addEventListener("mousemove", moved, { passive: true, capture: true });
    addEventListener("focusin", show, opts);
    addEventListener("mouseout", out, opts);
    addEventListener("focusout", hide, opts);
    addEventListener("mousedown", hide, opts);
    addEventListener("scroll", hide, opts);
    addEventListener("keydown", hide, opts);
    return () => {
      clearTimeout(timer.current);
      removeEventListener("mouseover", show, opts); removeEventListener("mousemove", moved, opts); removeEventListener("focusin", show, opts); removeEventListener("mouseout", out, opts);
      removeEventListener("focusout", hide, opts); removeEventListener("mousedown", hide, opts); removeEventListener("scroll", hide, opts); removeEventListener("keydown", hide, opts);
    };
  }, []);

  // Once drawn, its size is known: right of the mouse, kept inside the window
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!tip || !box.current) { setPos(null); return; }
    setPos(placeTip(tip.x, tip.y, box.current.offsetWidth, box.current.offsetHeight));
  }, [tip]);

  if (!tip) return null;
  const [text, action] = splitAction(tip.text), [head, rest] = splitTip(text);
  return (
    <div ref={box} role="tooltip" className={`pointer-events-none fixed z-[100] w-max animate-[tip-in_.12s_ease-out] whitespace-pre-line overflow-hidden rounded-lg border-2 border-link/60 bg-card px-2.5 py-1.5 leading-snug text-txt shadow-xl shadow-black/50 ${tip.large ? "min-w-72 max-w-[calc(100vw-1rem)] text-sm" : "max-w-[min(40rem,calc(100vw-1rem))] text-xs"}`}
      style={pos ?? { left: 0, top: 0, visibility: "hidden" }}>{/* hidden the time it is measured */}
      {head && <b className={`block text-txt ${rest ? "-mx-2.5 -mt-1.5 mb-1.5 border-b border-line/60 bg-bg px-2.5 py-1.5" : ""}`}>{head}</b>}{/* heading = the darkest tone of the theme, like the card header strips */}
      {rest && <span className={head ? "block text-muted" : ""}>{body(rest)}</span>}
      {action && <span className={`-mx-2.5 -mb-1.5 flex items-center gap-1.5 border-t border-line bg-link/10 px-2.5 py-1 text-[11.5px] font-semibold text-link ${text ? "mt-1.5" : "-mt-1.5"}`}><MousePointerClick size={13} aria-hidden className="shrink-0" />{action}</span>}{/* what a click on the element does: a strip, so nobody tries to click the bubble */}
    </div>
  );
}
