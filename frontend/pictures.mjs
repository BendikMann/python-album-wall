/*
 * Takes the pictures of the rooms that the home, login and account pages use, from the wall itself:
 *   records  the end of the sample wall, exactly as the home page opens
 *   empty    one ledge without records, for signing up
 *   bare     only the wall
 * Run it after changing a room, while the site is running. It needs Playwright (npm install --no-save playwright):
 *   node pictures.mjs http://127.0.0.1:8000
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const site = process.argv[2] ?? "http://127.0.0.1:8000", folder = new URL("../chronology/static/site/rooms/", import.meta.url);
mkdirSync(folder, { recursive: true });

const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
for (const room of ["cabin", "loft", "bar"]) {
  // Very wide, because the home page shows as much of it as fits, from the right.
  const page = await browser.newPage({ viewport: { width: 2400, height: 1080 }, reducedMotion: "reduce" });
  await page.goto(`${site}/#${room}`);
  await page.waitForSelector("body.hung", { state: "attached", timeout: 120_000 });
  const pictures = await page.evaluate(() => {
    const wall = window.albumWall, { canvas, camera } = wall;
    wall.pause();
    const shot = () => { wall.renderer.render(wall.scene, camera); return canvas.toDataURL("image/webp", 0.82); };
    for (let i = 0; i < 80; i++) wall.advance(0.05, false);
    const records = shot();

    for (const { sleeves } of wall.stacks) for (const sleeve of sleeves) sleeve.root.visible = false;
    wall.stacks = [];
    wall.arrange();
    wall.renderer.setPixelRatio(1);
    wall.renderer.setSize(1920, 1080, false);
    camera.aspect = 1920 / 1080;
    camera.updateProjectionMatrix();
    /** Looks straight at a point, with this many sleeves from top to bottom. */
    const look = (x, y, height) => {
      camera.position.set(x, y, height / 2 / Math.tan((camera.fov * Math.PI) / 360));
      camera.rotation.set(0, 0, 0);
    };
    const [ledge] = wall.layout.ledges;
    look(0.83, ledge + 0.4, 3.2);
    const empty = shot();

    for (const part of wall.roomGroup.children) part.visible = part.name === "wall";
    wall.renderer.shadowMap.needsUpdate = true;
    // The bar's shelf lights the tiles. Without a shelf there is only a wide, faint light.
    const glow = wall.roomGroup.children.find((part) => part.userData.glow)?.userData.glow;
    if (glow) {
      const { width, height } = glow.image, g = glow.image.getContext("2d"), band = g.createLinearGradient(0, 0, 0, height);
      for (const [at, light] of [[0, 60], [0.45, 130], [1, 40]]) band.addColorStop(at, `rgb(${light} ${light * 0.87} ${light * 0.77})`);
      g.globalCompositeOperation = "source-over";
      g.fillStyle = band;
      g.fillRect(0, 0, width, height);
      glow.needsUpdate = true;
    }
    look(1.6, ledge + 0.1, 3.74);
    return { records, empty, bare: shot() };
  });
  for (const [name, data] of Object.entries(pictures)) writeFileSync(new URL(`${room}-${name}.webp`, folder), Buffer.from(data.split(",")[1], "base64"));
  await page.close();
}
await browser.close();
