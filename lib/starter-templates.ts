import type { Templates } from "@prisma/client";
import type { TemplateFolder } from "@/modules/playground/lib/path-to-json";

const file = (filename: string, fileExtension: string, content: string) => ({
  filename,
  fileExtension,
  content,
});

export function getStarterTemplate(template: Templates): TemplateFolder {
  switch (template) {
    case "EXPRESS":
      return {
        folderName: "express-app",
        items: [
          file(
            "package",
            "json",
            JSON.stringify(
              {
                scripts: { start: "node index.js" },
                dependencies: { express: "latest" },
              },
              null,
              2
            )
          ),
          file(
            "index",
            "js",
            `const express = require("express");
const app = express();

app.get("/", (_req, res) => {
  res.send("Hello from your Express playground!");
});

app.listen(3000, () => console.log("Server running on port 3000"));
`
          ),
        ],
      };
    case "HONO":
      return {
        folderName: "hono-app",
        items: [
          file(
            "package",
            "json",
            JSON.stringify(
              {
                scripts: { start: "node index.js" },
                dependencies: { "@hono/node-server": "latest", hono: "latest" },
              },
              null,
              2
            )
          ),
          file(
            "index",
            "js",
            `const { serve } = require("@hono/node-server");
const { Hono } = require("hono");

const app = new Hono();
app.get("/", (context) => context.text("Hello from your Hono playground!"));

serve({ fetch: app.fetch, port: 3000 });
`
          ),
        ],
      };
    case "VUE":
      return createViteTemplate("vue", "vue-app", `<script setup>
const title = "Hello from your Vue playground!";
</script>

<template>
  <main><h1>{{ title }}</h1></main>
</template>
`);
    case "ANGULAR":
      return createHtmlTemplate("angular-app", "Hello from your Angular playground!");
    case "NEXTJS":
      return createHtmlTemplate("nextjs-app", "Hello from your Next.js playground!");
    case "REACT":
    default:
      return createViteTemplate(
        "react",
        "react-app",
        `export default function App() {
  return <main><h1>Hello from your React playground!</h1></main>;
}
`
      );
  }
}

function createViteTemplate(
  framework: "react" | "vue",
  folderName: string,
  appContent: string
): TemplateFolder {
  const isReact = framework === "react";
  return {
    folderName,
    items: [
      file(
        "package",
        "json",
        JSON.stringify(
          {
            scripts: { start: "vite --host 0.0.0.0" },
            dependencies: isReact
              ? { "@vitejs/plugin-react": "latest", vite: "latest", react: "latest", "react-dom": "latest" }
              : { "@vitejs/plugin-vue": "latest", vite: "latest", vue: "latest" },
            devDependencies: {},
          },
          null,
          2
        )
      ),
      file("index", "html", `<div id="root"></div><script type="module" src="/src/main.${isReact ? "jsx" : "js"}"></script>`),
      {
        folderName: "src",
        items: [
          file("App", isReact ? "jsx" : "vue", appContent),
          file(
            "main",
            isReact ? "jsx" : "js",
            isReact
              ? `import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./style.css";

createRoot(document.getElementById("root")).render(<App />);
`
              : `import { createApp } from "vue";
import App from "./App.vue";
import "./style.css";

createApp(App).mount("#root");
`
          ),
          file("style", "css", "body { font-family: system-ui, sans-serif; padding: 2rem; }"),
        ],
      },
    ],
  };
}

function createHtmlTemplate(folderName: string, message: string): TemplateFolder {
  return {
    folderName,
    items: [
      file(
        "package",
        "json",
        JSON.stringify(
          {
            scripts: { start: "vite --host 0.0.0.0" },
            dependencies: { vite: "latest" },
          },
          null,
          2
        )
      ),
      file("index", "html", `<main><h1>${message}</h1></main>`),
    ],
  };
}
