if (!process.env.RENDER_EXTERNAL_URL) throw Error("Missing public origin")
process.env.CODECITY_ORIGIN = process.env.RENDER_EXTERNAL_URL
await import("./server-dist/server.mjs")
