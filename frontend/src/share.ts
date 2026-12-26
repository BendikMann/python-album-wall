import type { Album } from "./data";
import type { AlbumWall } from "./wall";

/** The panel for sending the wall to someone, or keeping it as a wallpaper or on a TV. */
const markup = `
<dialog id="share" aria-labelledby="share-title">
  <form method="dialog"><button aria-label="Close">×</button></form>
  <h2 id="share-title"></h2>
  <section id="share-link">
    <img id="share-preview" alt="The picture people see when this link is posted" width="1200" height="630">
    <div class="row"><input id="share-address" readonly aria-label="Link"><button id="share-copy">Copy link</button><button id="share-send">Send</button></div>
  </section>
  <section>
    <h3>Wallpaper</h3>
    <div class="row" id="share-sizes"></div>
  </section>
  <section id="share-tv">
    <h3>On a TV</h3>
    <p>Open <a id="share-tv-address"></a> in its browser. The wall keeps moving and shows new records by itself.</p>
    <h3>As a live desktop</h3>
    <p>Give <a id="share-still-address"></a> to an app such as Lively Wallpaper on Windows or Plash on a Mac.</p>
  </section>
  <p id="share-said" role="status"></p>
</dialog>`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Returns a function that opens the panel, for the wall or for the one album in hand. */
export function sharing(wall: AlbumWall, onServer: boolean) {
  document.body.insertAdjacentHTML("beforeend", markup);
  const dialog = $<HTMLDialogElement>("share"), said = $("share-said"), address = $<HTMLInputElement>("share-address");
  let title = "";
  $("share-link").hidden = $("share-tv").hidden = !onServer;
  $("share-send").hidden = !navigator.share;
  $("share-send").onclick = () => navigator.share({ title, url: address.value }).catch(() => { /* they changed their mind */ });
  $("share-copy").onclick = async () => {
    address.select();
    try {
      await navigator.clipboard.writeText(address.value);
      said.textContent = "Link copied.";
    } catch {
      said.textContent = "Press Ctrl+C or ⌘C to copy the link.";
    }
  };
  // A click beside the panel closes it.
  dialog.onclick = (e) => { if (e.target === dialog) dialog.close(); };

  const ratio = devicePixelRatio, screenSize = [Math.round(screen.width * ratio), Math.round(screen.height * ratio)];
  const sizes: [string, number, number][] = [["This screen", screenSize[0], screenSize[1]], ["Desktop or TV", 3840, 2160], ["Phone", 1290, 2796]];
  for (const [name, width, height] of sizes) {
    const button = document.createElement("button");
    button.innerHTML = `${name} <small>${width} × ${height}</small>`;
    button.onclick = () => save(button, width, height);
    $("share-sizes").append(button);
  }

  async function save(button: HTMLButtonElement, width: number, height: number) {
    said.textContent = "Taking the picture…";
    button.disabled = true;
    try {
      // The message has to appear first, because drawing keeps the page busy.
      await new Promise((r) => setTimeout(r, 60));
      const url = URL.createObjectURL(await wall.picture(width, height)), link = document.createElement("a");
      link.href = url;
      link.download = `${wall.contents.owner.username}-wall-${width}x${height}.jpg`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      said.textContent = "Saved to your downloads.";
    } catch (error) {
      said.textContent = error instanceof Error ? error.message : "The picture could not be made.";
    }
    button.disabled = false;
    button.focus();
  }

  return (album?: Album) => {
    const { username, is_you } = wall.contents.owner, name = encodeURIComponent(username);
    const page = `${location.origin}/users/${name}/`;
    title = album ? `${album.title} by ${album.artist}` : `${username}’s records`;
    $("share-title").textContent = album ? `Share ${album.title}` : is_you ? "Share your wall" : "Share this wall";
    address.value = album ? `${page}?record=${album.id}` : page;
    said.textContent = "";
    if (onServer) {
      // The server draws a new picture when the wall has changed, so it is asked for each time.
      const preview = $<HTMLImageElement>("share-preview");
      preview.hidden = !!album;
      if (!album) preview.src = `${page}preview.jpg?at=${Date.now()}`;
      for (const [id, path] of [["share-tv-address", `/tv/${name}/`], ["share-still-address", `/tv/${name}/#still`]]) {
        const link = $<HTMLAnchorElement>(id);
        link.href = path;
        link.textContent = location.host + path;
      }
    }
    dialog.showModal();
  };
}
