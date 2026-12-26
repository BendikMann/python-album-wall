/** Everything the crate asks the server. See documentation/crate.md and documentation/wall_api.md. */

async function ask(address, { method = "GET", body, signal } = {}) {
  let response;
  try {
    response = await fetch(address, {
      method, signal, credentials: "same-origin",
      headers: method === "GET" ? {} : { "Content-Type": "application/json", "X-CSRFToken": cookie("csrftoken") },
      body: body && JSON.stringify(body),
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error("The shop can't be reached. Check your connection and try again.");
  }
  if (response.status === 204) return null;
  const answer = await response.json().catch(() => null);
  if (!response.ok || !answer) throw new Error(answer?.error ?? "Something went wrong behind the counter. Try again.");
  return answer;
}

const cookie = (name) =>
  decodeURIComponent(document.cookie.split("; ").find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1) ?? "");

const crate = Math.random().toString(36).slice(2);
/** @param typing asks only for what can be found at once. `finished` in the answer says if there may be more */
export const findRecords = (query, { typing, signal }) =>
  ask(`/api/records/?${new URLSearchParams({ q: query, crate, ...(typing && { typing: 1 }) })}`, { signal });
export const loadWall = (username) => ask(`/api/walls/${encodeURIComponent(username)}/`);
export const hang = ({ release, release_group }) =>
  ask("/api/favorites/", { method: "POST", body: { release, release_group } });
export const takeBack = (id) => ask(`/api/favorites/${id}/`, { method: "DELETE" });
export const backOf = (record) => `/albums/records/${record.release}/back/`;
