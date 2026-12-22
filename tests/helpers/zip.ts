import { execFileSync } from "node:child_process";

// macOS and Windows ship bsdtar as tar. On Linux, tar is usually GNU tar, which cannot read ZIPs.
const archiveTool = process.platform === "win32" ? "C:/Windows/System32/tar.exe" : process.platform === "darwin" ? "tar" : "bsdtar";

export const zipNames = (file: string) => execFileSync(archiveTool, ["-tf", file], { encoding: "utf8" }).trim().split(/\r?\n/).sort();
export const zipRead = (file: string, name: string) => execFileSync(archiveTool, ["-xOf", file, name]);
