import multer from "multer";
import { badRequest } from "./error.js";

const ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
];

const storage = multer.memoryStorage();

function fileFilter(req, file, callback) {
  if (!ALLOWED_MIME_TYPES.includes(file.mimetype)) {
    return callback(
      badRequest("Only JPG, PNG, WEBP and AVIF images are allowed.")
    );
  }

  callback(null, true);
}

const uploadLogo = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 2 * 1024 * 1024,
    files: 1,
  },
});

export default uploadLogo;
