import AppKit
import CoreGraphics
import ScreenCaptureKit
import Vision

enum ContextError: Error { case unavailable, permission }

func output(_ value: [String: Any]) throws {
    FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: value))
}

func isHelios(_ app: NSRunningApplication) -> Bool {
    app.processIdentifier == getppid() || app.localizedName?.lowercased() == "helios"
        || app.bundleIdentifier?.lowercased().contains("helios") == true
}

@main
struct ContextHelper {
    @MainActor static func main() async {
        do {
            let args = CommandLine.arguments
            if args.count == 2 && args[1] == "foreground" {
                guard let app = NSWorkspace.shared.frontmostApplication, !isHelios(app) else { throw ContextError.unavailable }
                let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
                let window = windows.first { ($0[kCGWindowOwnerPID as String] as? Int32) == app.processIdentifier && ($0[kCGWindowLayer as String] as? Int) == 0 }
                var value: [String: Any] = ["app": String((app.localizedName ?? "App").prefix(200)), "title": String((window?[kCGWindowName as String] as? String ?? "").prefix(1000)), "ownerPid": app.processIdentifier]
                if let id = window?[kCGWindowNumber as String] as? UInt32 { value["windowId"] = id }
                try output(value)
                return
            }
            guard args.count == 4, args[1] == "capture", let id = UInt32(args[2]), id > 0,
                  let ownerPid = Int32(args[3]), ownerPid > 0 else { throw ContextError.unavailable }
            // Never prompt for OS permissions. Daniel grants them in System Settings.
            guard CGPreflightScreenCaptureAccess() else { throw ContextError.permission }
            if #available(macOS 14.0, *) {
                let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
                guard let window = content.windows.first(where: { $0.windowID == id }),
                      window.isOnScreen, window.windowLayer == 0, let owner = window.owningApplication, owner.processID == ownerPid,
                      let app = NSRunningApplication(processIdentifier: owner.processID), !isHelios(app),
                      window.frame.width > 0, window.frame.height > 0 else { throw ContextError.unavailable }
                let config = SCStreamConfiguration()
                let scale = min(2.0, 4096.0 / max(window.frame.width, window.frame.height))
                config.width = max(1, Int(window.frame.width * scale))
                config.height = max(1, Int(window.frame.height * scale))
                config.showsCursor = false
                let filter = SCContentFilter(desktopIndependentWindow: window)
                let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
                let request = VNRecognizeTextRequest()
                request.recognitionLevel = .accurate
                request.usesLanguageCorrection = true
                try VNImageRequestHandler(cgImage: image).perform([request])
                let text = String((request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n").prefix(60_000))
                try output(["app": String(owner.applicationName.prefix(200)), "title": String((window.title ?? "").prefix(1000)), "text": text])
            } else { throw ContextError.unavailable }
        } catch ContextError.permission {
            FileHandle.standardError.write(Data("SCREEN_PERMISSION_REQUIRED\n".utf8)); exit(3)
        } catch {
            FileHandle.standardError.write(Data("CONTEXT_UNAVAILABLE\n".utf8)); exit(1)
        }
    }
}
