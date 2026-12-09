// esbuild config.
//
// Two bundles, both written into installer/mod/ so `//go:embed all:mod` in
// installer/main.go picks them up:
//   1) renderer  -> installer/mod/renderer/renderer.js   (IIFE, browser, classic JSX)
//   2) main     -> installer/mod/index.js                (CJS, node, ws inlined)
//
// preload/preload.js and main/package.json are plain files copied as-is
// by build.bat / Makefile.
const esbuild = require("esbuild");
const path = require("path");

const ROOT = __dirname;

async function run() {
  const renderer = esbuild.build({
    entryPoints: [path.join(ROOT, "mod", "renderer", "index.ts")],
    bundle: true,
    minify: true,
    format: "iife",
    platform: "browser",
    target: ["chrome120"],
    jsx: "transform", // classic JSX -> React.createElement(...) (globalThis.React)
    outfile: path.join(ROOT, "installer", "mod", "renderer", "renderer.js"),
    loader: { ".proto": "text" },
    define: { "process.env.NODE_ENV": '"production"', "global": "globalThis" },
    logLevel: "info",
  });

  const main = esbuild.build({
    entryPoints: [path.join(ROOT, "mod", "main", "index.js")],
    bundle: true,
    minify: false,
    format: "cjs",
    platform: "node",
    target: ["node18"],
    outfile: path.join(ROOT, "installer", "mod", "index.js"),
    // electron + node built-ins are provided by the Electron runtime.
    external: ["electron", "fs", "path", "os", "url", "buffer", "stream", "http", "https", "zlib", "crypto"],
    logLevel: "info",
  });

  await Promise.all([renderer, main]);
  console.log("[esbuild] renderer.js + index.js built");
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
