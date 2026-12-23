import assert from "node:assert/strict";
import { describe, it } from "vite-plus/test";

import {
  articlePath,
  blogPath,
  collectionPath,
  pagePath,
  policyPath,
  productPath,
} from "../src/lib/routes/route-templates.ts";

describe("resource paths", () => {
  it("builds Forward's paths from the route templates", () => {
    assert.equal(productPath("talus-shoe"), "/products/talus-shoe");
    assert.equal(collectionPath("packs"), "/shop/packs");
    assert.equal(blogPath("field-notes"), "/archive/field-notes");
    assert.equal(articlePath("layering"), "/journal/layering");
    assert.equal(pagePath("about"), "/pages/about");
    assert.equal(policyPath("refund-policy"), "/policies/refund-policy");
  });

  it("encodes a handle, so it cannot change the shape of the path", () => {
    assert.equal(collectionPath("a/b?c"), "/shop/a%2Fb%3Fc");
    assert.equal(articlePath("a/b?c"), "/journal/a%2Fb%3Fc");
  });
});
