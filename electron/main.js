const { app, BrowserWindow, ipcMain, nativeImage, dialog, shell } = require("electron");
const fs = require("fs");
const path = require("path");
const heicConvert = require("heic-convert");
const JSZip = require("jszip");
const UTIF = require("utif");

const archiveExts = new Set([".zip", ".cbz", ".livp"]);
const imageExts = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".tif", ".tiff", ".heic", ".heif", ".hif"]);
// 排版输出最大约 800 px/画面；1600 px 长边给打印留足余量，同时避免大图
// 在 IPC / 渲染进程里堆积导致闪退。
const previewMaxEdge = 1600;
const generatedIndexPattern = /_(?:胶片索引图|胶片索引)_\d+\.(?:jpe?g|png)$/i;
let currentExportFolder = null;
let exportSettingsPath = null;

function getDefaultExportFolder() {
  return app.getPath("downloads");
}

function getCurrentExportFolder() {
  return currentExportFolder || getDefaultExportFolder();
}

async function loadExportFolder() {
  exportSettingsPath = path.join(app.getPath("userData"), "export-folder.json");
  try {
    const settings = JSON.parse(await fs.promises.readFile(exportSettingsPath, "utf8"));
    if (typeof settings.folder === "string" && settings.folder.trim()) {
      currentExportFolder = settings.folder.trim();
      return;
    }
  } catch (error) {
    if (error.code !== "ENOENT") console.warn("读取导出文件夹设置失败:", error);
  }
  currentExportFolder = getDefaultExportFolder();
}

async function persistExportFolder(folder) {
  currentExportFolder = folder;
  if (!exportSettingsPath) {
    exportSettingsPath = path.join(app.getPath("userData"), "export-folder.json");
  }
  try {
    await fs.promises.mkdir(path.dirname(exportSettingsPath), { recursive: true });
    await fs.promises.writeFile(exportSettingsPath, JSON.stringify({ folder }, null, 2), "utf8");
  } catch (error) {
    console.warn("保存导出文件夹设置失败:", error);
  }
}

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
  return imageToPreviewDataUrl(image);
}

async function decodeHeicToDataUrl(buffer) {
  const pngBuffer = await heicConvert({
    buffer,
    format: "PNG"
  });
  const image = nativeImage.createFromBuffer(Buffer.from(pngBuffer));
  if (!image.isEmpty()) return imageToPreviewDataUrl(image);
  return `data:image/png;base64,${Buffer.from(pngBuffer).toString("base64")}`;
}

function imageToPreviewDataUrl(image) {
  if (!image || image.isEmpty()) return null;
  const { width, height } = image.getSize();
  const maxEdge = Math.max(width, height);
  let preview = image;
  if (maxEdge > previewMaxEdge) {
    const scale = previewMaxEdge / maxEdge;
    preview = image.resize({
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
      quality: "best"
    });
  }
  return `data:image/jpeg;base64,${preview.toJPEG(92).toString("base64")}`;
}

async function getShellThumbnailDataUrl(filePath) {
  if (process.platform !== "win32") return null;

  try {
    // 大尺寸 BMP/TIF 不要整文件读入再解码：直接让 Windows Shell 生成
    // 缩略图，内存占用稳定，也不会把几十 MB 的原始数据塞进 IPC。
    const thumbnail = await nativeImage.createThumbnailFromPath(path.resolve(filePath), {
      width: previewMaxEdge,
      height: previewMaxEdge
    });
    if (!thumbnail.isEmpty()) return imageToPreviewDataUrl(thumbnail);
  } catch (error) {
    console.warn(`Shell thumbnail failed for ${path.basename(filePath)}:`, error.message || error);
  }

  return null;
}

async function readImageFileToDataUrl(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const thumbnail = await getShellThumbnailDataUrl(filePath);
  if (thumbnail) return thumbnail;

  if (ext === ".tif" || ext === ".tiff") {
    const buffer = await fs.promises.readFile(filePath);
    return decodeImageBufferToDataUrl(buffer, ext, path.basename(filePath));
  }

  if (ext === ".heic" || ext === ".heif" || ext === ".hif") {
    const buffer = await fs.promises.readFile(filePath);
    return decodeImageBufferToDataUrl(buffer, ext, path.basename(filePath));
  }

  const image = nativeImage.createFromPath(path.resolve(filePath));
  if (!image.isEmpty()) return imageToPreviewDataUrl(image);

  if (ext === ".bmp") {
    throw new Error(`无法生成 BMP 预览：${path.basename(filePath)}`);
  }

  const buffer = await fs.promises.readFile(filePath);
  return decodeImageBufferToDataUrl(buffer, ext, path.basename(filePath));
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
  if (!image.isEmpty()) return imageToPreviewDataUrl(image);

  if (ext === ".bmp") {
    return `data:image/bmp;base64,${buffer.toString("base64")}`;
  }

  const mime = ext === ".png" ? "image/png"
    : ext === ".gif" ? "image/gif"
      : ext === ".webp" ? "image/webp"
        : "image/jpeg";
  return `data:${mime};base64,${buffer.toString("base64")}`;
}

async function readArchiveImages(filePath, maxImages = Infinity) {
  const buffer = await fs.promises.readFile(filePath);
  const zip = await JSZip.loadAsync(buffer);
  const limit = Number.isFinite(maxImages) ? Math.max(0, Math.floor(maxImages)) : Infinity;
  const entries = Object.values(zip.files)
    .filter((entry) => !entry.dir && imageExts.has(path.extname(entry.name).toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN", { numeric: true, sensitivity: "base" }))
    .slice(0, limit);
  const images = [];

  for (const entry of entries) {
    const ext = path.extname(entry.name).toLowerCase();
    try {
      const entryBuffer = await entry.async("nodebuffer");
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
      // 文件夹里可能已有上一次生成的胶片索引图，不要把它当作照片再导入。
      if (generatedIndexPattern.test(entry.name)) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (imageExts.has(ext) || archiveExts.has(ext)) files.push(entryPath);
    }
  }

  return files.sort((a, b) => a.localeCompare(b, "zh-Hans-CN", { numeric: true, sensitivity: "base" }));
}

async function readFolderImages(dirPath, maxImages = Infinity) {
  const stat = await fs.promises.stat(dirPath);
  if (!stat.isDirectory()) return null;

  const limit = Number.isFinite(maxImages) ? Math.max(0, Math.floor(maxImages)) : Infinity;
  if (limit === 0) return { serial: extractFolderSerial(dirPath), images: [] };

  const images = [];
  const files = (await collectFolderFiles(dirPath)).slice(0, limit);
  for (const filePath of files) {
    if (images.length >= limit) break;
    const ext = path.extname(filePath).toLowerCase();
    try {
      if (archiveExts.has(ext)) {
        images.push(...await readArchiveImages(filePath, limit - images.length));
      } else {
        // 逐张读取并降采样，避免整文件夹几十 MB 的原图全部堆在内存/IPC 里。
        images.push({
          name: path.basename(filePath),
          dataUrl: await readImageFileToDataUrl(filePath)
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
  return readImageFileToDataUrl(filePath);
});

ipcMain.handle("read-archive-images", async (_event, filePath, maxImages) => {
  const ext = path.extname(filePath).toLowerCase();
  if (!archiveExts.has(ext)) return [];
  return readArchiveImages(filePath, maxImages);
});

ipcMain.handle("read-folder-images", async (_event, filePath, maxImages) => {
  return readFolderImages(filePath, maxImages);
});

ipcMain.handle("get-export-folder", async () => {
  return getCurrentExportFolder();
});

ipcMain.handle("choose-export-folder", async (event) => {
  const owner = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(owner, {
    title: "选择导出文件夹",
    defaultPath: getCurrentExportFolder(),
    properties: ["openDirectory", "createDirectory"]
  });
  if (!result.canceled && result.filePaths && result.filePaths[0]) {
    await persistExportFolder(result.filePaths[0]);
  }
  return getCurrentExportFolder();
});

ipcMain.handle("open-export-folder", async () => {
  const folder = getCurrentExportFolder();
  try {
    await fs.promises.mkdir(folder, { recursive: true });
  } catch (error) {
    console.warn("创建导出文件夹失败:", error);
  }
  return shell.openPath(folder);
});

ipcMain.handle("save-export-file", async (event, filename, arrayBuffer) => {
  const folder = getCurrentExportFolder();
  const safeName = path.basename(String(filename || "export.png"));
  const targetPath = path.join(folder, safeName);
  await fs.promises.mkdir(folder, { recursive: true });

  if (fs.existsSync(targetPath)) {
    const owner = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showMessageBox(owner, {
      type: "warning",
      buttons: ["覆盖", "取消"],
      defaultId: 1,
      cancelId: 1,
      title: "文件已存在",
      message: "文件已存在，是否覆盖？",
      detail: targetPath,
      noLink: true
    });
    if (result.response !== 0) return { canceled: true, path: targetPath };
  }

  await fs.promises.writeFile(targetPath, Buffer.from(arrayBuffer));
  return { canceled: false, path: targetPath };
});

app.whenReady().then(async () => {
  await loadExportFolder();
  createWindow();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
