/** Everything on the page besides the wall itself. The canvas is hidden from screen readers, which get the buttons in #stacks. */
export const markup = `
    <canvas id="view" aria-hidden="true"></canvas>
  <ul id="stacks" class="unseen" aria-label="Stacks by year"></ul>
  <section id="hand" aria-label="The album in your hands">
    <div aria-live="polite">
      <h1 id="title"></h1>
      <p id="artist"></p>
      <p id="story"></p>
      <p id="depth"></p>
    </div>
    <div id="actions">
      <button id="turn">Turn over</button>
      <button id="open">Open</button>
      <button id="record">Slide record out</button>
      <button id="stick" hidden>Stick a note</button>
      <button id="inside" hidden></button>
      <button id="review" hidden>Write a review</button>
      <button id="share-record">Share</button>
      <button id="putback">Put back</button>
    </div>
    <div id="flip">
      <button id="newer">Newer favorite</button>
      <button id="older">Older favorite</button>
    </div>
    <ul id="notes" class="unseen" aria-label="Notes on this album"></ul>
  </section>
  <nav id="tools" aria-label="The room">
    <div id="styles" role="group" aria-label="Wall style"></div>
    <div><button id="add" hidden>Add a record</button><button id="back">Step back</button><button id="mail" hidden>Mail</button><button id="bin" hidden>Bin</button><button id="critics" hidden>Critics</button><button id="share-wall">Share</button><button id="show">Display</button><a id="door" hidden></a></div>
  </nav>
  <nav id="leave" aria-label="Display"><button id="fill">Fill the screen</button><a id="enter">Look around</a></nav>
`;
