const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("filmDesktop", {
  getFilePath(file) {
    return webUtils && webUtils.getPathForFile ? webUtils.getPathForFile(file) : file.path;
  },
  readImageFile(filePath) {
    return ipcRenderer.invoke("read-image-file", filePath);
  },
  readArchiveImages(filePath, maxImages) {
    return ipcRenderer.invoke("read-archive-images", filePath, maxImages);
  },
  readFolderImages(filePath, maxImages) {
    return ipcRenderer.invoke("read-folder-images", filePath, maxImages);
  },
  getExportFolder() {
    return ipcRenderer.invoke("get-export-folder");
  },
  chooseExportFolder() {
    return ipcRenderer.invoke("choose-export-folder");
  },
  openExportFolder() {
    return ipcRenderer.invoke("open-export-folder");
  },
  saveExportFile(filename, arrayBuffer) {
    return ipcRenderer.invoke("save-export-file", filename, arrayBuffer);
  }
});
