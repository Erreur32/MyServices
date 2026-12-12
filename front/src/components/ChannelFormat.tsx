// How a channel's alerts look (Alerts › Channels › a Discord or Telegram channel): the style, the elements shown, the colours and options,
// with a preview that follows every click. The server builds the real messages the same way (msv/alerts/render.py).
import { input } from "../lib/forms";
import { tx } from "../lib/i18n";
import type { ChannelFormat, ChannelType, FormatShow, FormatStyle, FormatTone } from "../types";
import { ChipButton } from "./ui";

export const FORMAT_DEFAULT: ChannelFormat = {
  style: "detailed",
  show: { machine: true, target: true, detail: true, time: true, link: true, duration: true },
  colors: { bad: "#e5484d", warn: "#f5a524", ok: "#30a46c", info: "#6e7681" },
  silent_returns: true,
  mention: "",
};

const STYLES: [FormatStyle, () => string][] = [["detailed", () => tx("Détaillé")], ["compact", () => tx("Compact")], ["plain", () => tx("Texte brut")]];
/** The name of a style, as the channel's editor says it */
export const styleName = (s: FormatStyle | undefined): string => (STYLES.find(([k]) => k === (s ?? FORMAT_DEFAULT.style)) ?? STYLES[0])[1]();
const SHOWN: [FormatShow, () => string][] = [
  ["machine", () => tx("Machine")], ["target", () => tx("Cible (adresse IP)")], ["detail", () => tx("Détail")], ["time", () => tx("Heure")],
  ["link", () => tx("Lien vers MyServices")], ["duration", () => tx("Durée de la coupure (retours)")],
];
const TONES: [FormatTone, () => string][] = [["bad", () => tx("Panne")], ["warn", () => tx("À surveiller")], ["ok", () => tx("Retour")], ["info", () => tx("Info")]];
const LABEL_BAND = "text-xs font-bold uppercase tracking-wider text-dim";
const CHECK = "h-4 w-4 accent-[rgb(var(--link))]";

/** The example events of the preview, the same as the message sent by « Try » */
interface Sample { tone: FormatTone; kind: string; who: string; target?: string; detail: string; time?: string; duration?: string }
const SAMPLES: Sample[] = [
  { tone: "bad", kind: "Machine hors ligne", who: "nas", target: "192.0.2.10", detail: "ne répond plus au ping", time: "12/12 10:21" },
  { tone: "ok", kind: "Machine en ligne", who: "nas", target: "192.0.2.10", detail: "répond de nouveau au ping", time: "12/12 10:25", duration: "coupure de 4 min" },
  { tone: "warn", kind: "Santé à surveiller", who: "web1", detail: "disque / à 86 %", time: "12/12 10:30" },
];
const TITLE = "MyServices · Pannes de services · 3 événements";

export function FormatEditor({ type, value, onChange }: Readonly<{ type: ChannelType; value: ChannelFormat; onChange: (f: ChannelFormat) => void }>) {
  const set = (patch: Partial<ChannelFormat>) => onChange({ ...value, ...patch });
  return (
    <div className="flex flex-col gap-4">
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className={`${LABEL_BAND} mb-2`}>{tx("Style")}</legend>
        <div className="flex flex-wrap gap-2">
          {STYLES.map(([k, l]) => <ChipButton key={k} on={value.style === k} label={l()} onClick={() => set({ style: k })} />)}
        </div>
      </fieldset>
      {value.style !== "plain" && <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
        <legend className={`${LABEL_BAND} mb-2`}>{tx("Éléments affichés")}</legend>
        {SHOWN.map(([k, l]) => (
          <label key={k} className="flex items-center gap-2 whitespace-nowrap text-sm">
            <input type="checkbox" className={CHECK} checked={value.show[k]} onChange={() => set({ show: { ...value.show, [k]: !value.show[k] } })} />{l()}
          </label>
        ))}
      </fieldset>}
      {type === "discord" && value.style === "detailed" && <fieldset className="m-0 border-0 p-0">
        <legend className={`${LABEL_BAND} mb-2`}>{tx("Couleurs (Discord)")}</legend>
        <div className="grid grid-cols-2 gap-2">
          {TONES.map(([k, l]) => (
            <label key={k} className="flex items-center gap-2 whitespace-nowrap text-sm">
              <input type="color" className="h-7 w-9 cursor-pointer rounded border border-line bg-transparent p-0" value={value.colors[k]}
                onChange={(e) => set({ colors: { ...value.colors, [k]: e.target.value } })} aria-label={l()} />{l()}
            </label>
          ))}
        </div>
      </fieldset>}
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className={`${LABEL_BAND} mb-2`}>{tx("Options")}</legend>
        {type === "telegram" && <label className="flex items-center gap-2 whitespace-nowrap text-sm">
          <input type="checkbox" className={CHECK} checked={value.silent_returns} onChange={() => set({ silent_returns: !value.silent_returns })} />{tx("Retours à la normale sans sonnerie")}
        </label>}
        {type === "discord" && <label className="flex flex-col gap-1 text-sm">
          <span className="whitespace-nowrap">{tx("Mentionner sur une panne critique")}</span>
          <input className={input} maxLength={80} value={value.mention} placeholder="@here" onChange={(e) => set({ mention: e.target.value })} />
          <span className="text-xs text-dim">{tx("@here, @everyone, ou un rôle : <@&identifiant du rôle>. Vide : personne.")}</span>
        </label>}
      </fieldset>
      <button type="button" className="self-start text-xs text-link hover:underline" onClick={() => onChange(FORMAT_DEFAULT)}>{tx("Revenir au défaut")}</button>
    </div>
  );
}

/** One example event on one line (compact), as the server writes it */
function SampleLine({ s, f, color }: Readonly<{ s: Sample; f: ChannelFormat; color: string }>) {
  return (
    <div>
      <span style={{ color }}>●</span> {s.kind} : <b>{s.who}</b>
      {f.show.target && s.target && <> <code className="rounded bg-black/30 px-1">{s.target}</code></>}
      {f.show.detail && <> · {s.detail}</>}
      {f.show.duration && s.duration && <> · {s.duration}</>}
      {f.show.time && s.time && <span className="opacity-60"> · {s.time}</span>}
    </div>
  );
}

const PLAIN = [TITLE, ...SAMPLES.map((s) => `${s.kind} : ${s.who} · ${s.detail}`)].join("\n");

function PlainText() {
  return <div className="whitespace-pre-line">{PLAIN}</div>;
}

function DiscordCard({ s, f }: Readonly<{ s: Sample; f: ChannelFormat }>) {
  const fields = [f.show.machine && [tx("Machine"), s.who], f.show.target && s.target && [tx("Cible"), s.target],
    (f.show.detail || (f.show.duration && s.duration)) && [tx("Détail"), [f.show.detail && s.detail, f.show.duration && s.duration].filter(Boolean).join(" · ")]]
    .filter(Boolean) as [string, string][];
  return (
    <div className="flex max-w-[30rem] flex-col gap-2 rounded-md bg-[#2b2d31] px-3.5 py-3" style={{ borderLeft: `4px solid ${f.colors[s.tone]}` }}>
      <b className={f.show.link ? "text-[#00a8fc]" : "text-white"}>{s.kind} · {s.who}</b>
      {fields.length > 0 && <div className="grid grid-cols-3 gap-2 text-[13px]">
        {fields.map(([k, v]) => <div key={k} className="min-w-0"><div className="text-xs font-semibold text-[#b5bac1]">{k}</div><div className="break-words text-[#dbdee1]">{v}</div></div>)}
      </div>}
      <div className="text-xs text-[#949ba4]">MyServices · Pannes de services{f.show.time && s.time ? ` · ${s.time}` : ""}</div>
    </div>
  );
}

function DiscordPreview({ f }: Readonly<{ f: ChannelFormat }>) {
  return (
    <div className="flex flex-col gap-2.5 rounded-xl bg-[#313338] p-4 text-sm text-[#dbdee1]">
      <div className="flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-full bg-[#3b82f6] font-bold text-white">M</span><b className="text-white">MyServices</b><span className="text-xs text-[#949ba4]">10:21</span></div>
      {f.mention && <div className="ml-10 rounded bg-[#5865f2]/30 px-1 text-[#c9cdfb]">{f.mention}</div>}
      <div className="ml-10 flex flex-col gap-2">
        {f.style === "detailed" && SAMPLES.map((s) => <DiscordCard key={s.kind} s={s} f={f} />)}
        {f.style === "compact" && <>
          <b className="text-white">{TITLE}</b>
          {SAMPLES.map((s) => <SampleLine key={s.kind} s={s} f={f} color={f.colors[s.tone]} />)}
          {f.show.link && <span className="text-[#00a8fc]">{tx("Ouvrir dans MyServices")}</span>}
        </>}
        {f.style === "plain" && <PlainText />}
      </div>
    </div>
  );
}

function TelegramPreview({ f }: Readonly<{ f: ChannelFormat }>) {
  return (
    <div className="rounded-xl bg-[#0e1621] p-4">
      <div className="flex max-w-[28rem] flex-col gap-2 rounded-xl bg-[#182533] px-3.5 py-2.5 text-sm text-[#f5f5f5]">
        {f.style === "plain" ? <PlainText /> : <b>{TITLE}</b>}
        {f.style === "detailed" && SAMPLES.map((s) => (
          <div key={s.kind} className="flex flex-col">
            <div><span style={{ color: FORMAT_DEFAULT.colors[s.tone] }}>●</span> <b>{s.kind}</b> · {s.who}</div>
            {f.show.machine && <div>{tx("Machine")} : <b>{s.who}</b></div>}
            {f.show.target && s.target && <div>{tx("Cible")} : <code className="rounded bg-black/30 px-1">{s.target}</code></div>}
            {(f.show.detail || (f.show.duration && s.duration)) && <i className="text-[#aab8c2]">{[f.show.detail && s.detail, f.show.duration && s.duration].filter(Boolean).join(" · ")}</i>}
            {f.show.time && s.time && <span className="text-xs text-[#6d7f8f]">{s.time}</span>}
          </div>
        ))}
        {f.style === "compact" && SAMPLES.map((s) => <SampleLine key={s.kind} s={s} f={f} color={FORMAT_DEFAULT.colors[s.tone]} />)}
        {f.style !== "plain" && f.show.link && <span className="text-[#6ab3f3]">{tx("Ouvrir dans MyServices")}</span>}
      </div>
      {f.silent_returns && <p className="mt-2 text-xs text-[#6d7f8f]">{tx("Les retours à la normale arrivent sans sonnerie.")}</p>}
    </div>
  );
}

/** The preview of the channel's messages, with example events */
export function FormatPreview({ type, value }: Readonly<{ type: ChannelType; value: ChannelFormat }>) {
  return (
    <div className="flex flex-col gap-2">
      <div className={LABEL_BAND}>{tx("Aperçu")}</div>
      {type === "discord" ? <DiscordPreview f={value} /> : <TelegramPreview f={value} />}
    </div>
  );
}
