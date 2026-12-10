import { app, nativeImage } from "electron";
import path from "node:path";

export function getAppIcon() {
  return nativeImage.createFromPath(path.join(app.getAppPath(), "build-resources", "icon.png"));
}
