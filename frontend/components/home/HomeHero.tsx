import ConstellationExplorer from "@/components/graph/ConstellationExplorer";
import HeroStarfield from "./HeroStarfield";
import type { EgoGraph } from "@/lib/api";

export default function HomeHero({ graphs }: { graphs: EgoGraph[] }) {
  return (
    // overflow-x-clip (not overflow-hidden) so popovers can hang below the hero instead of being cut off.
    <section className="relative overflow-x-clip bg-[#0b0d1c]">
      {/* Atmosphere: drifting stars and a breathing nebula, no data meaning. */}
      <HeroStarfield />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{ background: "radial-gradient(55% 70% at 28% 45%, rgba(40,48,112,0.55), rgba(40,48,112,0) 70%)" }}
      />
      <ConstellationExplorer
        graphs={graphs}
        text={
          <div key="intro" className="relative z-10">
            <h2 className="text-balance font-display text-2xl font-extrabold leading-[1.35] text-ink sm:text-3xl">
              کهکشان سینما را کاوش کن
            </h2>
            <p className="mt-3 max-w-md text-sm leading-7 text-[#c4c8e6] sm:mt-5 sm:text-lg sm:leading-8">
              روی هر فیلم یا بازیگر کلیک کن تا ببینی چطور با سایر آثار و ژانرها در ارتباط است.
            </p>
          </div>
        }
      />
    </section>
  );
}
