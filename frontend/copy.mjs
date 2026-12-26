// Puts the built files where Django serves them. They are committed, so running the site needs no Node.
import { cpSync, rmSync } from "node:fs";
rmSync("../chronology/static/wall", { recursive: true, force: true });
cpSync("dist/assets", "../chronology/static/wall", { recursive: true });
