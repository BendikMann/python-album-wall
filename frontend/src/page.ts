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
      <button id="putback">Put back</button>
    </div>
    <div id="flip">
      <button id="newer">Newer favorite</button>
      <button id="older">Older favorite</button>
    </div>
  </section>
  <nav id="tools" aria-label="The room">
    <div id="styles" role="group" aria-label="Wall style"></div>
    <div><button id="add" hidden>Add a record</button><button id="back">Step back</button><button id="show">Display</button></div>
  </nav>
`;
