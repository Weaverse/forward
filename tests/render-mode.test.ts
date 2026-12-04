import assert from "node:assert/strict";
import { describe, it } from "vite-plus/test";

import {
  renderModeFor,
  splitRenderMode,
} from "../src/lib/weaverse/render-mode.ts";

describe("render mode", () => {
  it("renders Studio's query in studio mode and anything else live", () => {
    for (const query of [
      "isDesignMode=true",
      "isPreviewMode=true",
      "sectionType=hero",
      "__revisionId=1",
      "weaverseProjectId=p&weaverseHost=h",
      "__weaverseRefresh=1",
    ]) {
      assert.equal(renderModeFor(new URLSearchParams(query)), "studio", query);
    }
    for (const query of ["", "sort=price", "q=shell", "filter.v.price=1"]) {
      assert.equal(renderModeFor(new URLSearchParams(query)), "live", query);
    }
  });

  it("splits the mode segment off a rewrite target only", () => {
    assert.deepEqual(splitRenderMode("/live/en-us/shop"), {
      mode: "live",
      path: "/en-us/shop",
    });
    assert.deepEqual(splitRenderMode("/studio"), { mode: "studio", path: "/" });
    assert.deepEqual(splitRenderMode("/shop"), { mode: null, path: "/shop" });
  });
});
