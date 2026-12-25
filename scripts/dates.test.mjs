// 日期要是日历上真有的一天（scripts/dates.mjs）
import test from "node:test";
import assert from "node:assert/strict";
import { isDay } from "./dates.mjs";
import { parsePost, loadTaxonomy } from "./build.mjs";
import { parseRevisions } from "./revisions.mjs";

test("只认真有的一天", () => {
  for (const d of ["2026-04-19", "2024-02-29", "2026-12-31"]) assert.equal(isDay(d), true, d);
  for (const d of ["2026-02-29", "2026-02-30", "2026-04-31", "2026-99-99", "2026-00-10", "2026-4-1", "2026-04-19 ", "", undefined, null]) assert.equal(isDay(d), false, String(d));
});

const taxonomy = loadTaxonomy();
const parse = data => parsePost({ data: { title: "t", slug: "t", date: "2026-01-01", type: Object.keys(taxonomy.types)[0], ...data },
  body: "正文", kind: "blog", rel: `${Object.keys(taxonomy.disciplines)[0]}/t.md`, taxonomy, warnings: [] });

test("文件头的 date、updated、written 都检查，说清楚是哪一个", () => {
  assert.doesNotThrow(() => parse({ updated: "2026-02-28", written: "2024-02-29" }));
  assert.throws(() => parse({ date: "2026-02-30" }), /：date 要写成.*现在是「2026-02-30」/);
  assert.throws(() => parse({ date: "" }), /：date 要写成/);
  assert.throws(() => parse({ updated: "2026-99-99" }), /：updated 要写成/);
  assert.throws(() => parse({ written: "2026-02-29" }), /：written 要写成/);
});

test("修订记录里不存在的日期：提示，不显示这一条", () => {
  const { list, warnings } = parseRevisions("2026-02-30 改了\n2026-02-28 改了");
  assert.deepEqual(list.map(r => r.date), ["2026-02-28"]);
  assert.match(warnings[0], /第 1 条的日期 2026-02-30 不存在/);
});
