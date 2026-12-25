import fs from "node:fs";

import { runApplication } from "./server.js";
import client from "./vue/index.html";

const publicFiles = Object.fromEntries(
  fs.readdirSync("public").map((name) => [`/${name}`, Bun.file(`public/${name}`)]),
);

await runApplication({ client, publicFiles });
