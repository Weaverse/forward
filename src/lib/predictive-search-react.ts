"use client";

/* Hydrogen's predictive search runtime, re-exported so components reach
 * Shopify code only through `src/lib`, like the cart does. */
export {
  PredictiveSearchProvider,
  usePredictiveSearch,
  usePredictiveSearchActions,
} from "@shopify/hydrogen/react";
