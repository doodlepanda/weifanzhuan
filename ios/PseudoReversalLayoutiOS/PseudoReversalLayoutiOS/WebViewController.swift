import UIKit
import WebKit

final class WebViewController: UIViewController, WKUIDelegate, WKNavigationDelegate {
    private var webView: WKWebView!

    override func loadView() {
        let configuration = WKWebViewConfiguration()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        configuration.allowsInlineMediaPlayback = true

        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.uiDelegate = self
        webView.navigationDelegate = self
        view = webView
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        loadBundledApp()
    }

    private func loadBundledApp() {
        guard let indexURL = Bundle.main.url(
            forResource: "index",
            withExtension: "html",
            subdirectory: "WebAssets"
        ) else {
            showMissingFile()
            return
        }

        let assetsURL = indexURL.deletingLastPathComponent()
        webView.loadFileURL(indexURL, allowingReadAccessTo: assetsURL)
    }

    private func showMissingFile() {
        let html = """
        <!doctype html>
        <html><body style="font: -apple-system-body; padding: 24px;">
        <h1>找不到 WebAssets/index.html</h1>
        <p>请运行 package-ios-xcode.sh 同步网页资源。</p>
        </body></html>
        """
        webView.loadHTMLString(html, baseURL: nil)
    }
}
