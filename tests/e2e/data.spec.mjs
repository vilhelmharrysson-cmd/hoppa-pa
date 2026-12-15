// Kontroll av datafilerna som appen läser vid start (ingen webbläsare behövs).
import { test, expect } from "@playwright/test";
import fs from "node:fs";
const pub = new URL("../../public/", import.meta.url);
const read = (p) => JSON.parse(fs.readFileSync(new URL(p, pub), "utf8"));

test("Blindbiljettens veckor är kompletta", () => {
  for (const c of ["stockholm", "goteborg"]) {
    const d = read(`blind/${c}.json`), ids = new Set();
    expect(d.weeks.length).toBeGreaterThan(0);
    for (const w of d.weeks) {
      expect(w.week).toMatch(/^\d{4}-W\d{2}$/);
      for (const t of w.targets) {
        expect(ids.has(t.id), `${c}: dubblett ${t.id}`).toBe(false); ids.add(t.id);
        expect(t.clues, `${c} ${t.id}`).toHaveLength(3);
        expect(t.clues_en, `${c} ${t.id}`).toHaveLength(3);
        expect(t.story && t.story_en, `${c} ${t.id}: berättelse`).toBeTruthy();
        expect(typeof t.lat === "number" && typeof t.lon === "number").toBe(true);
      }
    }
  }
});

test("turindex och rundor går att läsa", () => {
  const idx = read("data/index.json");
  expect(Object.keys(idx).length).toBeGreaterThan(0);
  expect(Array.isArray(read("data/rounds.json"))).toBe(true);
});

test("public/index.html är byggd från tools/", () => {
  const html = fs.readFileSync(new URL("index.html", pub), "utf8");
  const body = fs.readFileSync(new URL("../../tools/body.html", import.meta.url), "utf8");
  const probe = body.slice(body.indexOf('<main class="home"'), body.indexOf('<main class="home"') + 400);
  expect(html.includes(probe), "kör python3 tools/make_index.py").toBe(true);
});
