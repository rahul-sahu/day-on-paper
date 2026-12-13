// shutil.which(): the first file of that name on PATH that this user may run.
import { accessSync, constants, statSync } from "node:fs";
import { delimiter, join } from "node:path";

export function which(name: string): string | null {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!dir) continue;
    const p = join(dir, name);
    try {
      if (!statSync(p).isFile()) continue;
      accessSync(p, constants.X_OK);
      return p;
    } catch {
      // not here, or not runnable
    }
  }
  return null;
}
