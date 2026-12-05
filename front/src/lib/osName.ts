// Nom de système abrégé pour les colonnes : « Microsoft Windows 11 Professionnel » -> « Windows 11 Pro », « Debian GNU/Linux 13 (trixie) » -> « Debian 13 (trixie) ».
// Le nom complet reste dans l'info-bulle et le détail.
// \b ne voit pas « é » comme une lettre : bornes explicites
const word = (alt: string) => new RegExp(String.raw`(?<![\p{L}])(?:${alt})(?![\p{L}])`, "iu");
const EDITIONS: [RegExp, string][] = [
  [word("professionnel|professional"), "Pro"], [word("entreprise|enterprise"), "Enterprise"], [word("éducation|education"), "Education"],
  [word("familiale|famille|home"), "Home"],
];

/** « Fedora 39 (Workstation Edition) » -> « Fedora 39 »: the first « (Workstation|Server|Cloud|Container … Edition) » and the blanks before it */
function dropLinuxEdition(s: string): string {
  const starts = /\((?:Workstation|Server|Cloud|Container)/gi;
  for (let m = starts.exec(s); m; m = starts.exec(s)) {
    const close = s.indexOf(")", m.index);
    if (close >= 0 && s.slice(m.index, close).toLowerCase().endsWith("edition")) return s.slice(0, m.index).trimEnd() + s.slice(close + 1);
  }
  return s;
}

/** « Windows Server 2022 Standard … » -> « Windows Server 2022 »: everything from the edition on */
function windowsServer(s: string): string {
  const ed = /\s(?:standard|datacenter|essentials)\b/i.exec(s);
  return (ed ? s.slice(0, ed.index) : s).trim();
}

export function shortOs(name?: string | null): string {
  let s = (name || "").trim().replace(/\s+/g, " ");
  if (!s) return "";
  if (/windows/i.test(s)) {
    s = s.replace(/^microsoft\s+/i, "").replace(new RegExp(word("édition|edition").source, "giu"), "").replace(/\s+/g, " ").trim();
    if (/windows server/i.test(s)) return windowsServer(s);
    const rel = /\b(\d{2}H[12]|20H2|2004)\s*$/i.exec(s)?.[1];   // version de fonctionnalités (23H2) : seul morceau utile après l'édition
    for (const [rx, abbr] of EDITIONS) {
      const m = rx.exec(s);
      if (m) return `${s.slice(0, m.index).trim()} ${abbr}${rel ? ` ${rel}` : ""}`;  // tout ce qui suit l'édition est du bruit (« Professionnel N », mois de version…)
    }
    return s;
  }
  return dropLinuxEdition(s
    .replace(/^Red Hat Enterprise Linux\b/i, "RHEL")
    .replace(/\bGNU\/Linux\b/i, "")
    .replace(/^(Fedora|Rocky|AlmaLinux|CentOS(?: Stream)?) Linux\b/i, "$1"))
    .replace(/\s+/g, " ").trim();
}
