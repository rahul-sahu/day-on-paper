// How the reader runs a Day on Paper command, for the hints the program prints. The installed
// command is `day-on-paper`; someone who started it with npx has no such command, so their hints
// spell out the npx line, pinned to this version.
import { VERSION } from "../version.js";

/** The command line that runs `sub`, as this reader would type it. */
export function cmd(sub: string): string {
  return process.env.npm_command === "exec" ? `npx -y day-on-paper@${VERSION} ${sub}` : `day-on-paper ${sub}`;
}
