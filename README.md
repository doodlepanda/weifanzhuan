# 伪反转排版 v2

用于把 135 和 120 胶卷照片排版成可直接打印的 A4 版面，支持桌面端 Electron 客户端和 iOS Xcode 测试工程。

## 主要功能

- 135 胶卷专用排版：每张画面按 24 x 36 mm，右侧竖条超出 36 张后由下往上排列。
- 120 胶卷排版：支持 645 / 66 / 67 规格，带胶卷边字、黑边和裁剪间隔设置。
- 支持手动拖拽调整图片顺序、单张删除、统一删除、按文件名排序。
- 支持每张图片左转 / 右转 90 度。
- 支持拖入文件夹，并自动提取文件夹中的五位数字编号。
- 支持 JPG、PNG、BMP、TIFF/TIF、HEIC/HEIF/HIF、ZIP/CBZ/LIVP 等导入格式。
- 支持导出 PNG 或 JPG，并使用 `f+序号+日期` 的文件名格式。

## 桌面端开发

```bash
npm install
npm start
```

## 打包

```bash
./package-mac.sh
./package-windows.sh
./package-mac-mojave.sh
```

打包产物会生成在 `dist/` 或脚本提示的输出目录内。

## iOS 测试工程

打开：

```bash
ios/PseudoReversalLayoutiOS/PseudoReversalLayoutiOS.xcodeproj
```

然后在 Xcode 里选择模拟器或真机运行。
