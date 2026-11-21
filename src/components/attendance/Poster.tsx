import { QrCodeView } from "./QrCodeView";

export interface PosterLang { code: string; title: string; steps: string[]; foot: string }

/** A4 poster: brand, a big QR, and the 3 steps in EN / UZ / RU. */
export function Poster({ brand, tagline, url, langs }: { brand: string; tagline: string; url: string; langs: PosterLang[] }) {
  return (
    <div id="poster" className="mx-auto flex min-h-[270mm] w-[190mm] flex-col items-center gap-6 bg-white p-10 text-center text-[#073A4B]">
      <div>
        <p className="font-display text-6xl font-bold">{brand}</p>
        <p className="mt-1 text-xl">{tagline}</p>
      </div>
      <QrCodeView value={url} size={560} className="!shadow-none ring-4 ring-[#073A4B]" />
      <div className="grid w-full grid-cols-3 gap-6 text-left">
        {langs.map((l) => (
          <div key={l.code} className="rounded-2xl border-2 border-[#073A4B]/20 p-4">
            <p className="font-display text-xl font-bold">{l.title}</p>
            <ol className="mt-3 space-y-2 text-base">
              {l.steps.map((s, i) => <li key={i} className="flex gap-2"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#073A4B] text-sm font-bold text-white">{i + 1}</span>{s}</li>)}
            </ol>
            <p className="mt-3 text-sm italic opacity-80">{l.foot}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
