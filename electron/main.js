const { app, BrowserWindow, ipcMain, nativeImage } = require("electron");
const fs = require("fs");
const path = require("path");
const heicConvert = require("heic-convert");
const JSZip = require("jszip");
const UTIF = require("utif");

const archiveExts = new Set([".zip", ".cbz", ".livp"]);
const imageExts = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".tif", ".tiff", ".heic", ".heif", ".hif"]);

function decodeTiffToDataUrl(buffer) {
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  const ifds = UTIF.decode(arrayBuffer);
  const ifd = ifds.find((item) => item && item.t256 && item.t257) || ifds[0];
  if (!ifd) throw new Error("TIFF file has no image data");

  UTIF.decodeImage(arrayBuffer, ifd);
  const rgba = UTIF.toRGBA8(ifd);
  const bitmap = Buffer.alloc(rgba.length);

  for (let index = 0; index < rgba.length; index += 4) {
    bitmap[index] = rgba[index + 2];
    bitmap[index + 1] = rgba[index + 1];
    bitmap[index + 2] = rgba[index];
    bitmap[index + 3] = rgba[index + 3];
  }

  const image = nativeImage.createFromBitmap(bitmap, {
    width: ifd.width,
    height: ifd.height
  });
  if (image.isEmpty()) throw new Error("Decoded TIFF image is empty");
  return image.toDataURL();
}

async function decodeHeicToDataUrl(buffer) {
  const pngBuffer = await heicConvert({
    buffer,
    format: "PNG"
  });
  return `data:image/png;base64,${Buffer.from(pngBuffer).toString("base64")}`;
}

async function decodeImageBufferToDataUrl(buffer, ext, name = "image") {
  if (ext === ".tif" || ext === ".tiff") {
    try {
      return decodeTiffToDataUrl(buffer);
    } catch (error) {
      console.warn(`UTIF failed for ${name}:`, error);
    }
  }

  if (ext === ".heic" || ext === ".heif" || ext === ".hif") {
    try {
      return await decodeHeicToDataUrl(buffer);
    } catch (error) {
      console.warn(`HEIC decode failed for ${name}:`, error);
    }
  }

  const image = nativeImage.createFromBuffer(buffer);
  if (!image.isEmpty()) return image.toDataURL();

  if (ext === ".bmp") {
    return `data:image/bmp;base64,${buffer.toString("base64")}`;
  }

  const mime = ext === ".png" ? "image/png"
    : ext === ".gif" ? "image/gif"
      : ext === ".webp" ? "image/webp"
        : "image/jpeg";
  return `data:${mime};base64,${buffer.toString("base64")}`;
}

async function readArchiveImages(filePath) {
  const buffer = await fs.promises.readFile(filePath);
  const zip = await JSZip.loadAsync(buffer);
  const entries = Object.values(zip.files)
    .filter((entry) => !entry.dir && imageExts.has(path.extname(entry.name).toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN", { numeric: true, sensitivity: "base" }));
  const images = [];

  for (const entry of entries) {
    const ext = path.extname(entry.name).toLowerCase();
    const entryBuffer = await entry.async("nodebuffer");
    try {
      images.push({
        name: entry.name.split(/[\\/]/).pop(),
        dataUrl: await decodeImageBufferToDataUrl(entryBuffer, ext, entry.name)
      });
    } catch (error) {
      console.warn(`Archive image failed for ${entry.name}:`, error);
    }
  }

  return images;
}

function extractFolderSerial(filePath) {
  const match = path.basename(filePath).match(/\d{5}/);
  return match ? match[0] : "";
}

async function collectFolderFiles(dirPath) {
  const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const entryPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...await collectFolderFiles(entryPath));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (imageExts.has(ext) || archiveExts.has(ext)) files.push(entryPath);
    }
  }

  return files.sort((a, b) => a.localeCompare(b, "zh-Hans-CN", { numeric: true, sensitivity: "base" }));
}

async function readFolderImages(dirPath) {
  const stat = await fs.promises.stat(dirPath);
  if (!stat.isDirectory()) return null;

  const images = [];
  const files = await collectFolderFiles(dirPath);
  for (const filePath of files) {
    const ext = path.extname(filePath).toLowerCase();
    try {
      if (archiveExts.has(ext)) {
        images.push(...await readArchiveImages(filePath));
      } else {
        const buffer = await fs.promises.readFile(filePath);
        images.push({
          name: path.basename(filePath),
          dataUrl: await decodeImageBufferToDataUrl(buffer, ext, path.basename(filePath))
        });
      }
    } catch (error) {
      console.warn(`Folder image failed for ${filePath}:`, error);
    }
  }

  return {
    serial: extractFolderSerial(dirPath),
    images
  };
}

function createWindow() {
  app.setName("伪反转排版v2");

  const win = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 1100,
    minHeight: 720,
    title: "伪反转排版v2",
    backgroundColor: "#f7f3ea",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, "..", "index.html"));
}

ipcMain.handle("read-image-file", async (_event, filePath) => {
  const ext = path.extname(filePath).toLowerCase();

  if (ext === ".tif" || ext === ".tiff" || ext === ".heic" || ext === ".heif" || ext === ".hif") {
    const buffer = await fs.promises.readFile(filePath);
    return decodeImageBufferToDataUrl(buffer, ext, path.basename(filePath));
  }

  const image = nativeImage.createFromPath(filePath);
  if (!image.isEmpty()) return image.toDataURL();

  if (ext === ".tif" || ext === ".tiff" || ext === ".bmp") {
    const thumbnail = await nativeImage.createThumbnailFromPath(filePath, { width: 8192, height: 8192 });
    if (!thumbnail.isEmpty()) return thumbnail.toDataURL();
  }

  if (ext === ".bmp") {
    const buffer = await fs.promises.readFile(filePath);
    return `data:image/bmp;base64,${buffer.toString("base64")}`;
  }

  throw new Error(`Unsupported image file: ${path.basename(filePath)}`);
});

ipcMain.handle("read-archive-images", async (_event, filePath) => {
  const ext = path.extname(filePath).toLowerCase();
  if (!archiveExts.has(ext)) return [];
  return readArchiveImages(filePath);
});

ipcMain.handle("read-folder-images", async (_event, filePath) => {
  return readFolderImages(filePath);
});

app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
