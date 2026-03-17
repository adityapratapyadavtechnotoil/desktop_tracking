import AppKit
import Foundation

// Helper to print JSON to stdout
func printEvent(appName: String) {
    let event: [String: String] = ["app": appName]
    if let jsonData = try? JSONSerialization.data(withJSONObject: event, options: []),
       let jsonString = String(data: jsonData, encoding: .utf8) {
        print(jsonString)
        fflush(stdout)
    }
}

// Initial grab of the active app
if let activeApp = NSWorkspace.shared.frontmostApplication {
    printEvent(appName: activeApp.localizedName ?? "Unknown")
}

// Set up the notification observer
let notificationCenter = NSWorkspace.shared.notificationCenter
notificationCenter.addObserver(
    forName: NSWorkspace.didActivateApplicationNotification,
    object: nil,
    queue: .main
) { notification in
    if let app = notification.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication {
        printEvent(appName: app.localizedName ?? "Unknown")
    }
}

// Keep the script running
RunLoop.main.run()
