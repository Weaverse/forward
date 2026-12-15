import { createSchema } from "@weaverse/hydrogen/next";

export const schema = createSchema({
  type: "material-standard",
  title: "Material standard",
  childTypes: ["section-content"],
  settings: [
    {
      group: "Content",
      inputs: [{ type: "image", name: "image", label: "Image" }],
    },
  ],
  presets: {
    children: [
      {
        type: "section-content",
        justify: "center",
        children: [
          { type: "subheading", content: "Material standard", tone: "warm" },
          { type: "heading", content: "Fewer materials. Better understood." },
          {
            type: "paragraph",
            content:
              "Every fabric, foam, buckle, and compound is selected around useful life, field repair, and performance you can actually feel.",
          },
          {
            type: "buttons",
            children: [
              {
                type: "button",
                label: "Shop all equipment",
                href: "/shop",
                intent: "signal",
                tone: "light",
              },
              {
                type: "button",
                label: "Read the journal",
                href: "/journal",
                intent: "link",
                tone: "light",
              },
            ],
          },
        ],
      },
    ],
  },
});
