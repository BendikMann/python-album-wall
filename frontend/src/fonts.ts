import anton from "@fontsource/anton/files/anton-latin-400-normal.woff2";
import abril from "@fontsource/abril-fatface/files/abril-fatface-latin-400-normal.woff2";
import rubik from "@fontsource/rubik-mono-one/files/rubik-mono-one-latin-400-normal.woff2";
import monoton from "@fontsource/monoton/files/monoton-latin-400-normal.woff2";
import limelight from "@fontsource/limelight/files/limelight-latin-400-normal.woff2";
import dmserif from "@fontsource/dm-serif-display/files/dm-serif-display-latin-400-normal.woff2";
import barlow from "@fontsource/barlow-condensed/files/barlow-condensed-latin-500-normal.woff2";
import syne from "@fontsource/syne/files/syne-latin-800-normal.woff2";
import fraktur from "@fontsource/unifrakturcook/files/unifrakturcook-latin-700-normal.woff2";
import rokkitt from "@fontsource/rokkitt/files/rokkitt-latin-600-normal.woff2";
import caveat from "@fontsource/caveat/files/caveat-latin-600-normal.woff2";
import bowlby from "@fontsource/bowlby-one/files/bowlby-one-latin-400-normal.woff2";

const files: Record<string, string> = {
  Anton: anton, Abril: abril, Rubik: rubik, Monoton: monoton, Limelight: limelight,
  Serif: dmserif, Barlow: barlow, Syne: syne, Fraktur: fraktur, Rokkitt: rokkitt,
  Caveat: caveat, Bowlby: bowlby,
};

/** Canvas text needs its fonts loaded up front. A font that fails falls back to a system one. */
export async function loadFonts(): Promise<void> {
  await Promise.allSettled(
    Object.entries(files).map(async ([name, url]) => {
      document.fonts.add(await new FontFace(name, `url(${url})`).load());
    }),
  );
}
export const face = (name: string) => `"${name}", Georgia, serif`;
