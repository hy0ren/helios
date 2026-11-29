// Prints Apple Reminders as JSON: { lists: [{ id, name }], reminders: [{ listId, title, notes, due, completed, completedAt, priority }] }.
// Open reminders, plus ones completed in the last 7 days. Dates are local: YYYY-MM-DD or YYYY-MM-DDTHH:MM.
// Exit 3 = Reminders access denied (the brain maps it to "Needs Reminders access").
import EventKit
import Foundation

let store = EKEventStore()
let wait = DispatchSemaphore(value: 0)
var granted = false
if #available(macOS 14.0, *) { store.requestFullAccessToReminders { ok, _ in granted = ok; wait.signal() } }
else { store.requestAccess(to: .reminder) { ok, _ in granted = ok; wait.signal() } }
wait.wait()
guard granted else {
  FileHandle.standardError.write("Reminders access denied\n".data(using: .utf8)!)
  exit(3)
}

let calendars = store.calendars(for: .reminder)
var found: [EKReminder] = []
for predicate in [store.predicateForIncompleteReminders(withDueDateStarting: nil, ending: nil, calendars: calendars),
                  store.predicateForCompletedReminders(withCompletionDateStarting: Date().addingTimeInterval(-7 * 86400), ending: nil, calendars: calendars)] {
  store.fetchReminders(matching: predicate) { r in found += r ?? []; wait.signal() }
  wait.wait()
}
func day(_ c: DateComponents?) -> Any {
  guard let c = c, let y = c.year, let m = c.month, let d = c.day else { return NSNull() }
  var s = String(format: "%04d-%02d-%02d", y, m, d)
  if let h = c.hour, let mi = c.minute { s += String(format: "T%02d:%02d", h, mi) }
  return s
}
func day(_ date: Date?) -> Any {
  guard let date = date else { return NSNull() }
  return day(Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: date))
}
let out: [String: Any] = [
  "lists": calendars.map { ["id": $0.calendarIdentifier, "name": $0.title] },
  "reminders": found.map { r -> [String: Any] in [
    "listId": r.calendar.calendarIdentifier, "title": r.title ?? "", "notes": r.notes ?? "",
    "due": day(r.dueDateComponents), "completed": r.isCompleted, "completedAt": day(r.completionDate), "priority": r.priority,
  ] },
]
do { FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: out)) }
catch { FileHandle.standardError.write("Reminders export failed: \(error)\n".data(using: .utf8)!); exit(1) }
