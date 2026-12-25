import { afterEach } from "bun:test";

import { cleanupTestResources } from "./resources.js";

afterEach(cleanupTestResources);
