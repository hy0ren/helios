// Prints Apple Contacts as JSON: [{ contactId, name, birthday, groups, phones, emails }].
// Exit 3 = Contacts access denied (the brain maps it to "Needs Contacts access").
import Contacts
import Foundation

let store = CNContactStore()
let done = DispatchSemaphore(value: 0)
var granted = false
store.requestAccess(for: .contacts) { ok, _ in granted = ok; done.signal() }
done.wait()
guard granted else {
  FileHandle.standardError.write("Contacts access denied\n".data(using: .utf8)!)
  exit(3)
}

do {
  var groupsOf: [String: [String]] = [:]
  for group in try store.groups(matching: nil) {
    let members = try store.unifiedContacts(matching: CNContact.predicateForContactsInGroup(withIdentifier: group.identifier), keysToFetch: [CNContactIdentifierKey as CNKeyDescriptor])
    for m in members { groupsOf[m.identifier, default: []].append(group.name) }
  }
  let keys: [CNKeyDescriptor] = [CNContactFormatter.descriptorForRequiredKeys(for: .fullName), CNContactBirthdayKey as CNKeyDescriptor, CNContactPhoneNumbersKey as CNKeyDescriptor, CNContactEmailAddressesKey as CNKeyDescriptor]
  var out: [[String: Any]] = []
  try store.enumerateContacts(with: CNContactFetchRequest(keysToFetch: keys)) { c, _ in
    var birthday: Any = NSNull()
    if let b = c.birthday, let m = b.month, let d = b.day {
      let md = String(format: "%02d-%02d", m, d)
      // Contacts stores year 1604 for "no year".
      if let y = b.year, y != 1604 { birthday = String(format: "%04d-", y) + md } else { birthday = md }
    }
    out.append([
      "contactId": c.identifier,
      "name": CNContactFormatter.string(from: c, style: .fullName) ?? "",
      "birthday": birthday,
      "groups": groupsOf[c.identifier] ?? [],
      "phones": c.phoneNumbers.map { $0.value.stringValue },
      "emails": c.emailAddresses.map { $0.value as String },
    ])
  }
  FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: out))
} catch {
  FileHandle.standardError.write("Contacts export failed: \(error)\n".data(using: .utf8)!)
  exit(1)
}
