const ICONS = {
  drop: "M12 2C8 8 5 11 5 15a7 7 0 0 0 14 0c0-4-3-7-7-13z",
  bolt: "M13 2 4 14h6l-1 8 9-12h-6z",
  road: "M12 3 2 21h20zM11 9h2v6h-2zM11 17h2v2h-2z",
  bus: "M5 3h14a2 2 0 0 1 2 2v13H3V5a2 2 0 0 1 2-2zM5 6v5h14V6zM6 19h3v2H6zM15 19h3v2h-3z",
  cal: "M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2zM5 10v8h14v-8zM7 2h2v4H7zM15 2h2v4h-2z",
  note: "M4 3h16v18H4zM7 7h10v2H7zM7 11h10v2H7zM7 15h6v2H7z",
  book: "M3 4h18v16H3zM5 6v12h6V6zM13 6v12h6V6z",
  news: "M3 4h14v16H5a2 2 0 0 1-2-2zM17 8h4v10a2 2 0 0 1-4 0zM6 7h8v4H6zM6 13h8v2H6z",
  home: "M12 3 2 12h3v9h5v-6h4v6h5v-9h3z",
} as const;

export type PaperIcon = keyof typeof ICONS;

export function iconPath(name: PaperIcon): string {
  return ICONS[name];
}

function paint(): { gate: string; mark: string } {
  let z = 7;
  const R = () => (z = (z * 16807) % 2147483647) / 2147483647;
  const K = (
    x: number,
    y: number,
    w: number,
    h: number,
    cs: string[],
    n: number,
    L: number,
    t: number,
  ) => {
    let o = "";
    for (let i = 0; i < n; i++) {
      const a = x + R() * w;
      const b = y + R() * h;
      const l = L * (0.5 + R());
      const k = (R() - 0.5) * 8;
      o += `<path d="M${a | 0} ${b | 0}q${(l / 2) | 0} ${k | 0} ${l | 0} ${(k / 3) | 0}" stroke="${cs[i % cs.length]}" stroke-width="${(t * (0.6 + R())) | 0}" opacity=".${4 + ((R() * 4) | 0)}"/>`;
    }
    return o;
  };
  let br =
    '<rect x="120" y="158" width="160" height="390"/><rect x="720" y="158" width="160" height="390"/><rect x="280" y="235" width="440" height="313"/>';
  for (let i = 0; i < 7; i++) br += `<rect x="${309 + 58 * i}" y="198" width="34" height="37"/>`;
  let wh =
    '<path d="M104 160 200 66 296 160zM704 160 800 66 896 160z"/><rect x="108" y="158" width="184" height="14"/><rect x="708" y="158" width="184" height="14"/><rect x="280" y="235" width="440" height="14"/><rect x="114" y="352" width="172" height="10"/><rect x="714" y="352" width="172" height="10"/><rect x="96" y="538" width="808" height="62"/><path d="M382 548V480a118 118 0 0 1 236 0V548z"/><rect x="370" y="470" width="38" height="18"/><rect x="592" y="470" width="38" height="18"/>';
  let wn = "";
  for (let i = 0; i < 7; i++) wh += `<rect x="${306 + 58 * i}" y="192" width="40" height="8"/>`;
  for (const c of [200, 800]) {
    wh += `<path d="M${c - 28} 336V270a28 28 0 0 1 56 0V336zM${c - 28} 476V410a28 28 0 0 1 56 0V476z"/>`;
    wn += `<path d="M${c - 18} 330V268a18 18 0 0 1 36 0V330zM${c - 18} 470V408a18 18 0 0 1 36 0V470z"/>`;
  }
  for (let i = 0; i < 6; i++) {
    const y = 184 + i * 58;
    const a = i % 2 ? 26 : 44;
    const b = i % 2 ? 44 : 26;
    wh += `<rect x="120" y="${y}" width="${a}" height="28"/><rect x="${280 - b}" y="${y}" width="${b}" height="28"/><rect x="720" y="${y}" width="${a}" height="28"/><rect x="${880 - b}" y="${y}" width="${b}" height="28"/>`;
  }
  const gate = `<defs><filter id="oil" x="-3%" y="-3%" width="106%" height="106%"><feTurbulence type="fractalNoise" baseFrequency=".02 .035" numOctaves="3" seed="4" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="7" xChannelSelector="R" yChannelSelector="G"/></filter><filter id="gr" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="9"/><feColorMatrix type="saturate" values="0"/></filter><pattern id="bk" width="44" height="28" patternUnits="userSpaceOnUse"><path d="M0 .5h44M0 14.5h44M22 .5v14M0 14.5v14" stroke="#6E2216" stroke-width="1.6" opacity=".4" fill="none"/></pattern><clipPath id="cb">${br}</clipPath><mask id="mw"><g fill="#fff">${wh}</g></mask></defs>
<g filter="url(#oil)"><rect x="-20" y="-20" width="1040" height="740" fill="#E8E1D2"/>
<g fill="none" stroke-linecap="round">${K(-20, -20, 1040, 640, ["#B9CAD6", "#D7E0E4", "#F4EFE2", "#A9BCCB"], 70, 170, 20)}</g>
<rect x="-20" y="600" width="1040" height="120" fill="#9B9183"/>
<g fill="none" stroke-linecap="round">${K(-20, 600, 1040, 120, ["#7F776B", "#B3A999", "#6E675C", "#A39A8A"], 34, 120, 13)}</g>
<g fill="#B8432F">${br}</g><g fill="url(#bk)">${br}</g>
<g clip-path="url(#cb)" fill="none" stroke-linecap="round">${K(100, 150, 800, 400, ["#A23826", "#C9563F", "#8F2F21", "#D06A50", "#B8432F", "#7D2619"], 380, 46, 9)}</g>
<g fill="#F7F2E7">${wh}</g>
<g mask="url(#mw)" fill="none" stroke-linecap="round">${K(96, 60, 808, 540, ["#C5CCD4", "#E6DFCF", "#AEB9C6", "#FFFFFF"], 120, 36, 8)}</g>
<g fill="#1A2D3F">${wn}</g>
<path d="M400 548V480a100 100 0 0 1 200 0V548z" fill="#14202C"/><path d="M424 548V484a76 76 0 0 1 152 0V548z" fill="#24405A"/><path d="M452 548V490a48 48 0 0 1 96 0V548z" fill="#4A6C88"/>
<path d="M486 358h28l-6 38h-16z" fill="#F7F2E7"/>
<path d="M440 262h120v46q0 30-60 36q-60-6-60-36z" fill="#F7F2E7" stroke="#1E3A52" stroke-width="4"/>
<text x="500" y="310" text-anchor="middle" font-family="'Source Serif 4',Georgia,serif" font-weight="900" font-size="38" fill="#1A2330">1878</text></g>
<rect width="1000" height="700" filter="url(#gr)" opacity=".6" style="mix-blend-mode:soft-light"/>`;
  let mark =
    "M104 160 200 66 296 160zM704 160 800 66 896 160zM120 160h160v388H120zM720 160h160v388H720zM280 235h440v313H280zM96 548h808v52H96zM400 548V480a100 100 0 0 1 200 0v68z";
  for (let i = 0; i < 7; i++) mark += `M${309 + 58 * i} 198h34v37h-34z`;
  return { gate, mark };
}

const ART = paint();

export const GATE_SVG = ART.gate;
export const MARK_PATH = ART.mark;
