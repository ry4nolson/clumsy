import { hasLeftoverImages } from "./pageEditWorker";
import { showMessage } from "./platform";

const LEFTOVER_IMAGES = "Some images from the removed pages may still be in this file. Clumsy couldn't read part of a page that stayed.";

export const warnOfLeftovers = (bytes: Uint8Array) => {
  if (hasLeftoverImages(bytes)) {
    showMessage(LEFTOVER_IMAGES, "Images may remain");
  }
};
