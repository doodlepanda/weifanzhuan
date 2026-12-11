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
  }
});
