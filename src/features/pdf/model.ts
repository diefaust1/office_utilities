export type Page = {
  id: number;
  source: number;
  number: number;
  rotation: number;
};
export type Snapshot = { pages: Page[]; selected: number[] };
export type History = {
  past: Snapshot[];
  current: Snapshot;
  future: Snapshot[];
};
export const empty: History = {
  past: [],
  current: { pages: [], selected: [] },
  future: [],
};

export function commit(
  h: History,
  pages: Page[],
  selected: number[] = [],
): History {
  return {
    past: [...h.past.slice(-49), h.current],
    current: { pages, selected },
    future: [],
  };
}
export function travel(h: History, undo: boolean): History {
  const from = undo ? h.past : h.future;
  const current = from.at(-1);
  if (!current) return h;
  return {
    current,
    past: undo ? from.slice(0, -1) : [...h.past, h.current],
    future: undo ? [...h.future, h.current] : from.slice(0, -1),
  };
}
export function move(h: History, from: number, to: number) {
  const pages = [...h.current.pages];
  if (from === to || !pages[from] || !pages[to]) return h;
  pages.splice(to, 0, ...pages.splice(from, 1));
  return commit(h, pages, h.current.selected);
}
export function edit(
  h: History,
  action: "duplicate" | "rotate" | "remove",
  nextId: () => number,
) {
  const { pages, selected } = h.current;
  const ids = new Set(selected);
  const copies: number[] = [];
  const result = pages.flatMap((p) => {
    if (!ids.has(p.id)) return [p];
    if (action === "remove") return [];
    if (action === "rotate")
      return [{ ...p, rotation: (p.rotation + 90) % 360 }];
    const id = nextId();
    copies.push(id);
    return [p, { ...p, id }];
  });
  return commit(h, result, action === "rotate" ? selected : copies);
}
export type Job = { pages: Page[]; files: Record<number, Blob>; split: number };
export function argumentsFor(pages: Page[], split: number) {
  const args = ["--empty", "--pages"];
  for (const p of pages)
    args.push("/sources/" + p.source + ".pdf", String(p.number));
  args.push("--");
  for (const angle of [90, 180, 270]) {
    const indices = pages.flatMap((p, i) =>
      p.rotation === angle ? [i + 1] : [],
    );
    if (indices.length)
      args.push("--rotate=+" + angle + ":" + indices.join(","));
  }
  if (split) args.push("--split-pages=" + split);
  return [...args, split ? "/page-%d.pdf" : "/out.pdf"];
}
