import AppKit
import ApplicationServices
import Foundation

func respond(_ value: [String: Any], code: Int32 = 0) -> Never {
    let data = try! JSONSerialization.data(withJSONObject: value, options: [.sortedKeys])
    print(String(data: data, encoding: .utf8)!)
    exit(code)
}

func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
    var value: CFTypeRef?
    return AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success ? value : nil
}

func text(_ element: AXUIElement) -> String {
    return ["AXTitle", "AXDescription", "AXValue"].compactMap {
        attribute(element, $0) as? String
    }.joined(separator: "\n")
}

func descendants(_ element: AXUIElement, depth: Int = 0) -> [AXUIElement] {
    if depth > 30 { return [] }
    let children = attribute(element, "AXChildren") as? [AXUIElement] ?? []
    return [element] + children.flatMap { descendants($0, depth: depth + 1) }
}

do {
    let input = FileHandle.standardInput.readDataToEndOfFile()
    let request = try JSONSerialization.jsonObject(with: input) as! [String: Any]
    guard AXIsProcessTrusted() else {
        respond(["error": "macOS accessibility permission is unavailable for this runner", "blocked": true], code: 77)
    }
    let process = (request["process"] as! NSNumber).int32Value
    let root = AXUIElementCreateApplication(process)
    let elements = descendants(root)
    let operation = request["operation"] as! String
    if operation == "all-text" {
        respond(["text": elements.map { text($0) }.joined(separator: "\n")])
    }
    let identifier = request["identifier"] as? String
    let name = request["name"] as? String
    // Labels may share a field's accessible name. Prefer DOM identity, then
    // restrict name matching to editable fields for a value change.
    let identified = elements.first { element in
        if operation == "set" && attribute(element, "AXRole") as? String != "AXTextField" { return false }
        guard let identifier = identifier else { return false }
        return attribute(element, "AXDOMIdentifier") as? String == identifier ||
               attribute(element, "AXIdentifier") as? String == identifier
    }
    let named = elements.first { element in
        if operation == "set" && attribute(element, "AXRole") as? String != "AXTextField" { return false }
        guard let name = name else { return false }
        return ["AXTitle", "AXDescription", "AXValue"].contains {
            attribute(element, $0) as? String == name
        }
    }
    let element = identified ?? named
    guard let element = element else { respond(["error": "Control unavailable"], code: 1) }
    if operation == "press" {
        let result = AXUIElementPerformAction(element, kAXPressAction as CFString)
        guard result == .success else { respond(["error": "AXPress failed: \(result.rawValue)"], code: 1) }
    } else if operation == "set" {
        NSRunningApplication(processIdentifier: process)?.activate(options: [.activateIgnoringOtherApps])
        let result = AXUIElementSetAttributeValue(element, kAXFocusedAttribute as CFString, kCFBooleanTrue)
        guard result == .success else { respond(["error": "AXFocus failed: \(result.rawValue)"], code: 1) }
        let down = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: true)!
        down.flags = .maskCommand
        down.post(tap: .cghidEventTap)
        let up = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: false)!
        up.flags = .maskCommand
        up.post(tap: .cghidEventTap)
        Thread.sleep(forTimeInterval: 0.1)
        let units = Array((request["value"] as! String).utf16)
        let typed = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: true)!
        units.withUnsafeBufferPointer { typed.keyboardSetUnicodeString(stringLength: units.count, unicodeString: $0.baseAddress!) }
        typed.post(tap: .cghidEventTap)
        Thread.sleep(forTimeInterval: 0.1)
        let actual = attribute(element, "AXValue") as? String ?? ""
        guard actual == request["value"] as! String else {
            respond(["error": "Folder edit did not persist: \(actual)"], code: 1)
        }
    }
    respond(["ok": true, "name": text(element)])
} catch {
    respond(["error": String(describing: error)], code: 1)
}
